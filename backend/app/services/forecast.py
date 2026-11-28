"""
Next-day forecast from the saved Part 5 model.

Honest by design: the model's metadata says it does NOT beat persistence
("tomorrow = today"), so persistence is returned as the main forecast and the
model's number is shown alongside, with its SHAP drivers.

Important: the historical dataset ends 2020-07-01. Without stored live history,
the latest possible forecast is for 2020-07-02. Every response states its dates.
"""
import json
import logging
from datetime import date
from pathlib import Path

import joblib
import pandas as pd

import aqi
import features as F
import models as M      # needed so joblib can find the ChangeFromToday class

log = logging.getLogger(__name__)
MODEL_STEM = "aqi_next_day_v1"
TOP_DRIVERS = 5


class NotEnoughHistory(Exception):
    """The city has no row with both today's and last week's AQI for that date."""


class ForecastService:
    """Loads the saved model once and builds forecasts from the historical features."""

    def __init__(self, model_dir: Path, aqi_daily: pd.DataFrame):
        self.meta = json.loads((model_dir / f"{MODEL_STEM}.json").read_text(encoding="utf-8"))
        self.model = joblib.load(model_dir / f"{MODEL_STEM}.joblib")
        self.features = F.make_features(aqi_daily)      # same function as training
        self._explainer = None
        log.info("model loaded", extra={"version": self.meta["version"], "algorithm": self.meta["algorithm"],
                                        "beats_persistence": self.meta["beats_persistence"]})

    @property
    def date_range(self) -> tuple[date, date]:
        """First and last date a forecast can be made from."""
        usable = self.features.dropna(subset=["aqi_lag1", "aqi_lag7"])
        return usable["origin_date"].min().date(), usable["origin_date"].max().date()

    def _row(self, city: str, origin: date | None) -> pd.DataFrame:
        f = self.features[self.features["city"] == city]
        f = f.dropna(subset=["aqi_lag1", "aqi_lag7"])          # needs today and last week
        if origin is not None:
            f = f[f["origin_date"] == pd.Timestamp(origin)]
        if f.empty:
            raise NotEnoughHistory(
                f"No forecast possible for {city}" + (f" from {origin}" if origin else "") +
                ": today's and last week's AQI are both required.")
        return f.tail(1)

    def _drivers(self, X: pd.DataFrame) -> list[dict]:
        """Top SHAP drivers of the model's correction to today's AQI.
        One-hot columns (city_*, dow_*, month_*) are summed back into one feature."""
        import shap   # heavy import, done on first use only
        pipe = self.model.regressor_
        if self._explainer is None:
            self._explainer = shap.TreeExplainer(pipe.named_steps["model"])
        names = list(pipe.named_steps["prep"].get_feature_names_out())
        values = self._explainer(pd.DataFrame(pipe.named_steps["prep"].transform(X), columns=names)).values[0]

        def original(col: str) -> str:
            return next((c for c in F.CATEGORICAL_FEATURES if col.startswith(c + "_")), col)
        contrib = pd.Series(values, index=[original(n) for n in names]).groupby(level=0).sum()
        top = contrib.reindex(contrib.abs().sort_values(ascending=False).index[:TOP_DRIVERS])
        row = X.iloc[0]
        return [{"feature": name,
                 "value": None if pd.isna(row[name]) else (row[name].item() if hasattr(row[name], "item") else row[name]),
                 "shap": round(float(s), 2),
                 "effect": "raises forecast" if s > 0 else "lowers forecast"}
                for name, s in top.items()]

    def forecast(self, city: str, origin: date | None = None) -> dict:
        """Persistence (main), model value, actual value if known, and SHAP drivers."""
        row = self._row(city, origin)
        X = row[F.FEATURES]
        persistence = int(M.to_aqi(row["aqi_lag1"])[0])
        model_value = int(M.to_aqi(self.model.predict(X))[0])
        use_model = bool(self.meta["beats_persistence"])
        main = model_value if use_model else persistence
        actual = row[F.TARGET].iloc[0]
        return {
            "city": city,
            "origin_date": row["origin_date"].iloc[0].date(),
            "target_date": row["target_date"].iloc[0].date(),
            "forecast": {"aqi": main, "category": aqi.category(main),
                         "method": self.meta["algorithm"] if use_model else "persistence (tomorrow = today)"},
            "model": {"name": self.meta["name"], "version": self.meta["version"],
                      "algorithm": self.meta["algorithm"], "aqi": model_value,
                      "category": aqi.category(model_value),
                      "beats_persistence": self.meta["beats_persistence"],
                      "top_drivers": self._drivers(X)},
            "actual": None if pd.isna(actual) else {"aqi": int(actual), "category": aqi.category(actual)},
            "note": ("Historical dataset (2015-01-01 to 2020-07-01): this is a next-day forecast for the "
                     "origin date shown, not for today. " + self.meta["recommendation"]),
        }
