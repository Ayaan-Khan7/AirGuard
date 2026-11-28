# AQI Insight: When the Index Hides the Risk

India's Air Quality Index reports only the **single worst pollutant**. On days when
several pollutants are high together, the headline category can understate the real
exposure. This project measures how often that happens in 5½ years of CPCB data
(26 cities), and ships a web app with live city AQI, a next-day forecast and an AQI calculator.

**Live demo:** _not deployed yet_ (see [DEPLOY.md](DEPLOY.md)) · **API docs:** `<backend-url>/docs`
(locally: http://127.0.0.1:8000/docs)

## Key findings

Every number comes from the notebooks in `analysis/notebooks/`. Details are in the [one-page findings report](analysis/reports/findings_summary.md).

1. **On 22.4% of days, two or more pollutant groups exceed India's national standards at once**,
   yet the AQI names only one (19,441 days with all 5 core pollutant groups measured).
2. **1 in 2 "Moderate" days hides a second pollutant near its limit:** 3,325 of 6,639 Moderate days
   (50.1%) have another group at ≥ 80% of its standard. Across Satisfactory and Moderate days it's
   28.1%. The partner is usually **CO (59.5%) or ozone (57.3%)**, rarely NO2 or SO2.
3. **Hidden risk reorders cities.** Ranked by AQI, **Bengaluru is the cleanest** of 13 cities with
   complete 2019 data. Ranked by share of hidden-risk days, it's **3rd** (Jaipur moves from 8th to 1st), driven by PM + ozone.
4. **No model beat "tomorrow = today"** for next-day AQI. The persistence MAE was 29.33; the best model
   (random forest) was 0.9% worse on MAE, though 7.6% better on RMSE. A random train/test split would
   have made XGBoost look 14.4% better than it is, so the app serves persistence as its main forecast.
5. **Naive before/after comparisons overstate the COVID-19 lockdown effect.** PM2.5 fell 45% versus
   2018–19, but 2020 was already cleaner before the lockdown. Adjusting for that halves the drop to 24%.
   Ozone *rose* 15%.

## Screenshots

| Hidden risk by city and season | City Explorer |
|---|---|
| ![Hidden-risk heatmap](docs/screenshots/hidden-risk.png) | ![City Explorer, Delhi](docs/screenshots/explorer.png) |
| **Natural experiments (lockdown, Diwali)** | **Next-day forecast with SHAP drivers** |
| ![Events page](docs/screenshots/events.png) | ![Forecast page](docs/screenshots/forecast.png) |

## Architecture

```mermaid
flowchart LR
    subgraph Offline["Analysis (Python, run once)"]
        K[("Kaggle CSVs<br/>city_day, city_hour")] --> C["cleaning.py<br/>impossible values, flags"]
        C --> D["daily_aqi.py<br/>CPCB AQI from hourly data"]
        D --> E["eda.py · hidden_risk.py"]
        D --> M["features.py · models.py<br/>time-series CV, SHAP"]
        E --> P[("data/processed<br/>parquet + JSON")]
        M --> J[("models/<br/>joblib + metadata")]
    end
    subgraph Render["Render (Docker)"]
        API["FastAPI<br/>/api/v1/*"]
    end
    P --> API
    J --> API
    W["WAQI / OpenAQ<br/>live readings"] -->|cached 30 min| API
    subgraph Vercel
        UI["React + TypeScript<br/>React Query, Recharts"]
    end
    U(("User")) --> UI -->|"fetch (CORS: Vercel domain only)"| API
    GH["GitHub push"] --> CI["GitHub Actions<br/>pytest · lint · build · Docker"]
    CI -->|checks pass| Render
    GH --> Vercel
```

The backend **never recomputes analysis results**. It loads the analysis outputs once at startup and
reuses the same `aqi.py` for the calculator and live readings, so the app and the report can't disagree.

## How it works

* **CPCB AQI, implemented from the source.** Breakpoints come from CPCB's report (Table 3.11), with
  24-hour means, the highest 8-hour mean for CO/O3, the ≥ 3-pollutant validity rule, and a cap at 500.
  It reproduces CPCB's own calculator example exactly (AQI 183, Moderate). On 24,019 days where both
  are valid, the dataset's AQI agrees on category 77.1% of the time; the reasons were reverse-engineered
  and are documented ([validation report](analysis/reports/aqi_validation_report.md)).
* **Data cleaning that can be audited.** Values are removed only when impossible, e.g. Ahmedabad's CO
  column is a copy of NO (1,317 rows) and Mumbai's CO reads 0 for 548 days. Extremes are flagged, never
  deleted ([data-quality report](analysis/reports/data_quality_report.md)).
* **Hidden-risk definition:** a Satisfactory or Moderate day with **≥ 2 pollutant groups at ≥ 80% of
  their national standard** (PM2.5 and PM10 count as one group). Sensitivity analysis is in the
  [hidden-risk report](analysis/reports/hidden_risk_report.md).
* **Forecasting:** 5-fold `TimeSeriesSplit` on calendar dates, with baselines first and the selection rule
  fixed in advance ([forecasting report](analysis/reports/forecasting_report.md)).

## Setup (Windows PowerShell)

```powershell
# 1. Python 3.11 environment
uv venv --python 3.11 .venv            # or: py -3.11 -m venv .venv
.venv\Scripts\activate
uv pip install -r requirements.txt
uv pip install -e analysis             # makes `import aqi` work everywhere

# 2. (Only to re-run the analysis) Kaggle data into data/raw/
kaggle datasets download rohanrao/air-quality-data-in-india -f city_day.csv -p data/raw --unzip
kaggle datasets download rohanrao/air-quality-data-in-india -f city_hour.csv -p data/raw --unzip
python analysis/src/cleaning.py; python analysis/src/daily_aqi.py
python analysis/src/eda.py; python analysis/src/hidden_risk.py; python analysis/src/models.py

# 3. Backend (processed data and model are committed, so step 2 is optional)
cd backend; copy .env.example .env      # add API keys for live data (optional)
uvicorn app.main:app --reload           # http://127.0.0.1:8000/docs

# 4. Frontend (second terminal)
cd frontend; npm install; copy .env.example .env.local
npm run dev                             # http://localhost:5173

# Tests: 183 analysis + 33 backend + 22 frontend
python -m pytest analysis/tests -q; cd backend; python -m pytest -q; cd ..\frontend; npm test
```
Deployment (Docker on Render, Vercel, CI): [DEPLOY.md](DEPLOY.md).

## API

| Endpoint | What it returns |
|---|---|
| `GET /api/v1/health` | status, data range, model info, which live providers are enabled |
| `GET /api/v1/cities` · `/cities/{city}/timeseries` · `/cities/{city}/summary` | historical data per city |
| `GET /api/v1/hidden-risk` · `/hidden-risk/matrix` | hidden-risk statistics, city × season matrix |
| `GET /api/v1/events/lockdown` · `/events/diwali` | event analyses |
| `GET /api/v1/forecast/{city}` | next-day forecast (persistence + model + SHAP drivers) |
| `GET /api/v1/live/{city}` | current reading, CPCB AQI recomputed (cached, rate-limited) |
| `POST /api/v1/aqi/calculate` | AQI, category, sub-indices and hidden-risk flag for given concentrations |

Full interactive docs: `/docs` (Swagger UI) on the running backend.

## Using the AQI module

```python
import aqi
r = aqi.compute_aqi({"PM2.5": 85, "PM10": 160, "NO2": 45, "CO": 1.4, "O3": 60})
r.aqi, r.category, r.dominant      # (183, 'Moderate', 'PM2.5')
```
Inputs must already be averaged: 24-hour means, except CO and O3 (highest 8-hour mean).
For hourly data, use `aqi.daily_inputs_from_hourly(...)` first.

## Limitations

* **Not a health model.** "Hidden risk" means several pollutants near or above their regulatory
  standards on the same day. It doesn't measure illness, and there's no health-outcome data to validate
  the 80% threshold or any weighting.
* **The headline depends on the definition.** At threshold 80, the share of Satisfactory/Moderate days
  flagged is 17.1% (ignoring CO) to 40.0% (counting PM2.5 and PM10 separately); thresholds 70–101 give
  5.4–51.4%. The *pattern* (which cities, seasons, pairs) is stable; the exact level isn't.
* **CO is the least reliable sensor** (zeros, a copied column), and it's involved in 59.5% of hidden-risk days.
* **Historical data ends 2020-07-01.** Forecasts are for dates in the dataset; live readings aren't stored,
  so there's no live forecast.
* **No weather data.** The lockdown and Diwali comparisons are associations, not causal effects, and the
  forecast has no weather inputs.
* **City averages, not personal exposure.** Live values are provisional: the latest readings, not CPCB's
  24-hour averages. WAQI values are converted back from the US EPA scale.
* **Free hosting:** the backend sleeps after 15 minutes idle, and the first request can take about a minute.

## Future work

* Add weather forecasts (wind, rain, mixing height) as features, the most likely way to beat persistence.
* Store live readings daily, to forecast from today's data instead of 2020.
* Extend the data past 2020 with station-level data from CPCB's CCR portal.
* Show WAQI's per-station attributions, and add one endpoint for all cities (fewer requests).
* Shared cache and rate limiter (e.g. Redis) if the backend ever runs on more than one instance.

## Credits

* **Data:** [Air Quality Data in India (2015–2020)](https://www.kaggle.com/datasets/rohanrao/air-quality-data-in-india)
  by rohanrao on Kaggle, compiled from CPCB data, CC0-1.0.
* **Method:** Central Pollution Control Board, *National Air Quality Index* (CUPS/82/2014-15) and the
  CPCB AQI calculator. Category colours and health statements are from CPCB.
* **Live data:** [World Air Quality Index Project](https://waqi.info) and the original monitoring agencies;
  [OpenAQ](https://openaq.org).
* **Libraries:** pandas, scikit-learn, XGBoost, SHAP, FastAPI, Pydantic, React, TanStack Query, Recharts, Tailwind CSS, Vite.

## Repository layout

```
analysis/   src/ (cleaning, aqi, eda, hidden_risk, features, models) · tests/ · notebooks/ 01–05 · reports/
backend/    FastAPI app (app/), tests/, Dockerfile
frontend/   React + TypeScript (src/api, src/pages, src/components), vercel.json
data/processed/  cleaned data + analysis outputs served by the API (raw data is not committed)
models/     aqi_next_day_v1.joblib + .json metadata
docs/screenshots/   README images
.github/workflows/ci.yml · render.yaml · DEPLOY.md
```
