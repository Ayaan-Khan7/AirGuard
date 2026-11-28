"""
Exploratory analysis. Every function returns a DataFrame; export_all() writes
them as JSON for the API. Charts live in analysis/notebooks/03_eda.ipynb.

Inputs:
  aqi_daily  data/processed/aqi_daily.parquet       (CPCB AQI from cleaned hourly)
  clean      data/processed/city_day_clean.parquet  (cleaned daily concentrations)

Run from the repo root:   python analysis/src/eda.py
"""
import json
from datetime import date
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

import cleaning

PROCESSED = cleaning.PROCESSED_DIR
JSON_DIR = PROCESSED / "eda"

CORE = ["PM2.5", "PM10", "NO2", "SO2", "CO", "O3"]
AQI_POLLUTANTS = ["PM2.5", "PM10", "NO2", "SO2", "CO", "O3", "NH3"]
UNITS = {p: "µg/m³" for p in cleaning.POLLUTANTS} | {"CO": "mg/m³", "AQI": "index (0–500)"}

# Season split commonly used in Indian air-quality work. Sources differ on the
# exact boundaries, so it is a named constant that is easy to change.
SEASON_OF_MONTH = {12: "Winter", 1: "Winter", 2: "Winter",
                   3: "Pre-monsoon", 4: "Pre-monsoon", 5: "Pre-monsoon",
                   6: "Monsoon", 7: "Monsoon", 8: "Monsoon", 9: "Monsoon",
                   10: "Post-monsoon", 11: "Post-monsoon"}
SEASONS = ["Winter", "Pre-monsoon", "Monsoon", "Post-monsoon"]

# Nationwide lockdown phases 1–4: 25 Mar – 31 May 2020. Janta curfew was 22 Mar.
LOCKDOWN = ("03-25", "05-31")
PRE_PERIOD = ("01-01", "03-21")      # same year, before any restrictions
BASELINE_YEARS = [2018, 2019]

# Main Diwali (Lakshmi Puja) day as reported by news sources. Calendars differ
# by one day for 2015–2018, so the analysis is re-run with all dates shifted
# by -1 and +1 day to check this cannot change the conclusion.
DIWALI = {2015: "2015-11-11", 2016: "2016-10-30", 2017: "2017-10-19",
          2018: "2018-11-07", 2019: "2019-10-27"}
DIWALI_WEEK = 3          # Diwali day ± 3 days
DIWALI_SURROUND = 17     # compared with days 4..17 before and after


def load() -> tuple[pd.DataFrame, pd.DataFrame]:
    """Return (aqi_daily, city_day_clean) from data/processed."""
    aqi_daily = pd.read_parquet(PROCESSED / "aqi_daily.parquet")
    clean = pd.read_parquet(PROCESSED / "city_day_clean.parquet")
    return aqi_daily, clean


def observed_only(clean: pd.DataFrame) -> pd.DataFrame:
    """Hide interpolated values. Used where single days matter (events,
    correlations), so a filled-in straight line can't create a pattern."""
    out = clean.copy()
    for p in cleaning.POLLUTANTS:
        out.loc[out[f"{p}_imputed"], p] = np.nan
    return out


def add_season(df: pd.DataFrame) -> pd.DataFrame:
    """Add `month` and `season` columns (seasons as defined in SEASON_OF_MONTH)."""
    return df.assign(month=df["Date"].dt.month,
                     season=df["Date"].dt.month.map(SEASON_OF_MONTH))


# --------------------------------------------------------------------------- #
# 1. Dominant pollutant
# --------------------------------------------------------------------------- #
def dominant_share(aqi_daily: pd.DataFrame, by: list[str], min_aqi: int | None = None) -> pd.DataFrame:
    """% of valid AQI days on which each pollutant is dominant, per group.
    min_aqi=101 keeps only Moderate-or-worse days. On clean days the "dominant"
    pollutant is just the one closest to its limit (often CO, whose Good band
    ends at 1 mg/m³), which says little about risk."""
    d = aqi_daily[aqi_daily["valid"]]
    if min_aqi is not None:
        d = d[d["aqi"] >= min_aqi]
    d = add_season(d)
    counts = d.groupby(by)["dominant"].value_counts().unstack(fill_value=0)
    counts = counts.reindex(columns=AQI_POLLUTANTS, fill_value=0)
    share = counts.div(counts.sum(axis=1), axis=0).mul(100).round(1)
    share["n_days"] = counts.sum(axis=1)
    return share.reset_index()


def dominant_share_by_season_city_weighted(aqi_daily: pd.DataFrame) -> pd.DataFrame:
    """Season shares where every city counts equally (average of city shares),
    so cities with 5 years of data don't outvote cities with 5 months."""
    per_city = dominant_share(aqi_daily, ["City", "season"])
    out = per_city.groupby("season")[AQI_POLLUTANTS].mean().round(1)
    out["n_cities"] = per_city.groupby("season").size()
    return out.reindex(SEASONS).reset_index()


# --------------------------------------------------------------------------- #
# 2. Monthly / seasonal patterns
# --------------------------------------------------------------------------- #
def monthly_medians(clean: pd.DataFrame, aqi_daily: pd.DataFrame) -> pd.DataFrame:
    """Median concentration (and median AQI) per city and calendar month."""
    conc = clean.assign(month=clean["Date"].dt.month).groupby(["City", "month"])[CORE].median()
    a = aqi_daily[aqi_daily["valid"]]
    conc["AQI"] = a.groupby(["City", a["Date"].dt.month.rename("month")])["aqi"].median()
    conc["n_days"] = clean.assign(month=clean["Date"].dt.month).groupby(["City", "month"]).size()
    return conc.round(2).reset_index()


def seasonal_index(monthly: pd.DataFrame) -> pd.DataFrame:
    """Each city's monthly median divided by that city's own median across months
    (1.0 = typical for that city), then the median across cities. Shows the
    SHAPE of the year without Delhi's high levels dominating."""
    cols = CORE + ["AQI"]
    rel = monthly.copy()
    rel[cols] = monthly[cols] / monthly.groupby("City")[cols].transform("median")
    out = rel.groupby("month")[cols].median().round(3)
    out["n_cities"] = rel.groupby("month")["City"].nunique()
    return out.reset_index()


def category_share_by_month(aqi_daily: pd.DataFrame) -> pd.DataFrame:
    """% of valid city-days in each AQI category, per calendar month (all cities)."""
    a = aqi_daily[aqi_daily["valid"]]
    cats = ["Good", "Satisfactory", "Moderate", "Poor", "Very Poor", "Severe"]
    t = pd.crosstab(a["Date"].dt.month.rename("month"), a["category"])
    t = t.reindex(columns=cats, fill_value=0)
    share = t.div(t.sum(axis=1), axis=0).mul(100).round(1)
    share["n_days"] = t.sum(axis=1)
    return share.reset_index()


# --------------------------------------------------------------------------- #
# 3. Correlations
# --------------------------------------------------------------------------- #
def spearman_within_cities(clean: pd.DataFrame, cols: list[str] = cleaning.POLLUTANTS,
                           min_pairs: int = 100) -> pd.DataFrame:
    """Spearman correlation for every pollutant pair, computed INSIDE each city
    (observed values only), then summarised across cities.
    Pooling all cities together would mix 'Delhi is dirtier than Kochi' into
    'these two pollutants move together' (a classic Simpson's-paradox trap)."""
    obs = observed_only(clean)
    rows = []
    for city, g in obs.groupby("City"):
        for i, a in enumerate(cols):
            for b in cols[i + 1:]:
                pair = g[[a, b]].dropna()
                if len(pair) >= min_pairs:
                    # Spearman = Pearson correlation of the ranks (ties get the
                    # average rank). Same result as scipy.stats.spearmanr.
                    rho = pair[a].rank().corr(pair[b].rank())
                    rows.append({"City": city, "a": a, "b": b, "rho": rho, "n": len(pair)})
    per_city = pd.DataFrame(rows)
    summary = per_city.groupby(["a", "b"]).agg(
        median_rho=("rho", "median"),
        q25=("rho", lambda s: s.quantile(0.25)),
        q75=("rho", lambda s: s.quantile(0.75)),
        n_cities=("rho", "size"),
        pct_cities_positive=("rho", lambda s: 100 * (s > 0).mean()),
    ).round(3).reset_index()
    return summary.sort_values("median_rho", key=abs, ascending=False).reset_index(drop=True)


def correlation_matrix(summary: pd.DataFrame, cols: list[str] = cleaning.POLLUTANTS) -> pd.DataFrame:
    """Square matrix of median within-city Spearman rho (1 on the diagonal)."""
    m = pd.DataFrame(np.eye(len(cols)), index=cols, columns=cols)
    for r in summary.itertuples():
        m.loc[r.a, r.b] = m.loc[r.b, r.a] = r.median_rho
    return m


# --------------------------------------------------------------------------- #
# 4a. COVID lockdown
# --------------------------------------------------------------------------- #
def _window_mean(df: pd.DataFrame, year: int, window: tuple[str, str], cols: list[str],
                 min_coverage: float) -> pd.DataFrame:
    """Per-city mean over one year's date window; NaN where coverage is too low."""
    start, end = (pd.Timestamp(f"{year}-{d}") for d in window)
    w = df[df["Date"].between(start, end)]
    days = (end - start).days + 1
    means = w.groupby("City")[cols].mean()
    coverage = w.groupby("City")[cols].count() / days
    return means.where(coverage >= min_coverage)


def _baseline_mean(df: pd.DataFrame, window: tuple[str, str], cols: list[str],
                   min_coverage: float) -> pd.DataFrame:
    """Average of the window means over BASELINE_YEARS, but only where EVERY
    baseline year has enough data (otherwise one year would silently stand in)."""
    per_year = pd.concat([_window_mean(df, y, window, cols, min_coverage) for y in BASELINE_YEARS],
                         keys=BASELINE_YEARS)
    by_city = per_year.groupby(level=1)
    return by_city.mean().where(by_city.count() == len(BASELINE_YEARS))


def lockdown_effect(clean: pd.DataFrame, aqi_daily: pd.DataFrame,
                    min_coverage: float = 0.7) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Per city and pollutant:
        raw_change      = mean(lockdown 2020) / mean(same dates 2018–19) − 1
        adjusted_change = raw ratio / pre-lockdown ratio (Jan 1–Mar 21, 2020 vs 2018–19) − 1
    The adjustment removes differences that existed BEFORE the lockdown (a
    cleaner winter in 2020, a long-term trend, station changes). It is a
    difference-in-differences on the log scale. Weather is NOT controlled.
    Only cities with >= 70% of days present in every window are used."""
    obs = observed_only(clean).merge(aqi_daily[["City", "Date", "aqi"]].rename(columns={"aqi": "AQI"}),
                                     on=["City", "Date"], how="left")
    obs["AQI"] = obs["AQI"].astype(float)
    cols = CORE + ["AQI"]

    lock20 = _window_mean(obs, 2020, LOCKDOWN, cols, min_coverage)
    pre20 = _window_mean(obs, 2020, PRE_PERIOD, cols, min_coverage)
    lock_base = _baseline_mean(obs, LOCKDOWN, cols, min_coverage)
    pre_base = _baseline_mean(obs, PRE_PERIOD, cols, min_coverage)

    raw = lock20 / lock_base
    adjusted = raw / (pre20 / pre_base)
    per_city = pd.concat({"raw_change_pct": (raw - 1) * 100,
                          "adjusted_change_pct": (adjusted - 1) * 100}, axis=1)
    per_city = per_city.stack(level=1, future_stack=True).rename_axis(["City", "pollutant"]).reset_index()
    per_city = per_city.dropna(subset=["adjusted_change_pct"]).round(1)

    summary = per_city.groupby("pollutant").agg(
        median_raw_change_pct=("raw_change_pct", "median"),
        median_adjusted_change_pct=("adjusted_change_pct", "median"),
        n_cities=("City", "size"),
        pct_cities_decreased=("adjusted_change_pct", lambda s: 100 * (s < 0).mean()),
    ).round(1).reindex(cols).reset_index()
    return summary, per_city


# --------------------------------------------------------------------------- #
# 4b. Diwali
# --------------------------------------------------------------------------- #
def diwali_effect(clean: pd.DataFrame, shift_days: int = 0, dates: dict | None = None,
                  min_week_days: int = 5, min_surround_days: int = 20
                  ) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    """For each city-year: mean in Diwali week (day −3..+3) divided by the mean of
    the surrounding days (−17..−4 and +4..+17). Using days on BOTH sides cancels a
    steady seasonal rise (pollution climbs through Oct–Nov), which a
    'before only' comparison would wrongly credit to Diwali.
    Returns (summary per pollutant, per city-year ratios, median curve by day)."""
    obs = observed_only(clean)
    dates = dates or DIWALI
    ratios, curves = [], []
    for year, d in dates.items():
        center = pd.Timestamp(d) + pd.Timedelta(days=shift_days)
        w = obs[obs["Date"].between(center - pd.Timedelta(days=DIWALI_SURROUND),
                                    center + pd.Timedelta(days=DIWALI_SURROUND))].copy()
        w["offset"] = (w["Date"] - center).dt.days
        in_week = w["offset"].abs() <= DIWALI_WEEK
        for city, g in w.groupby("City"):
            gw, gs = g[in_week[g.index]], g[~in_week[g.index]]
            for p in CORE:
                if gw[p].count() >= min_week_days and gs[p].count() >= min_surround_days:
                    base = gs[p].mean()
                    # Fireworks peak on Diwali NIGHT, so the daily mean of the
                    # day after (00:00-24:00) captures most of it.
                    day_after = g.loc[g["offset"] == 1, p]
                    ratios.append({"City": city, "year": year, "pollutant": p,
                                   "ratio": gw[p].mean() / base,
                                   "ratio_day_after": (day_after.iloc[0] / base) if day_after.notna().any() else np.nan})
                    curves.append(g[["offset"]].assign(pollutant=p, rel=g[p] / base))
    per = pd.DataFrame(ratios)
    summary = per.groupby("pollutant").agg(
        median_ratio=("ratio", "median"),
        q25=("ratio", lambda s: s.quantile(0.25)),
        q75=("ratio", lambda s: s.quantile(0.75)),
        n_city_years=("ratio", "size"),
        pct_higher_in_diwali_week=("ratio", lambda s: 100 * (s > 1).mean()),
        median_ratio_day_after=("ratio_day_after", "median"),
        pct_higher_day_after=("ratio_day_after", lambda s: 100 * (s.dropna() > 1).mean()),
    ).round(3).reindex(CORE).reset_index()
    curve = (pd.concat(curves).groupby(["pollutant", "offset"])["rel"]
             .median().round(3).reset_index().rename(columns={"rel": "median_relative"}))
    return summary, per.round(3), curve


def diwali_placebo(clean: pd.DataFrame, offsets: tuple[int, ...] = (-35, -28, 28, 35)) -> pd.DataFrame:
    """Same calculation on dates with NO festival (Diwali ± 4–5 weeks). If the
    method were biased by the season, these would also show ratios far from 1."""
    rows = []
    for off in offsets:
        s, _, _ = diwali_effect(clean, shift_days=off)
        rows.append(s.assign(placebo_offset_days=off))
    return pd.concat(rows, ignore_index=True)


# --------------------------------------------------------------------------- #
# JSON export for the API
# --------------------------------------------------------------------------- #
def _records(df: pd.DataFrame) -> list[dict]:
    """DataFrame -> list of dicts with NaN as null and plain Python numbers."""
    return json.loads(df.to_json(orient="records", date_format="iso"))


def write_json(name: str, data: Any, title: str, description: str, method: str,
               extra: dict | None = None, folder: Path | None = None) -> Path:
    """Write {"meta": ..., "data": ...} to <folder>/<name>.json and return the path.
    `meta` documents title, method, units and source, so the API can show them."""
    folder = folder or JSON_DIR
    folder.mkdir(parents=True, exist_ok=True)
    payload = {
        "meta": {
            "title": title, "description": description, "method": method,
            "units": UNITS,
            "source": "Kaggle 'Air Quality Data in India (2015–2020)' (CPCB data), cleaned; "
                      "AQI recomputed with the CPCB method from cleaned hourly data.",
            "generated": date.today().isoformat(),
            **(extra or {}),
        },
        "data": data,
    }
    path = folder / f"{name}.json"
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=1, allow_nan=False), encoding="utf-8")
    return path


def export_all() -> list[Path]:
    """Compute every EDA result and write the JSON files the API serves."""
    aqi_daily, clean = load()
    paths = []

    paths.append(write_json(
        "dominant_by_city", _records(dominant_share(aqi_daily, ["City"])),
        "Dominant pollutant by city",
        "% of valid AQI days on which each pollutant has the highest sub-index.",
        "CPCB AQI from cleaned hourly data; ties broken in order " + ", ".join(AQI_POLLUTANTS) + "."))
    paths.append(write_json(
        "dominant_by_city_unhealthy", _records(dominant_share(aqi_daily, ["City"], min_aqi=101)),
        "Dominant pollutant by city, Moderate-or-worse days",
        "As dominant_by_city, but only days with AQI >= 101. On clean days the dominant "
        "pollutant is simply the one closest to its limit, which says little about risk.",
        "CPCB AQI from cleaned hourly data."))
    paths.append(write_json(
        "dominant_by_city_season",_records(dominant_share(aqi_daily, ["City", "season"])),
        "Dominant pollutant by city and season", "As dominant_by_city, split by season.",
        "Seasons: " + json.dumps(SEASON_OF_MONTH)))
    paths.append(write_json(
        "dominant_by_season", _records(dominant_share_by_season_city_weighted(aqi_daily)),
        "Dominant pollutant by season (all cities)",
        "Average of the city-level shares, so each city counts equally.",
        "Seasons: " + json.dumps(SEASON_OF_MONTH)))

    monthly = monthly_medians(clean, aqi_daily)
    paths.append(write_json(
        "monthly_by_city", _records(monthly), "Monthly medians by city",
        "Median daily concentration and median AQI per city and calendar month (all years pooled).",
        "Cleaned daily data (short gaps interpolated). Cities cover different years."))
    paths.append(write_json(
        "seasonal_index", _records(seasonal_index(monthly)), "Seasonal pattern (all cities)",
        "Monthly median relative to each city's own typical level (1.0 = typical), median across cities.",
        "Unitless ratio."))
    paths.append(write_json(
        "aqi_category_by_month", _records(category_share_by_month(aqi_daily)),
        "AQI category share by month", "% of valid city-days in each CPCB category.",
        "All city-days pooled: cities with more data weigh more."))

    corr = spearman_within_cities(clean)
    paths.append(write_json(
        "correlations", _records(corr), "Spearman correlations between pollutants",
        "Correlation of daily values computed within each city, summarised across cities.",
        "Observed (non-interpolated) values; cities with >= 100 paired days."))

    lock_summary, lock_city = lockdown_effect(clean, aqi_daily)
    paths.append(write_json(
        "lockdown", {"summary": _records(lock_summary), "by_city": _records(lock_city)},
        "COVID-19 lockdown vs same dates in 2018–2019",
        "% change in mean concentration, 25 Mar – 31 May 2020 vs 2018–2019.",
        "adjusted_change = raw ratio divided by the pre-lockdown (1 Jan – 21 Mar) ratio. "
        "Weather not controlled. Cities need >= 70% of days in every window.",
        {"lockdown_window": LOCKDOWN, "pre_window": PRE_PERIOD, "baseline_years": BASELINE_YEARS}))

    d_summary, d_per, d_curve = diwali_effect(clean)
    paths.append(write_json(
        "diwali", {"summary": _records(d_summary), "by_city_year": _records(d_per),
                   "curve": _records(d_curve),
                   "placebo": _records(diwali_placebo(clean))},
        "Diwali week vs surrounding weeks",
        "Ratio of mean concentration in Diwali day ±3 to days 4–17 before and after.",
        "Observed values only. Placebo = same method on non-festival dates.",
        {"diwali_dates": DIWALI}))
    return paths


if __name__ == "__main__":
    for p in export_all():
        print("Wrote", p.relative_to(cleaning.ROOT))
