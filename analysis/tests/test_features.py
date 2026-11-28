"""Tests for features.py and models.py: no look-ahead, correct lags, honest splits."""
import numpy as np
import pandas as pd
import pytest

import features as F
import models as M


def _daily(city="A", n=30, start="2020-01-01", aqi=None):
    dates = pd.date_range(start, periods=n)
    df = pd.DataFrame({"City": city, "Date": dates,
                       "aqi": np.arange(100, 100 + n) if aqi is None else aqi})
    for col in F.POLLUTANT_COLS:
        df[col] = np.arange(n, dtype=float)
    return df


def test_lags_count_from_the_target_day():
    f = F.make_features(_daily()).set_index("origin_date")
    row = f.loc[pd.Timestamp("2020-01-10")]          # day t = Jan 10 (AQI 109)
    assert row["target_aqi"] == 110                  # Jan 11
    assert row["aqi_lag1"] == 109                    # today
    assert row["aqi_lag2"] == 108
    assert row["aqi_lag7"] == 103                    # Jan 4 (AQI 103) = same weekday as Jan 11
    assert row["aqi_roll3"] == pytest.approx((107 + 108 + 109) / 3)
    assert row["dow"] == pd.Timestamp("2020-01-11").weekday()


def test_features_never_use_the_future():
    # Change everything AFTER day t; the features of day t must not change.
    base = _daily()
    altered = base.copy()
    future = altered["Date"] > pd.Timestamp("2020-01-10")
    altered.loc[future, ["aqi", *F.POLLUTANT_COLS]] = 999
    a = F.make_features(base).set_index("origin_date").loc["2020-01-10", F.NUMERIC_FEATURES]
    b = F.make_features(altered).set_index("origin_date").loc["2020-01-10", F.NUMERIC_FEATURES]
    pd.testing.assert_series_equal(a, b)


def test_missing_day_is_a_gap_not_a_shift():
    df = _daily(n=10).drop(index=4)                  # Jan 5 missing
    f = F.make_features(df).set_index("origin_date")
    assert len(f) == 10                               # Jan 5 re-inserted
    assert np.isnan(f.loc["2020-01-06", "aqi_lag2"])  # lag2 of Jan 7 target = Jan 5 = missing


def test_cities_never_mix():
    df = pd.concat([_daily("A", n=10), _daily("B", n=10, start="2020-01-11",
                                              aqi=np.full(10, 500))])
    f = F.make_features(df)
    first_b = f[f["city"] == "B"].iloc[0]
    assert np.isnan(first_b["aqi_lag2"])              # not A's last day


def test_modelling_rows_need_target_and_baseline_inputs():
    f = F.make_features(_daily(n=10))
    rows = F.modelling_rows(f)
    assert rows[[F.TARGET, "aqi_lag1", "aqi_lag7"]].notna().all().all()
    assert len(rows) == 10 - 6 - 1                    # first 6 lack lag7, last lacks target


def test_time_splits_are_ordered_with_a_gap():
    dates = pd.Series(np.repeat(pd.date_range("2020-01-01", periods=60), 3))   # 3 cities
    for tr, te in M.time_splits(dates, n_splits=3, gap_days=1):
        last_train, first_test = dates.iloc[tr].max(), dates.iloc[te].min()
        assert (first_test - last_train).days == 2     # one whole day skipped
        # all cities of a date stay on the same side
        assert not set(dates.iloc[tr]) & set(dates.iloc[te])


def test_change_from_today_predicts_today_plus_correction():
    X = pd.DataFrame({"aqi_lag1": [100.0, 200.0, 300.0]})
    y = X["aqi_lag1"] + 10                            # tomorrow is always 10 higher
    from sklearn.linear_model import LinearRegression
    m = M.ChangeFromToday(LinearRegression()).fit(X, y)
    np.testing.assert_allclose(m.predict(pd.DataFrame({"aqi_lag1": [50.0]})), [60.0])


def test_scores_and_aqi_rounding():
    assert list(M.to_aqi([-5, 100.5, 600])) == [0, 101, 500]
    s = M.scores([100, 200], [110, 180])
    assert s["MAE"] == 15 and s["RMSE"] == pytest.approx(np.sqrt((100 + 400) / 2))
    # 110 (Moderate) vs 100 (Satisfactory): wrong; 180 vs 200 (both Moderate): right
    assert s["category_accuracy"] == 50.0
