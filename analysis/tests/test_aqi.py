"""Tests for the CPCB AQI implementation. Run: python -m pytest analysis/tests -q"""
import math

import numpy as np
import pandas as pd
import pytest

import aqi

# Every (pollutant, band) pair, used to test both edges of every band.
BANDS = [(p, i, band) for p, table in aqi.BREAKPOINTS.items() for i, band in enumerate(table)]


# ---------------------------------------------------------------- sub-index --
@pytest.mark.parametrize("pollutant,i,band", BANDS)
def test_lower_breakpoint_gives_lower_index(pollutant, i, band):
    c_lo, _, i_lo, _ = band
    assert aqi.sub_index(pollutant, c_lo) == pytest.approx(i_lo)


@pytest.mark.parametrize("pollutant,i,band", BANDS)
def test_upper_breakpoint_gives_upper_index(pollutant, i, band):
    _, c_hi, _, i_hi = band
    assert aqi.sub_index(pollutant, c_hi) == pytest.approx(i_hi)


@pytest.mark.parametrize("pollutant", aqi.POLLUTANTS)
def test_sub_index_never_decreases(pollutant):
    # Holes between published bands (e.g. 30 -> 31) must not make the index drop.
    top = aqi.BREAKPOINTS[pollutant][-1][1]
    xs = np.linspace(0, top * 1.2, 5000)
    ys = [aqi.sub_index(pollutant, float(x)) for x in xs]
    assert all(b >= a - 1e-9 for a, b in zip(ys, ys[1:]))


def test_value_in_hole_between_bands_interpolates_across_the_hole():
    # 30.5 is between PM2.5 bands 0-30 and 31-60: B_LO=30 (50), B_HI=31 (51).
    assert aqi.sub_index("PM2.5", 30.5) == pytest.approx(50.5)
    # 30.99 must not be higher than 31.0 (CPCB's Excel would give 51.65 vs 51).
    assert aqi.sub_index("PM2.5", 30.99) <= aqi.sub_index("PM2.5", 31.0)


def test_known_values_inside_bands():
    assert aqi.sub_index("PM2.5", 85) == pytest.approx(101 + 99 / 29 * 24)   # 182.93
    assert aqi.sub_index("CO", 1.4) == pytest.approx(51 + 49 / 0.9 * 0.3)    # 67.33
    assert aqi.sub_index("O3", 60) == pytest.approx(60)


def test_above_top_of_scale_is_capped_at_500():
    assert aqi.sub_index("PM2.5", 380) == 500
    assert aqi.sub_index("PM2.5", 380.01) == 500
    assert aqi.sub_index("PM2.5", 950) == 500


def test_zero_gives_zero():
    assert aqi.sub_index("PM10", 0) == 0


@pytest.mark.parametrize("missing", [None, float("nan"), np.nan])
def test_missing_concentration_returns_none(missing):
    assert aqi.sub_index("PM10", missing) is None


def test_negative_concentration_raises():
    with pytest.raises(ValueError, match="negative"):
        aqi.sub_index("PM2.5", -1)


def test_unknown_pollutant_raises():
    with pytest.raises(ValueError, match="Unknown pollutant"):
        aqi.sub_index("PM1", 10)
    with pytest.raises(ValueError):
        aqi.sub_indices({"NOx": 10})   # NOx is not an AQI pollutant (NO2 is)


# ----------------------------------------------------------------- category --
@pytest.mark.parametrize("value,expected", [
    (0, "Good"), (50, "Good"), (51, "Satisfactory"), (100, "Satisfactory"),
    (101, "Moderate"), (200, "Moderate"), (201, "Poor"), (300, "Poor"),
    (301, "Very Poor"), (400, "Very Poor"), (401, "Severe"), (500, "Severe"),
])
def test_category_edges(value, expected):
    assert aqi.category(value) == expected


def test_category_negative_raises():
    with pytest.raises(ValueError):
        aqi.category(-1)


def test_round_half_up_differs_from_python_round():
    assert round(100.5) == 100            # Python: banker's rounding
    assert aqi.round_half_up(100.5) == 101
    assert aqi.round_half_up(100.49) == 100


def test_half_point_rounds_into_next_category():
    # PM10 100.5 sits in the 100 -> 101 hole, sub-index exactly 100.5.
    # It must give AQI 101 = Moderate (Python's round() would give 100 = Satisfactory).
    assert aqi.sub_index("PM10", 100.5) == 100.5
    r = aqi.compute_aqi({"PM10": 100.5, "NO2": 10, "SO2": 10})
    assert r.aqi == 101 and r.category == "Moderate"


# ------------------------------------------------------------ full AQI ------
def test_matches_cpcb_calculator_example():
    # Inputs and outputs from CPCB's AQI-Calculator spreadsheet (cached values).
    r = aqi.compute_aqi({"PM2.5": 85, "PM10": 160, "NO2": 45, "CO": 1.4, "O3": 60})
    assert (r.aqi, r.category, r.dominant) == (183, "Moderate", "PM2.5")
    assert {p: aqi.round_half_up(v) for p, v in r.sub_indices.items()} == \
        {"PM2.5": 183, "PM10": 140, "NO2": 56, "CO": 67, "O3": 60}


def test_invalid_with_only_two_pollutants():
    r = aqi.compute_aqi({"PM2.5": 100, "NO2": 50})
    assert not r.valid and r.aqi is None and r.category is None
    assert "got 2" in r.reason


def test_invalid_without_particulate_matter():
    r = aqi.compute_aqi({"NO2": 50, "SO2": 50, "CO": 1.0, "O3": 50})
    assert not r.valid and r.reason == "needs PM2.5 or PM10"


def test_missing_values_do_not_count_towards_three():
    r = aqi.compute_aqi({"PM10": 80, "NO2": 30, "SO2": None, "CO": float("nan")})
    assert not r.valid


def test_valid_with_three_including_pm10_only():
    r = aqi.compute_aqi({"PM10": 80, "NO2": 30, "SO2": 10})
    assert r.valid and r.dominant == "PM10"


def test_dominant_tie_uses_fixed_pollutant_order():
    # PM2.5 30 and PM10 50 both give exactly 50.
    r = aqi.compute_aqi({"PM10": 50, "PM2.5": 30, "NO2": 10})
    assert r.aqi == 50 and r.dominant == "PM2.5"


def test_aqi_table_matches_scalar_function():
    df = pd.DataFrame({"PM2.5": [85, np.nan], "PM10": [160, 80], "NO2": [45, 30], "SO2": [np.nan, np.nan]})
    t = aqi.aqi_table(df)
    assert t.loc[0, "aqi"] == 183 and t.loc[0, "dominant"] == "PM2.5"
    assert pd.isna(t.loc[1, "aqi"]) and t.loc[1, "n_pollutants"] == 2


@pytest.mark.parametrize("pollutant", aqi.POLLUTANTS)
def test_vectorised_sub_index_equals_scalar(pollutant):
    rng = np.random.default_rng(0)
    top = aqi.BREAKPOINTS[pollutant][-1][1]
    x = np.concatenate([rng.uniform(0, top * 1.3, 2000), [0, top, np.nan]])
    expected = [aqi.sub_index(pollutant, float(v)) for v in x]
    expected = np.array([np.nan if e is None else e for e in expected])
    np.testing.assert_allclose(aqi.sub_index_array(pollutant, x), expected, equal_nan=True)


def test_vectorised_rejects_negative():
    with pytest.raises(ValueError):
        aqi.sub_index_array("PM10", [10, -1])


def test_aqi_table_equals_compute_aqi_on_random_rows():
    rng = np.random.default_rng(1)
    n = 3000
    df = pd.DataFrame({p: rng.uniform(0, aqi.BREAKPOINTS[p][-1][1], n) for p in aqi.POLLUTANTS})
    df = df.mask(rng.random(df.shape) < 0.5)          # ~half the values missing
    t = aqi.aqi_table(df)
    for i in range(n):
        r = aqi.compute_aqi({p: (None if pd.isna(v) else v) for p, v in df.iloc[i].items()})
        assert (None if pd.isna(t.aqi.iloc[i]) else int(t.aqi.iloc[i])) == r.aqi
        assert (None if pd.isna(t.category.iloc[i]) else t.category.iloc[i]) == r.category
        assert (None if pd.isna(t.dominant.iloc[i]) else t.dominant.iloc[i]) == r.dominant


# --------------------------------------------------------------- averaging --
def _hours(day="2020-01-01", n=24):
    return pd.date_range(day, periods=n, freq="h")


def test_24h_average_needs_16_hours():
    idx = _hours(n=48)
    pm = pd.Series(100.0, index=idx)
    pm.iloc[:24 - 15] = np.nan        # day 1: 15 hours of data -> invalid
    pm.iloc[24:24 + 8] = np.nan       # day 2: 16 hours of data -> valid
    out = aqi.daily_inputs_from_hourly(pd.DataFrame({"PM10": pm}))
    assert math.isnan(out["PM10"].iloc[0])
    assert out["PM10"].iloc[1] == 100.0


def test_8h_pollutant_uses_highest_running_8h_mean():
    # O3 is 40 all day except 8 consecutive hours at 120. Daily mean would be
    # 66.7, but the highest 8-hour mean is 120, which is what CPCB uses.
    o3 = pd.Series(40.0, index=_hours())
    o3.iloc[10:18] = 120.0
    out = aqi.daily_inputs_from_hourly(pd.DataFrame({"O3": o3}))
    assert out["O3"].iloc[0] == pytest.approx(120.0)
    assert o3.mean() == pytest.approx(66.67, abs=0.01)


def test_8h_window_needs_6_hours():
    co = pd.Series(np.nan, index=_hours())
    co.iloc[0:5] = 3.0                 # only 5 hours anywhere -> no valid 8h mean
    out = aqi.daily_inputs_from_hourly(pd.DataFrame({"CO": co}))
    assert math.isnan(out["CO"].iloc[0])


def test_hourly_requires_datetime_index():
    with pytest.raises(TypeError):
        aqi.daily_inputs_from_hourly(pd.DataFrame({"PM10": [1.0, 2.0]}))
