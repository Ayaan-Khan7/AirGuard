"""
Next-day AQI forecasting: baselines, models, time-based cross-validation,
and saving the chosen model.

Run from the repo root:   python analysis/src/models.py
Writes models/aqi_next_day_v1.joblib and models/aqi_next_day_v1.json.
"""
import json
import platform
from collections.abc import Iterator
from datetime import date
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import sklearn
from numpy.typing import ArrayLike
import xgboost
from sklearn.base import BaseEstimator, RegressorMixin, clone
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import RandomForestRegressor
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LinearRegression
from sklearn.model_selection import TimeSeriesSplit
from sklearn.pipeline import Pipeline, make_pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler
from xgboost import XGBRegressor

import aqi
import cleaning
import features as F

MODEL_DIR = cleaning.ROOT / "models"
MODEL_NAME = "aqi_next_day"
MODEL_VERSION = "1.0.0"
N_SPLITS = 5
GAP_DAYS = 1
SEED = 42


# --------------------------------------------------------------------------- #
# Baselines: no learning at all. A model is only useful if it beats these.
# --------------------------------------------------------------------------- #
BASELINES = {
    "persistence": "aqi_lag1",       # tomorrow = today
    "seasonal_naive": "aqi_lag7",    # tomorrow = same weekday last week
}


# --------------------------------------------------------------------------- #
# Models. Hyperparameters are fixed, sensible defaults, NOT tuned on the test
# folds (tuning on them would make the scores optimistic).
# --------------------------------------------------------------------------- #
def _one_hot() -> OneHotEncoder:
    # handle_unknown="ignore": a city never seen in training gets all zeros
    # instead of crashing (it then gets no city-specific adjustment).
    return OneHotEncoder(handle_unknown="ignore", sparse_output=False)


class ChangeFromToday(RegressorMixin, BaseEstimator):
    """Wraps a regressor so it predicts the CHANGE from today's AQI:
        trained on   y - aqi_lag1
        predicts     aqi_lag1 + model(X)
    The model starts from persistence and only has to learn corrections. That
    helps when persistence is already strong (tomorrow's AQI correlates 0.89
    with today's), and trees can't extrapolate to levels they never saw.
    Added AFTER the first round of results; see the forecasting report."""

    def __init__(self, regressor: BaseEstimator | None = None):
        self.regressor = regressor

    def fit(self, X: pd.DataFrame, y: ArrayLike) -> "ChangeFromToday":
        """Fit the wrapped regressor on (y - today's AQI)."""
        self.regressor_ = clone(self.regressor).fit(X, np.asarray(y) - X["aqi_lag1"].to_numpy())
        return self

    def predict(self, X: pd.DataFrame) -> np.ndarray:
        """Today's AQI plus the predicted change."""
        return X["aqi_lag1"].to_numpy() + self.regressor_.predict(X)


def make_models() -> dict[str, BaseEstimator]:
    """The 6 candidate models (3 algorithms x {level, change from today}), untrained."""
    linear_prep = ColumnTransformer([
        # Linear regression cannot take NaN: fill with the median and add a
        # 0/1 "was missing" column so the model can still tell.
        ("num", make_pipeline(SimpleImputer(strategy="median", add_indicator=True), StandardScaler()),
         F.NUMERIC_FEATURES),
        ("cat", _one_hot(), F.CATEGORICAL_FEATURES),
    ])
    tree_prep = ColumnTransformer([
        ("num", "passthrough", F.NUMERIC_FEATURES),       # trees handle NaN themselves
        ("cat", _one_hot(), F.CATEGORICAL_FEATURES),
    ], verbose_feature_names_out=False)
    level_models = {
        "linear_regression": Pipeline([("prep", linear_prep), ("model", LinearRegression())]),
        "random_forest": Pipeline([("prep", tree_prep), ("model", RandomForestRegressor(
            n_estimators=200, min_samples_leaf=10, max_features=0.5, n_jobs=-1, random_state=SEED))]),
        "xgboost": Pipeline([("prep", tree_prep), ("model", XGBRegressor(
            n_estimators=600, learning_rate=0.03, max_depth=6, subsample=0.8,
            colsample_bytree=0.8, min_child_weight=5, n_jobs=-1, random_state=SEED))]),
    }
    # Same three models, same settings, predicting the change from today instead.
    change_models = {f"{name}_change": ChangeFromToday(clone(m)) for name, m in level_models.items()}
    return level_models | change_models


# --------------------------------------------------------------------------- #
# Time-based splits
# --------------------------------------------------------------------------- #
def time_splits(origin_dates: pd.Series, n_splits: int = N_SPLITS,
                gap_days: int = GAP_DAYS) -> Iterator[tuple[np.ndarray, np.ndarray]]:
    """Split on CALENDAR DATES, not rows. All cities share the calendar, so a
    split puts every city's earlier days in training and later days in testing.
    (Splitting rows would put Delhi's June in training and Patna's May in testing.)
    gap_days=1 drops one day between train and test, so no training label (the AQI of
    day t+1) is a date inside the test period. Strictly this isn't required for
    next-day forecasting, but it's a cheap safety margin."""
    dates = np.sort(origin_dates.unique())
    for train_d, test_d in TimeSeriesSplit(n_splits=n_splits, gap=gap_days).split(dates):
        yield (np.flatnonzero(origin_dates.isin(dates[train_d])),
               np.flatnonzero(origin_dates.isin(dates[test_d])))


# --------------------------------------------------------------------------- #
# Metrics
# --------------------------------------------------------------------------- #
def to_aqi(pred: ArrayLike) -> np.ndarray:
    """Predictions must look like AQI values: 0-500, whole numbers."""
    return np.floor(np.clip(np.asarray(pred, dtype=float), 0, aqi.AQI_MAX) + 0.5)


def scores(y_true: ArrayLike, y_pred: ArrayLike) -> dict[str, float]:
    """MAE, RMSE and category accuracy, after turning predictions into valid AQI values."""
    y_true = np.asarray(y_true, dtype=float)
    y_pred = to_aqi(y_pred)
    err = y_pred - y_true
    # pandas 3 compares text columns into a pyarrow boolean array; convert it
    # to a plain numpy bool array so np.mean works.
    same_cat = (aqi.category_series(pd.Series(y_pred))
                .eq(aqi.category_series(pd.Series(y_true)))
                .to_numpy(dtype=bool, na_value=False))
    return {"MAE": float(np.mean(np.abs(err))),
            "RMSE": float(np.sqrt(np.mean(err ** 2))),
            "category_accuracy": float(100 * np.mean(same_cat))}


def cross_validate(rows: pd.DataFrame) -> pd.DataFrame:
    """Every baseline and model on the same folds and the same rows.
    Returns one line per (fold, method)."""
    X, y = rows[F.FEATURES], rows[F.TARGET]
    results = []
    for fold, (tr, te) in enumerate(time_splits(rows["origin_date"]), start=1):
        info = {"fold": fold,
                "train_end": rows["origin_date"].iloc[tr].max().date().isoformat(),
                "test_start": rows["origin_date"].iloc[te].min().date().isoformat(),
                "test_end": rows["origin_date"].iloc[te].max().date().isoformat(),
                "n_train": len(tr), "n_test": len(te)}
        for name, col in BASELINES.items():
            results.append(info | {"method": name} | scores(y.iloc[te], rows[col].iloc[te]))
        for name, model in make_models().items():
            model.fit(X.iloc[tr], y.iloc[tr])
            results.append(info | {"method": name} | scores(y.iloc[te], model.predict(X.iloc[te])))
    return pd.DataFrame(results)


def summarise(cv: pd.DataFrame) -> pd.DataFrame:
    """Mean over folds, plus how many folds each method beat persistence (MAE)."""
    summary = cv.groupby("method")[["MAE", "RMSE", "category_accuracy"]].mean()
    persistence = cv[cv["method"] == "persistence"].set_index("fold")["MAE"]
    wins = cv.assign(beats=lambda d: d["MAE"] < d["fold"].map(persistence)).groupby("method")["beats"].sum()
    summary["folds_beating_persistence"] = wins.astype(int).astype(str) + f"/{cv['fold'].nunique()}"
    summary["MAE_vs_persistence_pct"] = 100 * (summary["MAE"] / summary.loc["persistence", "MAE"] - 1)
    order = list(BASELINES) + list(make_models())
    return summary.loc[order].round(2)


# --------------------------------------------------------------------------- #
# Final model
# --------------------------------------------------------------------------- #
def choose_best(summary: pd.DataFrame) -> tuple[str, bool]:
    """The learned model with the lowest mean MAE (the criterion fixed before
    any results), and whether it really beats persistence: lower mean MAE AND
    better in most folds."""
    models = summary.loc[list(make_models())]
    best = models["MAE"].idxmin()
    wins = int(summary.loc[best, "folds_beating_persistence"].split("/")[0])
    beats = bool(summary.loc[best, "MAE"] < summary.loc["persistence", "MAE"] and wins > N_SPLITS / 2)
    return best, beats


def save(model: BaseEstimator, name: str, beats: bool, rows: pd.DataFrame, cv: pd.DataFrame,
         summary: pd.DataFrame) -> tuple[Path, Path]:
    """Write the model (.joblib) and its metadata (.json: metrics, versions, caveats)."""
    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    stem = f"{MODEL_NAME}_v{MODEL_VERSION.split('.')[0]}"
    joblib.dump(model, MODEL_DIR / f"{stem}.joblib", compress=3)
    meta = {
        "name": MODEL_NAME, "version": MODEL_VERSION, "algorithm": name,
        "created": date.today().isoformat(),
        "beats_persistence": beats,
        "recommendation": (
            "Use this model as the main forecast." if beats else
            "This model does NOT beat persistence (tomorrow = today) on MAE or category "
            "accuracy in cross-validation; it only has lower RMSE (fewer very large misses). "
            "Serve persistence as the main forecast; this model is optional/secondary."),
        "task": "Predict tomorrow's CPCB AQI for a city from data up to the end of today.",
        "target": f"{F.TARGET}: CPCB AQI of day t+1 (computed from cleaned hourly data)",
        "features": {"numeric": F.NUMERIC_FEATURES, "categorical": F.CATEGORICAL_FEATURES,
                     "built_by": "analysis/src/features.py::make_features"},
        "output": "Raw model output; clip to 0-500 and round (models.to_aqi) before showing.",
        "training_data": {
            "origin_dates": [rows["origin_date"].min().date().isoformat(), rows["origin_date"].max().date().isoformat()],
            "target_dates": [rows["target_date"].min().date().isoformat(), rows["target_date"].max().date().isoformat()],
            "n_rows": len(rows), "cities": sorted(rows["city"].unique().tolist()),
        },
        "validation": {"method": f"TimeSeriesSplit on dates, {N_SPLITS} folds, gap {GAP_DAYS} day",
                       "summary": json.loads(summary.reset_index().to_json(orient="records")),
                       "per_fold": json.loads(cv.to_json(orient="records"))},
        "requirements": {"python": platform.python_version(), "scikit-learn": sklearn.__version__,
                         "xgboost": xgboost.__version__, "pandas": pd.__version__, "numpy": np.__version__,
                         "joblib": joblib.__version__},
        "notes": [
            "joblib files only load reliably with the SAME library versions; pin them in the backend.",
            "Needs at least 7 days of AQI history per city (aqi_lag7); 14 days for aqi_roll14.",
            "Cities not in 'cities' still work (unknown city -> no city adjustment) but were never validated.",
            "Training data ends 2020-07-01 and includes the COVID-19 lockdown.",
            "Loading needs `import models` (the ChangeFromToday class lives in analysis/src/models.py).",
        ],
    }
    (MODEL_DIR / f"{stem}.json").write_text(json.dumps(meta, indent=1), encoding="utf-8")
    return MODEL_DIR / f"{stem}.joblib", MODEL_DIR / f"{stem}.json"


def main() -> None:
    """Cross-validate baselines and models, pick the best, refit on all rows, save."""
    rows = F.modelling_rows(F.make_features(pd.read_parquet(cleaning.PROCESSED_DIR / "aqi_daily.parquet")))
    cv = cross_validate(rows)
    summary = summarise(cv)
    print(summary.to_string())
    best, beats = choose_best(summary)
    print(f"\nBest learned model: {best}. Beats persistence: {beats}.")
    if not beats:
        print("-> Saved for reference, but persistence should be the main forecast.")
    model = make_models()[best].fit(rows[F.FEATURES], rows[F.TARGET])   # refit on ALL rows
    for p in save(model, best, beats, rows, cv, summary):
        print("Wrote", p.relative_to(cleaning.ROOT))


if __name__ == "__main__":
    # Run main() from the IMPORTED module, not from __main__. Pickle stores a
    # class by module path. Run directly, ChangeFromToday would be saved as
    # "__main__.ChangeFromToday" and no other program (e.g. the backend)
    # could load the model. Imported, it is "models.ChangeFromToday".
    import models
    models.main()
