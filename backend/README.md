# AirGuard API (FastAPI)

## Run locally

From the **repo root**, once:
```powershell
.venv\Scripts\activate
uv pip install -r backend\requirements-dev.txt
uv pip install -e analysis
copy backend\.env.example backend\.env     # then put your keys in backend\.env (never commit it)
```
Start the server (from `backend\`):
```powershell
cd backend
uvicorn app.main:app --reload
```
Open **http://127.0.0.1:8000/docs**.

Run the tests (from `backend\`): `python -m pytest -q`

## Endpoints (prefix `/api/v1`)

| Method | Path | What it returns |
|---|---|---|
| GET | `/health` | status, data/model info, which live providers are enabled |
| GET | `/cities` | the 26 cities with date ranges |
| GET | `/cities/{city}/timeseries?from=&to=&pollutant=` | daily series (`aqi`, `PM2.5`, `PM10`, `NO2`, `SO2`, `CO_8h`, `O3_8h`, `NH3`) |
| GET | `/cities/{city}/summary` | mean/median AQI, category and dominant-pollutant shares, worst month, hidden risk |
| GET | `/hidden-risk?city=&season=` | Part 4 hidden-risk statistics for any scope |
| GET | `/hidden-risk/matrix` | hidden-risk share for every city and season |
| GET | `/events/lockdown`, `/events/diwali` | Part 3 natural-experiment results |
| GET | `/forecast/{city}?date=` | next-day forecast (persistence, plus the model with top SHAP drivers) |
| GET | `/live/{city}` | the city's live AQI and pollutants (CPCB, then WAQI, then OpenAQ; cached; rate-limited) |
| GET | `/live/{city}/stations` | each CPCB station's own AQI, pollutants and position (503 while a backup source is in use) |
| GET | `/live/{city}/forecast` | estimated CPCB AQI for today and the coming days |
| POST | `/aqi/calculate` | sub-indices, AQI, category, dominant pollutant, hidden-risk flag |

City names are case-insensitive. Errors: 404 unknown city, 422 invalid input,
429 rate limit on `/live` (with `Retry-After`), 502 all live providers failed,
503 live data not configured.

## Important behaviour

* **Live AQI comes from CPCB first** (data.gov.in): 24-h averages (8-h for CO/O3), averaged over the city's
  stations, the way CPCB's dashboard does it (`basis: city_24h`). CPCB's own feed blocks servers outside
  India, so the API uses data.gov.in, which needs a free key (`DATA_GOV_API_KEY`).
* **The backups are indicative** (`basis: latest_reading`): WAQI and OpenAQ give the latest readings, often of one station.
* **WAQI gives US EPA index values, not concentrations.** The API converts them back with the
  older US EPA tables WAQI uses (see `app/services/units.py`) before applying the CPCB method, so the result is an estimate.
  OpenAQ gives real concentrations. The order is `LIVE_PROVIDERS=cpcb,waqi,openaq`.
* **`/forecast/{city}` uses the historical dataset** (ends 2020-07-01), not today's data. The live
  outlook for the coming days is `/live/{city}/forecast`: CPCB's current reading moved by half of the change Open-Meteo expects (no key)
  (`app/services/outlook.py`), or WAQI's own forecast when there is no CPCB reading.
  Persistence is the main forecast because the model did not beat it (Part 5).
* Cache and rate limit live **in memory, per process**: fine for one Render instance.
