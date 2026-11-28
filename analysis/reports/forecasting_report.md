# Next-day AQI forecasting

Code: `analysis/src/features.py`, `analysis/src/models.py` · Tests: `analysis/tests/test_features.py` ·
Evidence: `analysis/notebooks/05_forecasting.ipynb` · Model: `models/aqi_next_day_v1.joblib` + `.json`.

## Bottom line

**No model beats persistence ("tomorrow's AQI = today's AQI") on MAE or category
accuracy.** The best model (random forest predicting the change from today) is 0.9%
worse on MAE and wins 1 of 5 folds. The models are better only on RMSE (44.38 vs 48.03, 7.6% lower),
because they make fewer very large misses when the AQI jumps. **Recommendation for the
app: show persistence as the main forecast.** The saved model is marked
`"beats_persistence": false` in its metadata.

## Setup

* **Rows:** 21,682 city-days (26 cities, forecast origins 2015-01-07 → 2020-06-29) that
  have tomorrow's AQI, today's AQI and last week's AQI. Every method uses exactly these rows.
* **Target:** CPCB AQI of day t+1, computed from cleaned hourly data (Part 3).
* **Features** (all known at the end of day t):
  * AQI lags 1, 2, 3, 7 (counted from the target day);
  * 3/7/14-day rolling means;
  * today's PM2.5, PM10, NO2, SO2, CO (8-h), O3 (8-h);
  * city, plus the target day's weekday and month.
* **Validation:** `TimeSeriesSplit`, 5 folds, on **calendar dates** (every city's
  earlier days train, later days test), with a 1-day gap. Hyperparameters fixed, not tuned.
* **Selection criterion fixed in advance:** lowest mean MAE, and it must beat
  persistence on mean MAE *and* in most folds.

## Results (mean of 5 folds)

| Method | MAE | RMSE | Category accuracy | Folds beating persistence | MAE vs persistence |
|---|---|---|---|---|---|
| **Persistence** (baseline) | **29.33** | 48.03 | **67.8%** | — | — |
| Seasonal naive, last week (baseline) | 48.21 | 72.45 | 51.9% | 0/5 | +64.4% |
| Linear regression | 30.60 | 44.93 | 64.7% | 1/5 | +4.3% |
| Random forest | 29.73 | 44.51 | 65.3% | 2/5 | +1.4% |
| XGBoost | 31.71 | 46.53 | 63.2% | 0/5 | +8.1% |
| Linear regression, change from today | 30.60 | 44.93 | 64.7% | 1/5 | +4.3% |
| **Random forest, change from today** (saved) | 29.60 | **44.38** | 65.1% | 1/5 | +0.9% |
| XGBoost, change from today | 31.43 | 46.12 | 63.5% | 1/5 | +7.2% |

The three "change from today" rows were **added after the first results were seen**,
as one principled change applied to all three models with no tuning. They barely moved
the results. Linear regression is identical in both forms, as it must be: today's AQI is
already an input, so subtracting it changes nothing for a linear model.

## Why random splits leak, measured

Same models, same rows; only the split changes (`KFold(shuffle=True)` vs time-based):

| Model | Time-based MAE | Random-split MAE | Random split looks better by |
|---|---|---|---|
| XGBoost | 31.71 | 27.13 | 14.4% |
| Random forest, change | 29.60 | 27.15 | 8.3% |

With a random split, **XGBoost would appear to beat persistence (27.1 vs 29.3) when it
doesn't.** The reason: each row's target (AQI of day t+1) is the next row's
`aqi_lag1`, and neighbouring days share the same weather spell. A random split trains on
days on both sides of each test day, so the model effectively sees the answer's
neighbours. Real forecasting never has that information.

## Where models help (fold 5, grouped by the actual day-to-day change)

| Change | Days | Persistence MAE | Model MAE |
|---|---|---|---|
| 0–10 | 3,019 | 4.1 | 8.5 |
| 10–25 | 1,970 | 15.5 | 16.2 |
| 25–50 | 996 | 34.4 | 30.8 |
| 50–100 | 536 | 68.4 | 59.5 |
| > 100 | 219 | 139.6 | 114.4 |

On calm days (most days) persistence is nearly perfect and the model adds noise. On big
jumps the model is better. Caveat: the groups use the *actual* change, which isn't known
in advance, so this can't be used to switch models day by day.

## SHAP (saved model)

The model predicts `tomorrow = today's AQI + correction`, and SHAP explains the correction
(checked: base value + Σ SHAP equals the model output exactly). The largest drivers are
`aqi_lag1`, `aqi_roll14` and `pm25_lag1`. A high AQI today pushes the forecast down, and
a high 14-day average pushes it up: **tomorrow is pulled back towards the recent
average.** City, weekday and month contribute little.

## Limitations and production notes

1. **Persistence is the honest forecast here.** Showing a model's number as better would
   mislead users.
2. **No weather inputs.** Wind, rain and temperature inversions drive day-to-day AQI
   changes, and this dataset has none. Weather forecasts are the most likely way to beat
   persistence in a future version.
3. **Data ends 2020-07-01.** Fold 5 includes the COVID-19 lockdown, and the model has
   never seen post-2020 conditions.
4. **Serving needs 7–14 days of history per city** (lags and rolling means), computed
   with the CPCB method from raw concentrations, not from a provider's own index.
5. **joblib files are tied to library versions** (scikit-learn 1.9.1, xgboost 3.2.0,
   pinned in `requirements.txt`), and loading needs `import models` for the
   `ChangeFromToday` class. Also, never load joblib/pickle files from untrusted sources:
   loading can execute code.
6. **Cities outside the 26 trained cities** get no city-specific adjustment and were
   never validated.
