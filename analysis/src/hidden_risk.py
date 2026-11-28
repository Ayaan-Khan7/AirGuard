"""
Hidden-risk analysis: when does the official AQI category understate the risk
because several pollutants are high at the same time?

Background (CPCB report, §2.5 and §3.3):
  * A sub-index of 100 means the concentration is AT the national standard
    (INAQS); 50 means half the standard.
  * CPCB chose AQI = MAX(sub-indices) on purpose. Adding sub-indices causes
    "ambiguity" (two pollutants at 70, both legal, sum to 140), and averaging
    causes "eclipsing" (one violation diluted by a clean pollutant).
    The max avoids both, but it shows only ONE pollutant. This module measures
    what that leaves out. It does NOT claim the AQI is computed wrongly.

Run from the repo root:   python analysis/src/hidden_risk.py
"""
from pathlib import Path

import numpy as np
import pandas as pd

import aqi
import cleaning
import eda

PROCESSED = cleaning.PROCESSED_DIR
JSON_DIR = PROCESSED / "hidden_risk"
FLAGS_PATH = PROCESSED / "hidden_risk_daily.parquet"

# PM2.5 is part of PM10 (median within-city Spearman 0.91, Part 3), so they are
# one pollution problem. They are counted as ONE group, using the higher
# sub-index. Decided before looking at results; the ungrouped version is
# reported as a sensitivity check.
GROUPS = {"PM": ["PM2.5", "PM10"], "NO2": ["NO2"], "SO2": ["SO2"],
          "CO": ["CO"], "O3": ["O3"], "NH3": ["NH3"]}
CORE_GROUPS = ["PM", "NO2", "SO2", "CO", "O3"]   # NH3 is too sparse (e.g. never measured in Ahmedabad)

NEAR = 80          # rounded sub-index >= 80  ~ concentration >= 80% of the standard
EXCEED = 101       # rounded sub-index > 100  = concentration above the standard
OK_CATEGORIES = ["Satisfactory", "Moderate"]
SENSITIVITY_NEAR = [70, 80, 90, 101]
MIN_OK_DAYS = 100  # below this, a city's % is flagged small_sample

COMPOSITE_P = {"composite_p1": 1, "composite_p2": 2, "composite_p4": 4}
RANK_YEAR = 2019           # last full pre-COVID year; same period for every city
MIN_COMPLETE_DAYS = 0.7    # city needs complete days on >= 70% of RANK_YEAR


# --------------------------------------------------------------------------- #
# Threshold justification
# --------------------------------------------------------------------------- #
def concentration_at(pollutant: str, sub_index: float) -> float:
    """Invert the sub-index line: which concentration gives this sub-index?"""
    points = aqi._points(pollutant)
    for (c_lo, i_lo), (c_hi, i_hi) in zip(points, points[1:]):
        if sub_index <= i_hi:
            return c_lo + (sub_index - i_lo) * (c_hi - c_lo) / (i_hi - i_lo)
    raise ValueError("sub_index above scale")


def threshold_table(near: int = NEAR) -> pd.DataFrame:
    """For each pollutant: the standard (sub-index 100) and the concentration
    at the 'near' threshold, as a share of the standard."""
    rows = []
    for p in ["PM2.5", "PM10", "NO2", "SO2", "CO", "O3", "NH3"]:
        std = concentration_at(p, 100)
        c = concentration_at(p, near)
        rows.append({"pollutant": p, "unit": aqi.UNITS[p], "averaging_hours": aqi.AVERAGING_HOURS[p],
                     "standard_at_subindex_100": std, f"concentration_at_subindex_{near}": round(c, 3),
                     "pct_of_standard": round(100 * c / std, 1)})
    return pd.DataFrame(rows)


# --------------------------------------------------------------------------- #
# Daily flags
# --------------------------------------------------------------------------- #
def rounded_sub_indices(aqi_daily: pd.DataFrame) -> pd.DataFrame:
    """Sub-indices rounded half-up, the same rounding the published AQI uses."""
    cols = [p for p in aqi.POLLUTANTS if f"si_{p}" in aqi_daily.columns]
    si = aqi_daily[[f"si_{p}" for p in cols]].set_axis(cols, axis=1)
    return np.floor(si + 0.5)


def group_sub_indices(si: pd.DataFrame) -> pd.DataFrame:
    """One column per group = the highest sub-index in that group (NaN if none measured)."""
    return pd.DataFrame({g: si[[m for m in members if m in si]].max(axis=1)
                         for g, members in GROUPS.items()})


def _combo(mask: pd.DataFrame) -> pd.Series:
    """Row-wise '+'-joined names of the columns that are True, e.g. 'PM+O3'."""
    parts = [np.where(mask[c], c + "+", "") for c in mask.columns]
    return pd.Series(["".join(t).rstrip("+") for t in zip(*parts)], index=mask.index)


def add_flags(aqi_daily: pd.DataFrame, near: int = NEAR, group_pm: bool = True,
              drop: tuple = ()) -> pd.DataFrame:
    """One row per city-day with:
      n_exceed     pollutant groups above the standard (sub-index > 100)
      n_near       pollutant groups at or above `near`
      near_combo   which groups, e.g. 'PM+O3'
      complete     all 5 core groups measured (fair comparison across cities)
      hidden_risk  valid AQI, category Satisfactory/Moderate, AND n_near >= 2
    drop: groups/pollutants to ignore when counting (robustness check, e.g. ("CO",)).
    """
    si = rounded_sub_indices(aqi_daily)
    groups = group_sub_indices(si)
    units = (groups if group_pm else si).drop(columns=list(drop))
    near_mask = units >= near
    exceed_mask = units >= EXCEED

    out = aqi_daily[["City", "Date", "aqi", "category", "dominant", "valid"]].copy()
    out["n_exceed"] = exceed_mask.sum(axis=1)
    out["n_near"] = near_mask.sum(axis=1)
    out["exceed_combo"] = _combo(exceed_mask)
    out["near_combo"] = _combo(near_mask)
    out["complete"] = groups[CORE_GROUPS].notna().all(axis=1)
    out["hidden_risk"] = out["valid"] & out["category"].isin(OK_CATEGORIES) & (out["n_near"] >= 2)
    out["season"] = out["Date"].dt.month.map(eda.SEASON_OF_MONTH)
    for name, p in COMPOSITE_P.items():
        out[name] = composite(groups[CORE_GROUPS], p)
    return out


# --------------------------------------------------------------------------- #
# Composite score
# --------------------------------------------------------------------------- #
def composite(group_si: pd.DataFrame, p: float) -> pd.Series:
    """Power mean of the core-group sub-indices:  ( mean(SI_i ** p) ) ** (1/p)

    One formula, one dial:
      p = 1    plain average: every group counts equally (most 'eclipsing')
      p = 2,4  high sub-indices count more and more
      p -> oo  the maximum, i.e. exactly the official AQI
    So the official AQI is the extreme end of this family, and we can see how
    rankings change as we move away from it. It stays on the 0-500 scale.
    Requires all 5 core groups; otherwise NaN (missing ones would bias it)."""
    complete = group_si.notna().all(axis=1)
    score = (group_si.pow(p).mean(axis=1)) ** (1 / p)
    return score.where(complete)


# --------------------------------------------------------------------------- #
# Summaries
# --------------------------------------------------------------------------- #
def _population(flags: pd.DataFrame) -> pd.DataFrame:
    """Valid AQI AND all 5 core groups measured. A city that measures fewer
    pollutants has fewer chances to show 2+ high ones, so incomplete days
    would make poorly monitored cities look safer."""
    return flags[flags["valid"] & flags["complete"]]


def hidden_share(flags: pd.DataFrame, by: list[str] | None = None) -> pd.DataFrame:
    """Hidden-risk days as % of Satisfactory/Moderate days, overall or grouped by `by`."""
    d = _population(flags).assign(
        ok=lambda x: x["category"].isin(OK_CATEGORIES),
        satisfactory_hidden=lambda x: x["hidden_risk"] & (x["category"] == "Satisfactory"),
    )
    g = d.groupby(by) if by else d.groupby(lambda _: "all")
    out = pd.DataFrame({
        "n_days": g.size(),
        "n_ok_days": g["ok"].sum(),
        "n_hidden": g["hidden_risk"].sum(),
        "n_satisfactory_hidden": g["satisfactory_hidden"].sum(),
    })
    out["pct_of_all_days"] = (100 * out["n_hidden"] / out["n_days"]).round(1)
    out["pct_of_ok_days"] = (100 * out["n_hidden"] / out["n_ok_days"]).round(1)
    # Fewer than 100 Satisfactory/Moderate days: one week more or less moves the
    # % by several points. The app should show these greyed out.
    out["small_sample"] = out["n_ok_days"] < MIN_OK_DAYS
    return out.reset_index().rename(columns={"index": "group"})


def combination_share(flags: pd.DataFrame, by: list[str] | None = None, top: int = 10) -> pd.DataFrame:
    """Which pollutant groups are near/above the limit together on hidden-risk days."""
    d = _population(flags)
    d = d[d["hidden_risk"]]
    keys = (by or []) + ["near_combo"]
    counts = d.groupby(keys).size().rename("n_days").reset_index()
    total = counts.groupby(by)["n_days"].transform("sum") if by else counts["n_days"].sum()
    counts["pct_of_hidden_days"] = (100 * counts["n_days"] / total).round(1)
    counts = counts.sort_values((by or []) + ["n_days"], ascending=[True] * len(by or []) + [False])
    return counts.groupby(by).head(top) if by else counts.head(top)


def involvement(flags: pd.DataFrame) -> pd.DataFrame:
    """% of hidden-risk days on which each group is one of the high ones."""
    d = _population(flags)
    groups = d.loc[d["hidden_risk"], "near_combo"].str.split("+")
    return pd.DataFrame([{"group": g, "pct_of_hidden_days": round(100 * groups.apply(lambda s: g in s).mean(), 1)}
                         for g in GROUPS])


def exceedance_distribution(flags: pd.DataFrame, by: list[str] | None = None) -> pd.DataFrame:
    """% of days with 0, 1, 2, 3+ groups above the standard."""
    d = _population(flags).assign(n=lambda x: x["n_exceed"].clip(upper=3).map({0: "0", 1: "1", 2: "2", 3: "3+"}))
    keys = by or []
    t = (d.groupby(keys)["n"].value_counts(normalize=True) if keys
         else d["n"].value_counts(normalize=True)).mul(100).round(1)
    t = t.unstack() if keys else t.to_frame().T
    # A count that never occurs in a city is 0%, not missing.
    return t.reindex(columns=["0", "1", "2", "3+"]).fillna(0).reset_index(drop=not keys)


def sensitivity(aqi_daily: pd.DataFrame) -> pd.DataFrame:
    """Headline % for every threshold choice, PM grouped and not grouped."""
    rows = []
    variants = [("PM counted once", True, ()), ("PM2.5 and PM10 separate", False, ()),
                ("PM counted once, CO ignored", True, ("CO",))]
    for label, group_pm, drop in variants:
        for near in SENSITIVITY_NEAR:
            h = hidden_share(add_flags(aqi_daily, near=near, group_pm=group_pm, drop=drop)).iloc[0]
            rows.append({"variant": label, "near_threshold": near,
                         "pct_of_ok_days": h["pct_of_ok_days"], "pct_of_all_days": h["pct_of_all_days"],
                         "n_hidden": int(h["n_hidden"])})
    return pd.DataFrame(rows)


def city_rankings(flags: pd.DataFrame) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Rank cities by mean daily official AQI and by each composite, using only
    RANK_YEAR (same period for every city) and complete days.
    Rank 1 = most polluted."""
    d = _population(flags)
    d = d[d["Date"].dt.year == RANK_YEAR]
    n = d.groupby("City").size()
    keep = n[n >= MIN_COMPLETE_DAYS * 365].index
    d = d[d["City"].isin(keep)].assign(aqi=lambda x: x["aqi"].astype(float))
    scores = d.groupby("City")[["aqi"] + list(COMPOSITE_P)].mean().round(1)
    scores["pct_hidden_risk_days"] = (100 * d.groupby("City")["hidden_risk"].mean()).round(1)
    scores["n_days"] = n[keep]
    ranks = scores.drop(columns="n_days").rank(ascending=False, method="min").astype(int).add_prefix("rank_")
    table = scores.join(ranks).sort_values("rank_aqi").reset_index()
    agreement = pd.DataFrame([{
        "score": s,
        # Pearson on ranks = Spearman
        "spearman_vs_aqi_rank": round(table["rank_aqi"].corr(table[f"rank_{s}"]), 3),
        "cities_changing_rank": int((table["rank_aqi"] != table[f"rank_{s}"]).sum()),
        "max_rank_shift": int((table["rank_aqi"] - table[f"rank_{s}"]).abs().max()),
        "n_cities": len(table),
    } for s in list(COMPOSITE_P) + ["pct_hidden_risk_days"]])
    return table, agreement


# --------------------------------------------------------------------------- #
# Export
# --------------------------------------------------------------------------- #
DEFINITION = {
    "near_threshold_subindex": NEAR, "exceed_threshold_subindex": EXCEED,
    "ok_categories": OK_CATEGORIES, "min_groups_near": 2,
    "pm_counted_once": True, "core_groups": CORE_GROUPS,
    "population": "valid AQI days with all 5 core groups measured",
    "text": "A hidden-risk day has an official AQI category of Satisfactory or Moderate, "
            "but 2 or more pollutant groups at sub-index >= 80 (about 80% of the national standard or more). "
            "PM2.5 and PM10 count as one group (PM).",
}


def export_all() -> list[Path]:
    """Flag every day, write hidden_risk_daily.parquet and the JSON files the API serves."""
    aqi_daily = pd.read_parquet(PROCESSED / "aqi_daily.parquet")
    flags = add_flags(aqi_daily)
    flags.to_parquet(FLAGS_PATH, index=False)

    rec = eda._records
    method = "CPCB AQI from cleaned hourly data; " + DEFINITION["text"]
    extra = {"definition": DEFINITION}
    paths = []
    w = lambda name, data, title, desc: paths.append(
        eda.write_json(name, data, title, desc, method, extra, folder=JSON_DIR))

    overall = hidden_share(flags).iloc[0]
    w("summary", {
        "overall": rec(hidden_share(flags)),
        "by_category": rec(hidden_share(flags, ["category"])),
        "exceedance_distribution": rec(exceedance_distribution(flags)),
        "group_involvement": rec(involvement(flags)),
        "thresholds": rec(threshold_table()),
        "sensitivity": rec(sensitivity(aqi_daily)),
    }, "Hidden-risk summary",
       f"{overall['pct_of_ok_days']}% of Satisfactory/Moderate days have 2+ pollutant groups near or above their limits.")
    w("by_city", rec(hidden_share(flags, ["City"])), "Hidden-risk days by city",
      "Share of days (and of Satisfactory/Moderate days) that are hidden-risk days.")
    w("by_season", rec(hidden_share(flags, ["season"])), "Hidden-risk days by season", "As by_city, per season.")
    w("by_city_season", rec(hidden_share(flags, ["City", "season"])), "Hidden-risk days by city and season",
      "As by_city, per city and season.")
    w("combinations", {"overall": rec(combination_share(flags)),
                       "by_city": rec(combination_share(flags, ["City"], top=5))},
      "Pollutant combinations on hidden-risk days", "Which groups are near/above their limits together.")
    w("exceedance_by_city", rec(exceedance_distribution(flags, ["City"])),
      "Multi-pollutant exceedance by city", "% of days with 0, 1, 2, 3+ groups above the standard (sub-index > 100).")
    table, agreement = city_rankings(flags)
    w("rankings", {"cities": rec(table), "agreement": rec(agreement)},
      f"City rankings {RANK_YEAR}: official AQI vs composite scores",
      "Mean daily score per city; rank 1 = most polluted. Composite = power mean of the 5 core group sub-indices.")
    return paths


if __name__ == "__main__":
    for p in export_all():
        print("Wrote", p.relative_to(cleaning.ROOT))
    print("Wrote", FLAGS_PATH.relative_to(cleaning.ROOT))
