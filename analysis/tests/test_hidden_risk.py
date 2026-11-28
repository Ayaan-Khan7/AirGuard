"""Tests for hidden_risk.py with hand-built days whose answer is known."""
import numpy as np
import pandas as pd
import pytest

import aqi
import hidden_risk as hr


def _days(rows):
    """rows: list of dicts {pollutant: concentration}. Builds an aqi_daily-like frame
    with the REAL aqi_table, so category/validity come from the CPCB code."""
    conc = pd.DataFrame(rows, columns=["PM2.5", "PM10", "NO2", "SO2", "CO", "O3", "NH3"], dtype=float)
    t = aqi.aqi_table(conc)
    t["City"] = "A"
    t["Date"] = pd.date_range("2019-01-01", periods=len(conc))
    return t


def full(**kw):
    """A complete, clean day (all sub-indices low) with overrides."""
    base = {"PM2.5": 10, "PM10": 20, "NO2": 10, "SO2": 10, "CO": 0.3, "O3": 10}
    return base | kw


def test_threshold_80_is_about_80_percent_of_standard():
    t = hr.threshold_table().set_index("pollutant")
    assert t["pct_of_standard"].between(79, 82).all()
    assert t.loc["PM2.5", "standard_at_subindex_100"] == 60   # INAQS 24-h PM2.5


def test_concentration_at_inverts_sub_index():
    for p in ["PM2.5", "CO", "O3"]:
        for si in [25, 80, 100, 250]:
            assert aqi.sub_index(p, hr.concentration_at(p, si)) == pytest.approx(si)


def test_moderate_day_with_second_group_near_limit_is_hidden_risk():
    # PM2.5 85 -> sub-index 183 (Moderate); O3 85 -> 85 (near). 2 groups >= 80.
    f = hr.add_flags(_days([full(**{"PM2.5": 85, "O3": 85})]))
    assert f.loc[0, "category"] == "Moderate"
    assert f.loc[0, "n_near"] == 2 and f.loc[0, "near_combo"] == "PM+O3"
    assert f.loc[0, "hidden_risk"]


def test_pm25_plus_pm10_alone_is_not_hidden_risk():
    # Both PM high = ONE group (PM). Not hidden risk with PM counted once...
    day = full(**{"PM2.5": 85, "PM10": 160})
    assert not hr.add_flags(_days([day])).loc[0, "hidden_risk"]
    # ...but it would be if PM2.5 and PM10 were counted separately.
    assert hr.add_flags(_days([day]), group_pm=False).loc[0, "hidden_risk"]


def test_satisfactory_day_can_be_hidden_risk_only_via_near():
    # Satisfactory means every sub-index <= 100, so nothing can EXCEED;
    # two groups at 80-100 still make it a hidden-risk day.
    f = hr.add_flags(_days([full(**{"PM10": 90, "O3": 90})]))
    assert f.loc[0, "category"] == "Satisfactory"
    assert f.loc[0, "n_exceed"] == 0 and f.loc[0, "hidden_risk"]


def test_poor_day_is_never_hidden_risk():
    # AQI already says Poor: the risk is not hidden.
    f = hr.add_flags(_days([full(**{"PM2.5": 100, "O3": 90})]))
    assert f.loc[0, "category"] == "Poor" and not f.loc[0, "hidden_risk"]


def test_exceedance_count_uses_groups():
    f = hr.add_flags(_days([full(**{"PM2.5": 85, "PM10": 160, "O3": 120})]))
    assert f.loc[0, "n_exceed"] == 2 and f.loc[0, "exceed_combo"] == "PM+O3"


def test_incomplete_day_is_excluded_from_population():
    day = full(**{"PM2.5": 85, "O3": 85})
    day.pop("SO2")                           # SO2 not measured
    f = hr.add_flags(_days([day]))
    assert not f.loc[0, "complete"]
    assert hr.hidden_share(f).empty


def test_drop_removes_a_group_from_counting():
    f = hr.add_flags(_days([full(**{"PM2.5": 85, "CO": 1.8})]), drop=("CO",))
    assert f.loc[0, "n_near"] == 1 and not f.loc[0, "hidden_risk"]


def test_composite_power_mean_family():
    g = pd.DataFrame({"PM": [100.0], "NO2": [0.0], "SO2": [0.0], "CO": [0.0], "O3": [0.0]})
    assert hr.composite(g, 1).iloc[0] == pytest.approx(20)              # average
    assert hr.composite(g, 2).iloc[0] == pytest.approx(100 / np.sqrt(5))
    assert hr.composite(g, 50).iloc[0] == pytest.approx(100, rel=0.05)  # -> max = AQI
    g.loc[0, "SO2"] = np.nan
    assert np.isnan(hr.composite(g, 1).iloc[0])                         # needs all 5


def test_hidden_share_percentages():
    rows = [full(**{"PM2.5": 85, "O3": 85}),      # Moderate, hidden
            full(**{"PM2.5": 85}),                # Moderate, not hidden
            full(),                               # Good
            full(**{"PM2.5": 100, "O3": 90})]     # Poor
    s = hr.hidden_share(hr.add_flags(_days(rows))).iloc[0]
    assert (s["n_days"], s["n_ok_days"], s["n_hidden"]) == (4, 2, 1)
    assert s["pct_of_ok_days"] == 50.0 and s["pct_of_all_days"] == 25.0
    assert s["small_sample"]


def test_exceedance_distribution_has_no_missing_values():
    rows = [full(), full(**{"PM2.5": 85})]
    t = hr.exceedance_distribution(hr.add_flags(_days(rows)), ["City"])
    assert not t.isna().any().any()
    assert t.loc[0, ["0", "1", "2", "3+"]].sum() == pytest.approx(100)
