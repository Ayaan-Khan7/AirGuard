# AQI Insight: When the Index Hides the Risk

India's Air Quality Index reports only the **single worst pollutant**. On days
when several pollutants are elevated together, the AQI category can understate
the real risk. This project measures how often that happens, and ships a live
web app with city AQI, a next-day forecast and an AQI calculator.

> **Status:** Parts 1–4 done: data cleaning, CPCB AQI implementation and validation, exploratory analysis ([findings](analysis/reports/eda_findings.md)), hidden-risk analysis ([report](analysis/reports/hidden_risk_report.md)).
>
> **Headline:** on 22.4% of days, two or more pollutant groups exceed India's national standards at once, yet the AQI names only one. Half of all "Moderate" days have a second pollutant near or above its limit. Live app link: _coming soon_.

## Using the AQI module

```python
import aqi
r = aqi.compute_aqi({"PM2.5": 85, "PM10": 160, "NO2": 45, "CO": 1.4, "O3": 60})
r.aqi, r.category, r.dominant      # (183, 'Moderate', 'PM2.5')
```
Inputs must already be averaged: 24-hour means, except CO and O3 (highest 8-hour mean).
For hourly data use `aqi.daily_inputs_from_hourly(...)` first. Method and validation:
[AQI validation report](analysis/reports/aqi_validation_report.md).

## Repository layout

```
analysis/
  notebooks/   01_data_audit.ipynb       audit: missing values, coverage, outliers
  src/         cleaning.py               cleaning pipeline (run as a script)
               audit.py                  read-only audit helpers
  tests/       test_cleaning.py
  reports/     data_quality_report.md    every cleaning decision and its reason
               cleaning_log.csv          per-rule counts, written by cleaning.py
               figures/
backend/       FastAPI service (later part)
frontend/      React + Vite app (later part)
data/
  raw/         Kaggle download (gitignored)
  processed/   city_day_clean.parquet, coverage.csv
.github/workflows/  CI (later part)
```

## Quick start (Windows PowerShell)

```powershell
uv venv --python 3.11 .venv           # or: py -3.11 -m venv .venv
.venv\Scripts\activate
uv pip install -r requirements.txt     # or: pip install -r requirements.txt
uv pip install -e analysis             # makes `import aqi`, `import cleaning` work anywhere

# Data: Kaggle "Air Quality Data in India (2015-2020)" by rohanrao
kaggle datasets download rohanrao/air-quality-data-in-india -f city_day.csv -p data/raw --unzip
kaggle datasets download rohanrao/air-quality-data-in-india -f city_hour.csv -p data/raw --unzip
kaggle datasets download rohanrao/air-quality-data-in-india -f stations.csv -p data/raw --unzip

python analysis/src/cleaning.py        # writes data/processed/city_day_clean.parquet
python analysis/src/daily_aqi.py       # writes data/processed/aqi_daily.parquet (CPCB AQI from cleaned hourly)
python analysis/src/eda.py             # writes data/processed/eda/*.json (served by the API)
python analysis/src/hidden_risk.py     # writes data/processed/hidden_risk/*.json + hidden_risk_daily.parquet
python -m pytest analysis/tests -q
python -m nbconvert --to notebook --execute --inplace analysis/notebooks/01_data_audit.ipynb
python -m nbconvert --to notebook --execute --inplace analysis/notebooks/02_aqi_validation.ipynb
python -m nbconvert --to notebook --execute --inplace analysis/notebooks/03_eda.ipynb
python -m nbconvert --to notebook --execute --inplace analysis/notebooks/04_hidden_risk.ipynb
```

## Data

- **Historical:** [Air Quality Data in India (2015–2020)](https://www.kaggle.com/datasets/rohanrao/air-quality-data-in-india),
  `city_day.csv`, compiled from CPCB data. License: CC0-1.0. 26 cities, 2015-01-01 to 2020-07-01.
- **Live (later part):** WAQI (aqicn.org) API, with OpenAQ v3 as fallback.

Known issues found in the audit (details in the [data-quality report](analysis/reports/data_quality_report.md)):
Ahmedabad's CO column is a copy of NO, Mumbai's CO sensor reports 0 for long periods,
and the dataset's own AQI goes above the 0–500 CPCB scale.

## Tech stack

Python 3.11 · pandas · scikit-learn · XGBoost · SHAP · statsmodels ·
FastAPI · SQLite/Postgres · React (Vite, TypeScript) · Tailwind · Recharts · React Query ·
Docker on Render · Vercel · GitHub Actions
