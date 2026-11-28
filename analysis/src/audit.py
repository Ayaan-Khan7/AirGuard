"""
Read-only data-audit helpers. Nothing here changes data; cleaning.py does that.
Used by analysis/notebooks/01_data_audit.ipynb.
"""
import numpy as np
import pandas as pd

CORE = ["PM2.5", "PM10", "NO2", "SO2", "CO", "O3"]   # the six pollutants this project studies


def missing_pct(df: pd.DataFrame, cols: list[str]) -> pd.DataFrame:
    """City x pollutant table: % of that city's days with no value."""
    return (df[cols].isna().groupby(df["City"]).mean() * 100).round(1)


def monthly_coverage(df: pd.DataFrame, cols: list[str] = CORE) -> pd.DataFrame:
    """City x month table: share of (day, pollutant) cells observed in that month.
    1.0 = all six pollutants on every day; NaN = city not in the dataset yet."""
    observed = df[cols].notna().mean(axis=1)
    month = df["Date"].dt.to_period("M")
    return observed.groupby([df["City"], month]).mean().unstack()


def gap_lengths(df: pd.DataFrame, col: str) -> pd.Series:
    """Every run of consecutive missing days for one pollutant, per city.
    Requires the daily grid (cleaning.to_daily_grid) so rows == days."""
    lengths = []
    for _, g in df.groupby("City"):
        isna = g[col].isna()
        run_id = (isna != isna.shift()).cumsum()
        runs = isna.groupby(run_id).agg(["first", "size"])
        lengths += runs.loc[runs["first"], "size"].tolist()
    return pd.Series(lengths, name=col, dtype="int64")


def gap_summary(df: pd.DataFrame, cols: list[str] = CORE) -> pd.DataFrame:
    """Per pollutant: number of gaps, how many are short, and the longest gap (days)."""
    rows = []
    for col in cols:
        g = gap_lengths(df, col)
        rows.append({
            "pollutant": col, "n_gaps": len(g),
            "gaps_1_day": int((g == 1).sum()),
            "gaps_le_3_days": int((g <= 3).sum()),
            "missing_days_total": int(g.sum()),
            "missing_days_in_gaps_le_3": int(g[g <= 3].sum()),
            "longest_gap": int(g.max()) if len(g) else 0,
        })
    return pd.DataFrame(rows)


def interpolation_error_by_gap(df: pd.DataFrame, cols: list[str] = CORE,
                               max_len: int = 10, per_series: int = 30,
                               seed: int = 42) -> pd.DataFrame:
    """Hide REAL values in artificial gaps of length L, fill them by straight-line
    interpolation, and measure the error. Error is divided by the series' median
    so PM10 (~100 µg/m³) and CO (~1 mg/m³) are comparable.
    Run on data AFTER impossible values are removed (zeros would break the median)."""
    rng = np.random.default_rng(seed)
    out = []
    for L in range(1, max_len + 1):
        errs = []
        for _, g in df.groupby("City"):
            for col in cols:
                s = g[col].to_numpy()
                ok = ~np.isnan(s)
                # a start i is usable when days i-1 .. i+L are all observed
                starts = [i for i in range(1, len(s) - L) if ok[i - 1:i + L + 1].all()]
                if not starts:
                    continue
                scale = np.nanmedian(s)
                for i in rng.choice(starts, size=min(per_series, len(starts)), replace=False):
                    steps = np.arange(1, L + 1) / (L + 1)
                    guess = s[i - 1] + (s[i + L] - s[i - 1]) * steps
                    errs.extend(np.abs(guess - s[i:i + L]) / scale)
        out.append({"gap_len": L, "n": len(errs),
                    "median_rel_error": float(np.median(errs)),
                    "p90_rel_error": float(np.percentile(errs, 90))})
    return pd.DataFrame(out)
