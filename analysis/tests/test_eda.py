"""Tests for eda.py on small synthetic data with known answers."""
import json

import numpy as np
import pandas as pd
import pytest

import cleaning
import eda


def _clean_frame(city, dates, values: dict):
    """Minimal frame shaped like city_day_clean.parquet."""
    df = pd.DataFrame({"City": city, "Date": pd.to_datetime(dates)})
    for p in cleaning.POLLUTANTS:
        df[p] = values.get(p, np.nan)
        df[f"{p}_imputed"] = False
    return df


def test_diwali_symmetric_window_cancels_a_linear_trend():
    # Pollution rising steadily by 1 unit/day and NO festival effect:
    # the Diwali week must come out at exactly 1.0x the surrounding days.
    days = pd.date_range("2019-10-01", "2019-11-30")
    trend = 50 + np.arange(len(days), dtype=float)
    df = _clean_frame("A", days, {p: trend for p in eda.CORE})
    summary, _, _ = eda.diwali_effect(df, dates={2019: "2019-10-27"})
    assert summary.set_index("pollutant").loc["PM2.5", "median_ratio"] == pytest.approx(1.0)


def test_diwali_detects_a_spike():
    days = pd.date_range("2019-10-01", "2019-11-30")
    pm = np.full(len(days), 100.0)
    pm[days.get_loc(pd.Timestamp("2019-10-28"))] = 200.0      # day after Diwali doubles
    df = _clean_frame("A", days, {p: pm for p in eda.CORE})
    s = eda.diwali_effect(df, dates={2019: "2019-10-27"})[0].set_index("pollutant")
    assert s.loc["PM2.5", "median_ratio_day_after"] == pytest.approx(2.0)
    # one doubled day in 7; the summary is rounded to 3 decimals
    assert s.loc["PM2.5", "median_ratio"] == pytest.approx(800 / 700, abs=1e-3)


def test_interpolated_values_are_ignored_in_event_analysis():
    df = _clean_frame("A", ["2020-01-01"], {"PM2.5": 99.0})
    df["PM2.5_imputed"] = True
    assert eda.observed_only(df)["PM2.5"].isna().all()


def test_lockdown_adjustment_removes_a_pre_existing_difference():
    # 2020 is 20% lower than 2018-19 ALL year (e.g. a new station), and the
    # lockdown changes nothing extra. Raw change = -20%, adjusted = 0%.
    rows = []
    for year, level in [(2018, 100.0), (2019, 100.0), (2020, 80.0)]:
        days = pd.date_range(f"{year}-01-01", f"{year}-06-30")
        rows.append(_clean_frame("A", days, {p: level for p in eda.CORE}))
    clean = pd.concat(rows, ignore_index=True)
    aqi_daily = clean[["City", "Date"]].assign(aqi=100)
    summary, _ = eda.lockdown_effect(clean, aqi_daily)
    pm = summary.set_index("pollutant").loc["PM2.5"]
    assert pm["median_raw_change_pct"] == pytest.approx(-20.0)
    assert pm["median_adjusted_change_pct"] == pytest.approx(0.0)


def test_lockdown_needs_both_baseline_years():
    days = pd.date_range("2019-01-01", "2020-06-30")       # 2018 missing
    clean = _clean_frame("A", days, {p: 50.0 for p in eda.CORE})
    aqi_daily = clean[["City", "Date"]].assign(aqi=100)
    summary, per_city = eda.lockdown_effect(clean, aqi_daily)
    assert per_city.empty


def test_dominant_share_sums_to_100_and_filters_by_aqi():
    a = pd.DataFrame({
        "City": ["A"] * 4, "Date": pd.date_range("2020-01-01", periods=4),
        "valid": [True, True, True, False], "aqi": [50, 150, 250, 300],
        "dominant": ["CO", "PM2.5", "PM2.5", "PM10"],
    })
    s = eda.dominant_share(a, ["City"]).iloc[0]
    assert s[eda.AQI_POLLUTANTS].sum() == pytest.approx(100, abs=0.2)
    assert s["n_days"] == 3 and s["CO"] == pytest.approx(33.3)
    hi = eda.dominant_share(a, ["City"], min_aqi=101).iloc[0]
    assert hi["PM2.5"] == 100 and hi["n_days"] == 2


def test_rank_correlation_equals_spearman_definition():
    x = pd.Series([1, 2, 3, 4, 5, 6])
    y = pd.Series([1, 4, 9, 16, 25, 36])        # monotone, not linear
    assert x.rank().corr(y.rank()) == pytest.approx(1.0)
    assert x.corr(y) < 1.0                        # Pearson is below 1


def test_exported_json_is_valid_and_has_metadata():
    paths = list(eda.JSON_DIR.glob("*.json"))
    if not paths:
        pytest.skip("run `python analysis/src/eda.py` first")
    for p in paths:
        payload = json.loads(p.read_text(encoding="utf-8"))
        assert {"meta", "data"} <= payload.keys()
        assert payload["meta"]["title"] and payload["meta"]["units"]["CO"] == "mg/m³"
