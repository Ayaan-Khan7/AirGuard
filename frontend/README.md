# AirGuard frontend (React + TypeScript + Vite)

## Run locally

Start the backend first (see `backend/README.md`), then:
```powershell
cd frontend
npm install
copy .env.example .env.local      # VITE_API_URL=http://127.0.0.1:8000
npm run dev                        # http://localhost:5173
```
The backend's `CORS_ORIGINS` must include the frontend's address (default: `http://localhost:5173`).

| Command | What it does |
|---|---|
| `npm run dev` | development server with hot reload |
| `npm run build` | strict type-check (`tsc -b`) + production build into `dist/` |
| `npm test` | unit and component tests (Vitest + Testing Library) |
| `npm run lint` | oxlint |
| `npm run gen:api` | regenerate `src/api/schema.d.ts` from `openapi.json` |

## Keeping types in sync with the backend

`src/api/schema.d.ts` is **generated** from the backend's OpenAPI schema. Never edit it by hand.
After changing a backend schema, export the spec and regenerate:
```powershell
cd backend
python -c "import json; from app.main import create_app; from app.config import Settings; json.dump(create_app(Settings(_env_file=None)).openapi(), open('../frontend/openapi.json','w',encoding='utf-8'), indent=1)"
cd ..\frontend
npm run gen:api
npm run build      # the type-check will now flag any code that no longer matches
```

## Structure

```
src/
  api/         client.ts (fetch + errors), hooks.ts (React Query), types.ts, schema.d.ts (generated)
  components/  Layout, Gauge, StationMap (Leaflet), ui.tsx (city search, badge, loading/error/empty, wake-up banner)
  lib/         aqi.ts (CPCB categories, official colours + health statements, pollutant labels),
               alert.ts + safety.ts (pollutant alert, safety steps), cities.ts (positions, states, other names),
               stations.ts + surface.ts (nearest station, map colours), live.ts, chart.ts
  pages/       Home (live), Map (stations and pollution colours), Cities, Insights (hidden risk, lockdown, Diwali), About
```

## Design decisions

* **CPCB colours with text labels:** colours come from CPCB's AQI calculator; a category is never shown by colour alone.
* **One chart per pollutant** on the Cities page: AQI (index), µg/m³ and mg/m³ never share one axis.
* **Cold starts:** if any request runs over 4 s, a banner explains the free server is waking up; requests time out after 90 s.
* **Pollution map:** the colour between stations is an inverse-distance estimate, and a rough one: hiding each Delhi station
  and estimating it from the others was no better than using the city average (both about 56 AQI points off, one hour on
  24 Dec 2026). So the page labels it as an estimate, fades it out 4-9 km from stations, and gives the nearest real reading.
  Tiles come from OpenStreetMap's public server, which is for light use; a busy site needs its own tile provider.
* **City search:** other names and misspellings are a fixed list in `lib/cities.ts` (`OTHER_NAMES`); add new ones there.
* **Pages load on demand** (`React.lazy`), so the Home page doesn't download the charting or map libraries.
