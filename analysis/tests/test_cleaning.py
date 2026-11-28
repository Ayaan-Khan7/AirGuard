"""Small hand-made inputs whose correct output we know for certain.
Run from the repo root:  python -m pytest analysis/tests -q
"""
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
import cleaning  # noqa: E402

nan = np.nan


def test_short_gap_is_filled_linearly():
    s = pd.Series([10.0, nan, nan, 40.0])
    assert cleaning._fill_short_gaps(s).tolist() == [10.0, 20.0, 30.0, 40.0]


def test_long_gap_is_left_completely_empty():
    # A 4-day gap is longer than MAX_INTERP_GAP=3, so NONE of it is filled
    # (plain pandas interpolate(limit=3) would wrongly fill the first 3 days).
    s = pd.Series([10.0, nan, nan, nan, nan, 60.0])
    out = cleaning._fill_short_gaps(s)
    assert out.iloc[1:5].isna().all()


def test_no_extrapolation_at_edges():
    s = pd.Series([nan, 10.0, 20.0, nan])
    out = cleaning._fill_short_gaps(s)
    assert np.isnan(out.iloc[0]) and np.isnan(out.iloc[3])


def test_never_fills_across_cities():
    # City A ends with a gap, City B starts with a value. If cities were mixed,
    # A's last day would be interpolated towards B's first value.
    df = pd.DataFrame({
        "City": ["A", "A", "A", "B", "B"],
        "Date": pd.to_datetime(["2020-01-01", "2020-01-02", "2020-01-03",
                                "2020-01-01", "2020-01-02"]),
    })
    for col in cleaning.POLLUTANTS:
        df[col] = [10.0, 20.0, nan, 500.0, 600.0]
    log = []
    cleaning.interpolate_short_gaps(df, log)
    assert np.isnan(df.loc[2, "PM2.5"])
    assert not df.loc[2, "PM2.5_imputed"]


def test_flatline_detected_but_zeros_left_to_zero_rule():
    df = pd.DataFrame({"City": ["A"] * 6,
                       "Date": pd.date_range("2020-01-01", periods=6)})
    for col in cleaning.POLLUTANTS:
        df[col] = [5.0, 5.0, 5.0, 5.0, 7.0, 8.0]
    df["Benzene"] = [0.0, 0.0, 0.0, 0.0, 1.0, 2.0]   # below-detection zeros
    cleaning.remove_flatlines(df, [])
    assert df["PM2.5"].iloc[:4].isna().all() and df["PM2.5"].iloc[4] == 7.0
    assert (df["Benzene"].iloc[:4] == 0).all()


def test_daily_grid_inserts_missing_days():
    df = pd.DataFrame({"City": ["A", "A"],
                       "Date": pd.to_datetime(["2020-01-01", "2020-01-04"]),
                       "PM2.5": [1.0, 4.0]})
    out = cleaning.to_daily_grid(df)
    assert len(out) == 4 and out["PM2.5"].isna().sum() == 2
