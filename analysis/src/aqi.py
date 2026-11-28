"""
CPCB National Air Quality Index (India), as defined in:
  CPCB, "National Air Quality Index" (Control of Urban Pollution Series
  CUPS/82/2014-15), Table 3.11 "Breakpoints for AQI Scale 0-500".
  https://cpcb.gov.in/upload/national-air-quality-index/FINAL-REPORT_AQI_.pdf

How it works:
  1. Average each pollutant over its period: 24 hours (PM2.5, PM10, NO2, SO2,
     NH3, Pb) or 8 hours (CO, O3). A 24-hour average needs >= 16 hours of data.
  2. Turn each average into a SUB-INDEX with a straight line inside the band
     (breakpoint range) the concentration falls in:
         I = (I_hi - I_lo) / (B_hi - B_lo) * (C - B_lo) + I_lo
  3. AQI = the LARGEST sub-index. That pollutant is the "dominant" one.
  4. Valid only with >= 3 sub-indices, at least one of them PM2.5 or PM10.

The scalar functions (sub_index, compute_aqi, ...) are plain Python so the
backend can reuse them for one reading. daily_inputs_from_hourly() uses pandas
for whole time series.
"""
from __future__ import annotations

import math
from dataclasses import dataclass, field

import numpy as np
from numpy.typing import ArrayLike
import pandas as pd

# --------------------------------------------------------------------------- #
# Breakpoints: (conc_low, conc_high, index_low, index_high) per band.
# Units: µg/m³, except CO in mg/m³.
#
# The report's table leaves "Severe" open-ended (e.g. PM2.5 "250+"). To draw a
# line inside the Severe band we need its upper end; we use the values from
# CPCB's AQI calculator spreadsheet (e.g. PM2.5 251-380 -> 401-500).
# Anything above the top breakpoint is capped at 500, the end of the scale.
# --------------------------------------------------------------------------- #
BREAKPOINTS: dict[str, list[tuple[float, float, int, int]]] = {
    "PM2.5": [(0, 30, 0, 50), (31, 60, 51, 100), (61, 90, 101, 200),
              (91, 120, 201, 300), (121, 250, 301, 400), (251, 380, 401, 500)],
    "PM10":  [(0, 50, 0, 50), (51, 100, 51, 100), (101, 250, 101, 200),
              (251, 350, 201, 300), (351, 430, 301, 400), (431, 510, 401, 500)],
    "NO2":   [(0, 40, 0, 50), (41, 80, 51, 100), (81, 180, 101, 200),
              (181, 280, 201, 300), (281, 400, 301, 400), (401, 520, 401, 500)],
    "SO2":   [(0, 40, 0, 50), (41, 80, 51, 100), (81, 380, 101, 200),
              (381, 800, 201, 300), (801, 1600, 301, 400), (1601, 2620, 401, 500)],
    "CO":    [(0, 1.0, 0, 50), (1.1, 2.0, 51, 100), (2.1, 10, 101, 200),
              (10.1, 17, 201, 300), (17.1, 34, 301, 400), (34.1, 50, 401, 500)],
    "O3":    [(0, 50, 0, 50), (51, 100, 51, 100), (101, 168, 101, 200),
              (169, 208, 201, 300), (209, 748, 301, 400), (749, 1000, 401, 500)],
    "NH3":   [(0, 200, 0, 50), (201, 400, 51, 100), (401, 800, 101, 200),
              (801, 1200, 201, 300), (1201, 1800, 301, 400), (1801, 2400, 401, 500)],
    "Pb":    [(0, 0.5, 0, 50), (0.6, 1.0, 51, 100), (1.1, 2.0, 101, 200),
              (2.1, 3.0, 201, 300), (3.1, 3.5, 301, 400), (3.6, 4.0, 401, 500)],
}
POLLUTANTS = list(BREAKPOINTS)              # fixed order; also breaks ties
UNITS = {p: "µg/m³" for p in POLLUTANTS} | {"CO": "mg/m³"}
AVERAGING_HOURS = {p: 24 for p in POLLUTANTS} | {"CO": 8, "O3": 8}

MIN_HOURS_24H = 16   # CPCB report §3.7: "minimum of 16 hours' data"
MIN_HOURS_8H = 6     # Not specified by CPCB; our choice (6 of 8 = 75%)
MIN_POLLUTANTS = 3
PM = ("PM2.5", "PM10")
AQI_MAX = 500

CATEGORIES = [  # (lowest AQI in category, name)
    (0, "Good"), (51, "Satisfactory"), (101, "Moderate"),
    (201, "Poor"), (301, "Very Poor"), (401, "Severe"),
]


# --------------------------------------------------------------------------- #
# Scalar functions (one reading)
# --------------------------------------------------------------------------- #
def _is_missing(x: object) -> bool:
    return x is None or (isinstance(x, float) and math.isnan(x))


def _points(pollutant: str) -> list[tuple[float, int]]:
    """Every published breakpoint as a (concentration, index) point, in order:
    PM2.5 -> (0,0) (30,50) (31,51) (60,100) (61,101) ... (380,500)"""
    points = []
    for c_lo, c_hi, i_lo, i_hi in BREAKPOINTS[pollutant]:
        points += [(c_lo, i_lo), (c_hi, i_hi)]
    return points


def sub_index(pollutant: str, conc: float | None) -> float | None:
    """Sub-index for one averaged concentration. None if conc is missing.

    Uses the report's definitions literally: B_LO is the published breakpoint
    <= conc and B_HI the published breakpoint >= conc. Inside a band that is
    the band's own two ends. Published breakpoints are rounded, so there are
    small holes between bands (PM2.5 30 -> 31). For 30.5, B_LO = 30 (index 50)
    and B_HI = 31 (index 51), giving 50.5. The index is therefore continuous and
    never goes down as pollution goes up.
    (CPCB's Excel calculator instead extends the lower band through the hole:
    30.99 -> 51.65, then 31 -> 51, a small drop. Results are identical except
    inside these holes, where the gap is at most 2.4 for PM2.5 and 4.4 for CO.)
    """
    if pollutant not in BREAKPOINTS:
        raise ValueError(f"Unknown pollutant {pollutant!r}. Known: {POLLUTANTS}")
    if _is_missing(conc):
        return None
    if conc < 0:
        raise ValueError(f"{pollutant} concentration cannot be negative: {conc}")

    points = _points(pollutant)
    if conc > points[-1][0]:
        return float(AQI_MAX)   # above the top of the scale: capped at 500
    for (b_lo, i_lo), (b_hi, i_hi) in zip(points, points[1:]):
        if conc <= b_hi:
            return (i_hi - i_lo) / (b_hi - b_lo) * (conc - b_lo) + i_lo


def sub_indices(concentrations: dict[str, float | None]) -> dict[str, float]:
    """Sub-index for every pollutant present. Unknown keys raise; missing values are skipped."""
    out = {}
    for pollutant, conc in concentrations.items():
        si = sub_index(pollutant, conc)
        if si is not None:
            out[pollutant] = si
    return out


def is_valid(subs: dict[str, float]) -> bool:
    """CPCB: at least 3 pollutants, and one of them must be PM2.5 or PM10."""
    return len(subs) >= MIN_POLLUTANTS and any(p in subs for p in PM)


def round_half_up(x: float) -> int:
    """Round .5 upwards (100.5 -> 101), as published indices do."""
    # Python's round() rounds 100.5 to 100 ("banker's rounding"). Published
    # indices round .5 up, so we do it explicitly.
    return int(math.floor(x + 0.5))


def category(aqi: int | float) -> str:
    """Category for an AQI value (0-500)."""
    if aqi < 0:
        raise ValueError(f"AQI cannot be negative: {aqi}")
    name = CATEGORIES[0][1]
    for lowest, label in CATEGORIES:
        if aqi >= lowest:
            name = label
    return name


@dataclass
class AQIResult:
    aqi: int | None                 # None when the data is insufficient
    category: str | None
    dominant: str | None            # pollutant with the highest sub-index
    sub_indices: dict[str, float] = field(default_factory=dict)
    valid: bool = False
    reason: str = ""                # why it is invalid, or "" if valid


def compute_aqi(concentrations: dict[str, float | None]) -> AQIResult:
    """Full AQI from already-averaged concentrations (24 h, or 8 h for CO/O3).

    >>> r = compute_aqi({"PM2.5": 85, "PM10": 160, "NO2": 45})
    >>> r.aqi, r.category, r.dominant
    (183, 'Moderate', 'PM2.5')
    """
    subs = sub_indices(concentrations)
    if not is_valid(subs):
        reason = (f"needs >= {MIN_POLLUTANTS} pollutants, got {len(subs)}"
                  if len(subs) < MIN_POLLUTANTS else "needs PM2.5 or PM10")
        return AQIResult(None, None, None, subs, False, reason)

    # Rank on ROUNDED sub-indices so a tie is decided by POLLUTANTS order
    # rather than by invisible decimals.
    rounded = {p: round_half_up(v) for p, v in subs.items()}
    best = max(rounded.values())
    dominant = next(p for p in POLLUTANTS if rounded.get(p) == best)
    return AQIResult(best, category(best), dominant, subs, True, "")


# --------------------------------------------------------------------------- #
# Averaging rules (time series -> daily inputs)
# --------------------------------------------------------------------------- #
def daily_inputs_from_hourly(hourly: pd.DataFrame) -> pd.DataFrame:
    """Turn HOURLY readings for ONE location into the daily averages the AQI needs.

    `hourly` must have a DatetimeIndex (one row per hour) and pollutant columns.
      * 24-hour pollutants: mean of the day's hours, only if >= 16 hours exist.
      * CO and O3: running 8-hour mean (>= 6 of 8 hours), then the day's MAXIMUM
        8-hour mean. The CPCB report computes running 8-hour averages through
        the day; using the highest one means a short morning peak is not
        hidden by a clean afternoon.
    Days are calendar days of the timestamp.
    """
    if not isinstance(hourly.index, pd.DatetimeIndex):
        raise TypeError("hourly must have a DatetimeIndex")
    hourly = hourly.sort_index()
    day = hourly.index.normalize()
    out = {}
    for p in POLLUTANTS:
        if p not in hourly.columns:
            continue
        s = hourly[p]
        if AVERAGING_HOURS[p] == 24:
            mean = s.groupby(day).mean()
            count = s.groupby(day).count()
            out[p] = mean.where(count >= MIN_HOURS_24H)
        else:
            run8 = s.rolling("8h", min_periods=MIN_HOURS_8H).mean()
            out[p] = run8.groupby(day).max()
    result = pd.DataFrame(out)
    result.index.name = "Date"
    return result


# --------------------------------------------------------------------------- #
# Vectorised versions (same rules, whole columns at once)
# --------------------------------------------------------------------------- #
def sub_index_array(pollutant: str, values: ArrayLike) -> np.ndarray:
    """sub_index() for a whole array. np.interp draws straight lines between the
    breakpoint points, which is exactly the formula above, and returns the last
    point's index (500) beyond the top, which is the cap. NaN stays NaN."""
    if pollutant not in BREAKPOINTS:
        raise ValueError(f"Unknown pollutant {pollutant!r}. Known: {POLLUTANTS}")
    x = np.asarray(values, dtype=float)
    if np.any(x < 0):
        raise ValueError(f"{pollutant} concentration cannot be negative")
    xs, ys = zip(*_points(pollutant))
    out = np.interp(x, xs, ys)
    out[np.isnan(x)] = np.nan
    return out


def aqi_table(df: pd.DataFrame, pollutants: list[str] | None = None) -> pd.DataFrame:
    """compute_aqi() for every row of a DataFrame of ALREADY averaged
    concentrations. Returns aqi, category, dominant, n_pollutants, valid and one
    si_<pollutant> column (unrounded sub-index) per pollutant."""
    cols = [p for p in POLLUTANTS if p in df.columns and (pollutants is None or p in pollutants)]
    si = pd.DataFrame({f"si_{p}": sub_index_array(p, df[p]) for p in cols}, index=df.index)

    n = si.notna().sum(axis=1)
    has_pm = si[[f"si_{p}" for p in PM if p in cols]].notna().any(axis=1)
    valid = (n >= MIN_POLLUTANTS) & has_pm

    rounded = np.floor(si + 0.5)                     # round half up, per sub-index
    best = rounded.max(axis=1).where(valid)
    # dominant = first pollutant (in POLLUTANTS order) whose rounded value == best
    is_best = rounded.eq(best, axis=0)
    dominant = is_best.idxmax(axis=1).str.removeprefix("si_").where(valid)

    out = pd.DataFrame({
        "aqi": best.astype("Int64"),
        "category": category_series(best),
        "dominant": dominant,
        "n_pollutants": n,
        "valid": valid,
    }, index=df.index)
    return out.join(si)


def category_series(aqi_values: pd.Series) -> pd.Series:
    """category() for a whole Series; NaN stays NaN."""
    edges = [lowest for lowest, _ in CATEGORIES] + [np.inf]
    labels = [name for _, name in CATEGORIES]
    # right=False: bins are [0,51) [51,101) ... so 50 -> Good, 51 -> Satisfactory
    return pd.cut(aqi_values, bins=edges, labels=labels, right=False).astype("string")
