# AirGuard: When the Index Hides the Risk

India's Air Quality Index (AQI) only reports the **single worst pollutant**. So a day can be labelled
"Moderate" even when several pollutants are high at the same time. This project measures how often
that happens, using 5½ years of CPCB data from 26 Indian cities.

**Live app:** [air-gaurd-hazel.vercel.app](https://air-gaurd-hazel.vercel.app)
· **API docs:** [aqi-insight-api.onrender.com/docs](https://aqi-insight-api.onrender.com/docs)

> The backend is on a free plan and sleeps when idle, so the first visit can take about a minute to load.

## What's in the app

* **Now:** live air quality for six major cities: an AQI dial, plain-language advice, each pollutant
  against its safe limit, and an estimate for the coming days (CPCB's reading, moved by Open-Meteo's forecast). The live AQI is CPCB's own 24-hour city average; if that is
  unavailable, the latest WAQI or OpenAQ reading is shown and labelled as such.
* **Pollutant alert:** when the AQI is Moderate or better but a pollutant is over its safe limit, the app says so and
  lists steps to stay safe. A gentler notice starts at 80% of the limit.
* **Map:** any of the 26 cities coloured by pollution, with each CPCB station's own AQI, pollutants and safety steps.
  "Near me" opens your own city and finds the nearest station; tapping the map does the same for any place. Colours between
  stations are rough estimates, and a city with no CPCB readings at the moment shows a message instead.
* **Cities:** daily AQI and pollutant history for 26 cities (2015–2020), with quick year buttons.
* **City search** (Map and Cities) also understands older names, common misspellings and states: Bombay, Banglore, Bihar.
* **Insights:** hidden-risk days by city and season, the 2020 COVID-19 lockdown, and Diwali.

The project's own next-day model is still available from the API (`/api/v1/forecast/{city}`). It needs
the past week of daily data, which only exists up to 2020, so the app doesn't use it for the coming days.

## Key findings

1. **28.1% of "Satisfactory" or "Moderate" days were hidden-risk days**: two or more pollutant groups
   were at 80% or more of their national standard. For "Moderate" days alone it's about 1 in 2.
2. **The extra pollutant is usually CO or ozone**, rarely NO₂ or SO₂.
3. **Hidden risk changes city rankings.** By AQI, Bengaluru is the cleanest of 13 cities (2019);
   by hidden-risk days, it's 3rd.
4. **No model beat the simple rule "tomorrow = today"**, so the API's own forecast uses that rule.
   The app's coming days come from a weather-based forecast instead, whose accuracy hasn't been measured yet.
5. **The COVID-19 lockdown effect is smaller than it looks.** PM2.5 fell 45%, but 2020 was already
   cleaner before the lockdown; adjusting for that halves the drop to 24%.

More detail: [findings summary](analysis/reports/findings_summary.md).

## Screenshots

| Live air quality and forecast | Pollution map |
|---|---|
| ![Now page, Delhi](docs/screenshots/now.png) | ![Pollution map of Delhi](docs/screenshots/map.png) |

| Hidden risk by city and season | City history |
|---|---|
| ![Hidden-risk days by city](docs/screenshots/hidden-risk.png) | ![Cities page, Delhi](docs/screenshots/explorer.png) |

| COVID-19 lockdown |
|---|
| ![Lockdown page](docs/screenshots/events.png) |

## How it's built

* **Analysis (Python):** cleans the Kaggle data, recomputes the AQI with the official CPCB method,
  and trains the forecast model. Code in `analysis/`.
* **Backend (FastAPI):** serves the results as an API. Hosted on Render.
* **Frontend (React + TypeScript + Tailwind, Leaflet for the map):** the web app. Hosted on Vercel.
* **CI (GitHub Actions):** runs the tests on every push. `main` is protected: changes go in through a pull request once
  every check passes, then Render and Vercel redeploy automatically.

## Run it locally (Windows PowerShell)

```powershell
# Backend
py -3.11 -m venv .venv; .venv\Scripts\activate
pip install -r requirements.txt; pip install -e analysis
cd backend; uvicorn app.main:app --reload      # http://127.0.0.1:8000/docs

# Frontend (in a second terminal)
cd frontend; npm install; copy .env.example .env.local
npm run dev                                    # http://localhost:5173
```

Tests: `python -m pytest analysis/tests -q`, then `python -m pytest -q` in `backend/` and `npm test` in `frontend/`.
Deployment steps: [DEPLOY.md](DEPLOY.md).

## Limitations

* Not a health model and not medical advice.
* The historical data ends in July 2020, so the project's own model can only forecast past dates.
  The coming-days numbers in the app are estimates, and their accuracy has not been measured yet.
* The live AQI is a 24-hour average over the city's stations, so the air right now, or in one area, can differ.
  When a backup source is used it is one station's latest reading, not the city's official AQI.
* The map can only show stations that report to CPCB, and some cities have few or none (Bengaluru had 8 on 24 Dec 2026).
* The 80% "near the limit" threshold is a choice; the exact percentages change with it.
* No weather data, so the lockdown and Diwali results are associations, not proof.

## Contributing

Contributions are welcome, including first ones. Start with [CONTRIBUTING.md](CONTRIBUTING.md) or pick an
[open issue](https://github.com/Ayaan-Khan7/AirGuard/issues). The code is under the [MIT License](LICENSE); the data keeps
its own terms, listed below.

## Credits

* **Data:** [Air Quality Data in India (2015–2020)](https://www.kaggle.com/datasets/rohanrao/air-quality-data-in-india)
  on Kaggle (CC0), compiled from Central Pollution Control Board (CPCB) data.
* **Live data:** [CPCB via data.gov.in](https://www.data.gov.in/resource/real-time-air-quality-index-various-locations)
  (Government Open Data License - India), [World Air Quality Index Project](https://waqi.info) and [OpenAQ](https://openaq.org).
* **Forecast:** [Open-Meteo](https://open-meteo.com) (CC BY 4.0), adjusted by this project; generated using Copernicus
  Atmosphere Monitoring Service (CAMS) information.
* **Map:** © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, drawn with [Leaflet](https://leafletjs.com).
* **AQI method, colours and health statements:** CPCB National Air Quality Index report.
