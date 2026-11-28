"""
Features for next-day AQI forecasting. Shared by training (models.py) and,
later, the backend, so both build features the SAME way.

The forecast is made at the END of day t (all of day t is known) for day t+1.
Lags are counted from the day being predicted:
    aqi_lag1 = AQI on day t      (today: "1 day before the target")
    aqi_lag2 = AQI on day t-1
    aqi_lag3 = AQI on day t-2
    aqi_lag7 = AQI on day t-6    (same weekday as the target, one week earlier)
Nothing from day t+1 or later is ever used. tests/test_features.py checks this.
"""
import pandas as pd

AQI_LAGS = [1, 2, 3, 7]
ROLL_WINDOWS = [3, 7, 14]
# Today's pollutant levels (24-h means; CO/O3 = highest 8-h mean), from aqi_daily.parquet
POLLUTANT_COLS = {"PM2.5": "pm25", "PM10": "pm10", "NO2": "no2", "SO2": "so2", "CO_8h": "co", "O3_8h": "o3"}

NUMERIC_FEATURES = (
    [f"aqi_lag{k}" for k in AQI_LAGS]
    + [f"aqi_roll{w}" for w in ROLL_WINDOWS]
    + [f"{short}_lag1" for short in POLLUTANT_COLS.values()]
)
CATEGORICAL_FEATURES = ["city", "dow", "month"]   # of the TARGET day
FEATURES = NUMERIC_FEATURES + CATEGORICAL_FEATURES
TARGET = "target_aqi"


def _city_features(g: pd.DataFrame) -> pd.DataFrame:
    """One city. Rows must be one per calendar day, so shift(k) = k days back."""
    g = g.set_index("Date").sort_index()
    full = pd.date_range(g.index.min(), g.index.max(), freq="D")
    g = g.reindex(full)                       # a missing day becomes a NaN row, never a skipped day

    aqi = g["aqi"].astype(float)
    out = pd.DataFrame(index=full)
    out["origin_date"] = full                 # day t: the day the forecast is made
    out["target_date"] = full + pd.Timedelta(days=1)
    out[TARGET] = aqi.shift(-1)               # AQI on day t+1 (the answer; never a feature)

    for k in AQI_LAGS:                        # lag k = k days before the target = shift(k-1) from day t
        out[f"aqi_lag{k}"] = aqi.shift(k - 1)
    for w in ROLL_WINDOWS:                    # mean of the w days ending today (day t)
        out[f"aqi_roll{w}"] = aqi.rolling(w, min_periods=w // 2 + 1).mean()
    for col, short in POLLUTANT_COLS.items():
        out[f"{short}_lag1"] = g[col].astype(float)

    out["dow"] = out["target_date"].dt.day_of_week     # 0 = Monday
    out["month"] = out["target_date"].dt.month
    return out


def make_features(aqi_daily: pd.DataFrame) -> pd.DataFrame:
    """aqi_daily: columns City, Date, aqi and the POLLUTANT_COLS (aqi_daily.parquet).
    Returns one row per city per origin day with FEATURES, TARGET and dates.
    Built per city, so no city's history leaks into another's lags."""
    parts = []
    for city, g in aqi_daily.groupby("City"):
        f = _city_features(g[["Date", "aqi", *POLLUTANT_COLS]])
        f.insert(0, "city", city)
        parts.append(f)
    out = pd.concat(parts, ignore_index=True)
    out["city"] = out["city"].astype("string")
    return out


def modelling_rows(feat: pd.DataFrame) -> pd.DataFrame:
    """Rows usable for training AND for every baseline: the target exists,
    today's AQI exists (persistence) and last week's exists (seasonal naive).
    Using the same rows for every method keeps the comparison fair.
    Other features may be NaN; the models handle that."""
    keep = feat[TARGET].notna() & feat["aqi_lag1"].notna() & feat["aqi_lag7"].notna()
    return feat[keep].reset_index(drop=True)
