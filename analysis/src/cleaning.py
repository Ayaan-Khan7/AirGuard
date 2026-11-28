"""
Cleaning pipeline for Kaggle "Air Quality Data in India" city_day.csv.

Design principles (see analysis/reports/data_quality_report.md for the evidence):
  * Only set a value to NaN when it is impossible or provably not a measurement.
    Extreme-but-possible values are FLAGGED, never removed: this project is about
    hidden risk, so deleting high values would bias the very answer we want.
  * Every operation runs inside one city. Nothing is ever filled across cities.
  * Interpolate only short gaps (<= MAX_INTERP_GAP days); long gaps stay NaN.
  * Every change is counted in a log so the report numbers come from code.

Run from the repo root:
    python analysis/src/cleaning.py
"""
from pathlib import Path

import numpy as np
import pandas as pd

# Every path is built from this file's location, so scripts work from any folder
# and on any machine. Other modules import these instead of rebuilding them.
ROOT = Path(__file__).resolve().parents[2]
PROCESSED_DIR = ROOT / "data" / "processed"
RAW_PATH = ROOT / "data" / "raw" / "city_day.csv"
OUT_PATH = PROCESSED_DIR / "city_day_clean.parquet"
LOG_PATH = ROOT / "analysis" / "reports" / "cleaning_log.csv"
COVERAGE_PATH = PROCESSED_DIR / "coverage.csv"

# All pollutant columns in the file. Units: µg/m³, except CO in mg/m³.
POLLUTANTS = ["PM2.5", "PM10", "NO", "NO2", "NOx", "NH3", "CO", "SO2", "O3",
              "Benzene", "Toluene", "Xylene"]

# A city-wide daily mean of exactly 0 is impossible for these (there is always a
# background level). Benzene/Toluene/Xylene are excluded: 0 there can honestly
# mean "below the instrument's detection limit".
ZERO_IMPOSSIBLE = ["PM2.5", "PM10", "NO", "NO2", "NOx", "NH3", "CO", "SO2", "O3"]

# Beta-attenuation PM monitors commonly have a 0–1000 µg/m³ full-scale range.
# A value at the ceiling means the instrument was clipped, not measuring.
# Hourly data is clipped at 999.99 (193 PM2.5 hours sit exactly there) and daily
# at 1000.00, so the rule starts at 999.99. No daily value lies in between,
# so this does not change the Part 1 daily output.
INSTRUMENT_CEILING = {"PM2.5": 999.99, "PM10": 999.99}

FLATLINE_DAYS = 4     # same exact value this many days in a row => stuck sensor
FLATLINE_HOURS = 24   # hourly data: a full day of one frozen value => stuck sensor

HOURLY_RAW_PATH = ROOT / "data" / "raw" / "city_hour.csv"
HOURLY_LOG_PATH = ROOT / "analysis" / "reports" / "cleaning_log_hourly.csv"
MAX_INTERP_GAP = 3    # fill gaps of at most this many consecutive days
SPIKE_FACTOR = 10     # flag values > 10x the median of the 3 days either side


# --------------------------------------------------------------------------- #
# Loading and structure
# --------------------------------------------------------------------------- #
def load_raw(path: Path = RAW_PATH) -> pd.DataFrame:
    """Read city_day.csv, rename the dataset's AQI columns and sort by city and date."""
    df = pd.read_csv(path, parse_dates=["Date"])
    # The dataset's own AQI was computed from the UNCLEANED values, so it is
    # renamed to make that explicit. Part 2 recomputes AQI from cleaned data.
    df = df.rename(columns={"AQI": "AQI_dataset", "AQI_Bucket": "AQI_Bucket_dataset"})
    return df.sort_values(["City", "Date"]).reset_index(drop=True)


def to_daily_grid(df: pd.DataFrame) -> pd.DataFrame:
    """Make sure every city has one row per calendar day between its first and
    last date. Missing days become all-NaN rows, so 'gap length in rows' really
    equals 'gap length in days' when we interpolate."""
    if df.duplicated(["City", "Date"]).any():
        raise ValueError("Duplicate City+Date rows found; resolve before cleaning.")
    parts = []
    for city, g in df.groupby("City"):
        full = pd.date_range(g["Date"].min(), g["Date"].max(), freq="D")
        g = g.set_index("Date").reindex(full)
        g.index.name = "Date"
        g["City"] = city
        parts.append(g.reset_index())
    return pd.concat(parts, ignore_index=True)


# --------------------------------------------------------------------------- #
# Rules that set impossible values to NaN
# --------------------------------------------------------------------------- #
def _invalidate(df: pd.DataFrame, mask: pd.Series, col: str, step: str, reason: str,
                log: list[dict]) -> None:
    """Set df.loc[mask, col] to NaN and record how many values changed."""
    mask = mask & df[col].notna()
    log.append({"step": step, "column": col, "n_values": int(mask.sum()), "reason": reason})
    df.loc[mask, col] = np.nan


def remove_negatives(df: pd.DataFrame, log: list[dict]) -> None:
    """Negative concentrations -> NaN (in place)."""
    for col in POLLUTANTS:
        _invalidate(df, df[col] < 0, col, "negative",
                    "Concentrations cannot be negative.", log)


def remove_impossible_zeros(df: pd.DataFrame, log: list[dict]) -> None:
    """Exact zeros -> NaN for pollutants that always have a background level (in place)."""
    for col in ZERO_IMPOSSIBLE:
        _invalidate(df, df[col] == 0, col, "zero",
                    "A city-wide daily mean of exactly 0 is below any real background level.", log)


def remove_copied_co(df: pd.DataFrame, log: list[dict]) -> None:
    """In some cities the CO column is an exact copy of the NO column.
    Rule: if CO == NO in more than half of a city's rows, treat every row where
    CO == NO in that city as a copy. A few coincidental matches elsewhere are kept."""
    same = (df["CO"] == df["NO"]) & df["CO"].notna()
    share = same.groupby(df["City"]).mean()          # fraction of rows per city
    bad_cities = share[share > 0.5].index
    mask = same & df["City"].isin(bad_cities)
    _invalidate(df, mask, "CO", "co_copy_of_no",
                f"CO identical to NO (column copy) in: {', '.join(bad_cities)}.", log)


def remove_instrument_ceiling(df: pd.DataFrame, log: list[dict]) -> None:
    """Values at the monitor's full-scale limit -> NaN; the true value is unknown (in place)."""
    for col, ceiling in INSTRUMENT_CEILING.items():
        _invalidate(df, df[col] >= ceiling, col, "instrument_ceiling",
                    f"Value at monitor full-scale ({ceiling:g}); true value unknown.", log)


def _run_length(s: pd.Series) -> pd.Series:
    """For each row, the length of the run of identical consecutive values it
    belongs to. NaN never equals NaN, so NaNs break runs."""
    run_id = (s != s.shift()).cumsum()
    return s.groupby(run_id).transform("size")


def remove_flatlines(df: pd.DataFrame, log: list[dict], min_run: int = FLATLINE_DAYS,
                     unit: str = "days") -> None:
    """Rows must be sorted by City then time. min_run is counted in rows, so
    pass FLATLINE_HOURS for hourly data."""
    for col in POLLUTANTS:
        run = df.groupby("City", group_keys=False)[col].transform(_run_length)
        # Zeros are decided by remove_impossible_zeros(), not here: for
        # Benzene/Toluene/Xylene a run of 0s can mean "below detection limit".
        stuck = (run >= min_run) & (df[col] != 0)
        _invalidate(df, stuck, col, "flatline",
                    f"Same exact non-zero value for >= {min_run} consecutive {unit} (stuck sensor).", log)


# --------------------------------------------------------------------------- #
# Flags (values kept, but marked so analyses can test sensitivity)
# --------------------------------------------------------------------------- #
def _spike_mask(s: pd.Series) -> pd.Series:
    neighbours = pd.concat([s.shift(k) for k in (-3, -2, -1, 1, 2, 3)], axis=1)
    med = neighbours.median(axis=1)
    enough = neighbours.notna().sum(axis=1) >= 4
    return (s > SPIKE_FACTOR * med) & enough


def add_flags(df: pd.DataFrame, log: list[dict]) -> None:
    """Add spike / PM2.5>PM10 / AQI>500 flag columns. Values are kept (in place)."""
    aqi_cols = ["PM2.5", "PM10", "NO2", "SO2", "CO", "O3", "NH3"]
    spike = pd.Series(False, index=df.index)
    for col in aqi_cols:
        m = df.groupby("City", group_keys=False)[col].transform(_spike_mask).astype(bool)
        log.append({"step": "flag_spike", "column": col, "n_values": int(m.sum()),
                    "reason": f"> {SPIKE_FACTOR}x median of ±3 days. Kept: may be a real event."})
        spike |= m
    df["spike_flag"] = spike

    # PM2.5 is a subset of PM10, so PM2.5 > PM10 is impossible at ONE monitor.
    # City values average several stations that may not measure both, so this is
    # only flagged, not removed.
    df["pm25_gt_pm10_flag"] = df["PM2.5"] > df["PM10"]
    log.append({"step": "flag_pm25_gt_pm10", "column": "PM2.5,PM10",
                "n_values": int(df["pm25_gt_pm10_flag"].sum()),
                "reason": "PM2.5 > PM10. Kept: city averages mix different stations."})

    # CPCB's AQI scale ends at 500; larger numbers are extrapolations.
    df["aqi_dataset_above_500"] = df["AQI_dataset"] > 500
    log.append({"step": "flag_aqi_above_500", "column": "AQI_dataset",
                "n_values": int(df["aqi_dataset_above_500"].sum()),
                "reason": "Dataset AQI above the 0–500 CPCB scale."})


# --------------------------------------------------------------------------- #
# Short-gap interpolation
# --------------------------------------------------------------------------- #
def _gap_length(s: pd.Series) -> pd.Series:
    """For NaN rows: length of the NaN run they sit in. For observed rows: 0."""
    isna = s.isna()
    run_id = (isna != isna.shift()).cumsum()
    return isna.groupby(run_id).transform("sum")


def _fill_short_gaps(s: pd.Series) -> pd.Series:
    # NOTE: pandas' interpolate(limit=3) would fill the FIRST 3 days of a
    # 30-day gap. We want to leave long gaps completely empty, so we compute
    # each gap's full length and only fill gaps that are short end-to-end.
    # limit_area="inside" means we never extrapolate past a series' first or
    # last real value.
    filled = s.interpolate(method="linear", limit_area="inside")
    short = s.isna() & (_gap_length(s) <= MAX_INTERP_GAP)
    return s.mask(short, filled)


def interpolate_short_gaps(df: pd.DataFrame, log: list[dict]) -> None:
    """Fill gaps of <= MAX_INTERP_GAP days per city and add <pollutant>_imputed flags (in place)."""
    for col in POLLUTANTS:
        before = df[col].isna()
        df[col] = df.groupby("City", group_keys=False)[col].transform(_fill_short_gaps)
        df[f"{col}_imputed"] = before & df[col].notna()
        log.append({"step": "interpolate", "column": col,
                    "n_values": int(df[f"{col}_imputed"].sum()),
                    "reason": f"Linear interpolation within city, gaps <= {MAX_INTERP_GAP} days."})


# --------------------------------------------------------------------------- #
# Coverage table (how long gaps are reported instead of being filled)
# --------------------------------------------------------------------------- #
def coverage_table(df: pd.DataFrame) -> pd.DataFrame:
    """Per city and pollutant: date range, % observed and gap lengths."""
    rows = []
    for (city, g) in df.groupby("City"):
        for col in POLLUTANTS:
            s = g[col]
            gaps = _gap_length(s)
            rows.append({
                "City": city, "pollutant": col,
                "first_date": g["Date"].min().date(), "last_date": g["Date"].max().date(),
                "days": len(s),
                "pct_observed": round(100 * s.notna().mean(), 1),
                "longest_gap_days": int(gaps.max()),
            })
    return pd.DataFrame(rows)


# --------------------------------------------------------------------------- #
# Pipeline
# --------------------------------------------------------------------------- #
def clean(df: pd.DataFrame) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Return (clean_df, log_df). Order matters: invalid values are removed
    BEFORE interpolation, otherwise we would interpolate from broken readings."""
    df = to_daily_grid(df.copy())
    log: list[dict] = []
    remove_negatives(df, log)
    remove_impossible_zeros(df, log)
    remove_copied_co(df, log)
    remove_instrument_ceiling(df, log)
    remove_flatlines(df, log)
    add_flags(df, log)
    interpolate_short_gaps(df, log)
    return df, pd.DataFrame(log)


# --------------------------------------------------------------------------- #
# Hourly data (needed for CO/O3 8-hour averages; see AQI validation report)
# --------------------------------------------------------------------------- #
def load_raw_hourly(path: Path = HOURLY_RAW_PATH) -> pd.DataFrame:
    """Read city_hour.csv, rename the dataset's AQI columns and sort by city and time."""
    df = pd.read_csv(path, parse_dates=["Datetime"])
    df = df.rename(columns={"AQI": "AQI_dataset", "AQI_Bucket": "AQI_Bucket_dataset"})
    return df.sort_values(["City", "Datetime"]).reset_index(drop=True)


def clean_hourly(df: pd.DataFrame) -> tuple[pd.DataFrame, pd.DataFrame]:
    """The same impossible-value rules as the daily data, applied per hour.
    No interpolation and no spike flags: the AQI's own rule (>= 16 of 24 hours,
    >= 6 of 8 for CO/O3) decides when too many hours are missing."""
    if df.duplicated(["City", "Datetime"]).any():
        raise ValueError("Duplicate City+Datetime rows found; resolve before cleaning.")
    df = df.sort_values(["City", "Datetime"]).reset_index(drop=True)
    log: list[dict] = []
    remove_negatives(df, log)
    remove_impossible_zeros(df, log)
    remove_copied_co(df, log)
    remove_instrument_ceiling(df, log)
    remove_flatlines(df, log, min_run=FLATLINE_HOURS, unit="hours")
    return df, pd.DataFrame(log)


def main() -> None:
    """Clean city_day.csv and write the parquet file, cleaning log and coverage table."""
    raw = load_raw()
    clean_df, log = clean(raw)

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    LOG_PATH.parent.mkdir(parents=True, exist_ok=True)
    clean_df.to_parquet(OUT_PATH, index=False)
    log.to_csv(LOG_PATH, index=False)
    coverage_table(clean_df).to_csv(COVERAGE_PATH, index=False)

    summary = log.groupby("step", sort=False)["n_values"].sum()
    print(f"Rows in: {len(raw):,}   rows out: {len(clean_df):,}   cities: {clean_df['City'].nunique()}")
    print("\nValues changed / flagged per step:")
    print(summary.to_string())
    print(f"\nWrote {OUT_PATH.relative_to(ROOT)}")
    print(f"Wrote {LOG_PATH.relative_to(ROOT)}")
    print(f"Wrote {COVERAGE_PATH.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
