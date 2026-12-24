# Deploying AirGuard

```
 Browser ──> Vercel (static React app)  ──fetch──>  Render (Docker: FastAPI + data + model)
                 VITE_API_URL ─────────────────────────┘        CORS_ORIGINS = the Vercel URL
 Merge to main ──> GitHub Actions CI ──(passes)──> Render auto-deploy;  Vercel auto-deploys at once
```

Files: `backend/Dockerfile`, `.dockerignore`, `render.yaml`, `frontend/vercel.json`, `.github/workflows/ci.yml`.

## 0. Before you start

* Everything the image copies must be **committed and pushed**: `analysis/src`, `data/processed`, `models/`, `backend/app`.
  Render builds from GitHub, not from your laptop.
* Free accounts: [render.com](https://render.com) and [vercel.com](https://vercel.com), both signed in with GitHub.
* For live data: a free data.gov.in key (CPCB's official data, main source). Optional: WAQI token (backup for
  readings and forecast) and OpenAQ key (backup). See `backend/.env.example`.

## 1. Test the Docker image locally

Needs Docker Desktop. Run from the **repo root**, because the image needs `analysis/`, `data/` and `models/`:
```powershell
docker build -f backend/Dockerfile -t aqi-insight-api .
docker run --rm -p 8000:8000 --env-file backend/.env aqi-insight-api   # or without --env-file
# other terminal:
curl http://127.0.0.1:8000/api/v1/health
```
Expect `"status":"ok","cities":26,"data_last_date":"2020-07-01"`. To test the way Render runs it, pass
`-e PORT=10000 -p 8000:10000`. CI builds and health-checks the same image on every push (`docker` job).

## 2. Backend on Render

1. Render Dashboard → **New → Blueprint** → choose the GitHub repo. Render reads `render.yaml`.
2. When asked for the `sync: false` values:
   * `CORS_ORIGINS`: for now, `http://localhost:5173`. You change it in step 4, once you know the Vercel URL.
   * `DATA_GOV_API_KEY`, `WAQI_TOKEN`, `OPENAQ_API_KEY`: your keys, or leave them empty (the live cards then say "not switched on").
3. Deploy. The first build takes a few minutes (it installs pandas, scikit-learn and the rest).
4. Note the URL, e.g. `https://aqi-insight-api.onrender.com`, and open `/api/v1/health`.

Auto-deploy: `autoDeployTrigger: checksPass` means each push to `main` deploys **only after GitHub Actions passes**.
The health check (`/api/v1/health`) must return 200 before Render switches traffic to the new version,
so a broken build never replaces a working one.

## 3. Frontend on Vercel

1. Vercel → **Add New → Project** → import the repo.
2. **Root Directory: `frontend`**. Framework preset: Vite (auto-detected). Build command `npm run build`, output `dist`.
3. Environment variable: `VITE_API_URL` = your Render URL, **without** `/api/v1` and without a trailing slash.
   Set it for Production (and Preview, if you want).
4. Deploy and note the URL, e.g. `https://air-gaurd-hazel.vercel.app`.

`VITE_API_URL` is baked in **at build time**. After changing it, redeploy (Deployments → ⋯ → Redeploy).
The build fails if it's missing (`vite.config.ts`), so you can't ship a site that calls localhost.
Auto-deploy: every push to `main` → production; other branches → preview URLs.

## 4. Lock CORS to the Vercel domain

Render → service → **Environment** → `CORS_ORIGINS` = `https://air-gaurd-hazel.vercel.app` (your exact URL) → save
(Render redeploys). Only that origin is allowed; `*` is refused at startup.
Preview URLs (`…-git-branch-….vercel.app`) are blocked on purpose; to test one, add it with a comma.

## 5. CI (GitHub Actions)

`.github/workflows/ci.yml` runs on every push and PR:

* backend: `pytest`
* frontend: `npm ci`, lint, test, build
* docker: build the image, start it, call `/health`

Results: the repo's **Actions** tab.

`main` is protected by a GitHub ruleset ("Protect main"): changes need a pull request with all three checks passing,
and force pushes and deleting the branch are blocked. So push a branch and open a pull request; a direct push to `main` is refused.

After a merge, Vercel updates first and Render a few minutes later, so a new page that needs a new endpoint shows an error in between.

## 6. Free-tier cold starts

**What happens:** Render's free plan stops the server after **15 minutes without traffic**. The next request
wakes it, which takes **"about one minute"** (Render docs), plus our app's own startup: it loads the data and model.
That startup took 8 s on my laptop; on the free plan's 0.1 CPU it will be slower (not measured yet).

**How the app handles it (already built):**
* The frontend is on Vercel and is never asleep, so the page appears instantly. Only the data waits.
* If any request takes over 4 s, a banner says the free server is waking up.
* Requests time out after 90 s instead of the browser default, and failed requests retry once.

**Options to reduce it:**
1. **Accept and explain it** (current choice). Honest and free.
2. **An external uptime pinger** (e.g. UptimeRobot) calling `/api/v1/health` every 10–14 minutes keeps it awake.
   Cost: an always-on service uses ~720–744 of the 750 free hours per month, so a second free service would run out.
3. **A paid instance** (no spin-down). The right answer for anything real.

Don't use a GitHub Actions schedule as a pinger: scheduled runs can be delayed, and GitHub disables them in
inactive repos.

## Deployment checklist

- [ ] `git status` clean; `models/`, `data/processed/`, Parts 5–8 code pushed
- [ ] No `.env` committed (`git ls-files | findstr .env` shows only `.env.example`)
- [ ] CI green on the Actions tab
- [ ] Render: health check `/api/v1/health` is green; logs show no errors at startup
- [ ] Render env: `CORS_ORIGINS` = exact Vercel URL; `TRUST_PROXY_HEADERS=true`; keys set (or knowingly empty)
- [ ] Vercel: Root Directory `frontend`; `VITE_API_URL` = Render URL; redeployed after setting it
- [ ] Deep link works: open `https://<vercel>/map` directly and refresh (no 404)
- [ ] About page shows server info (proves Vercel → Render + CORS work)
- [ ] Browser DevTools console has no CORS errors
- [ ] A phone-width check (DevTools device mode) of every page
- [ ] README "Live app link" updated

## The 8 most common errors

| # | Symptom | Cause | Fix |
|---|---|---|---|
| 1 | Browser console: *"blocked by CORS policy: No 'Access-Control-Allow-Origin'"* | `CORS_ORIGINS` doesn't exactly match the site's origin (http vs https, `www`, a preview URL) | Set the exact Vercel URL on Render. A trailing `/` is stripped for you. Check the value in the console error. |
| 2 | Every page errors; Network tab shows calls to `127.0.0.1` or `undefined/api/v1` | `VITE_API_URL` not set at build time, or changed without redeploying | Set it in Vercel and **redeploy**. Our build now fails if it's missing. |
| 3 | `/map` works by clicking, but **404 after refresh** on Vercel | Vercel looks for a file `/map`; it's a client-side route | `frontend/vercel.json` rewrites to `index.html`. Root Directory must be `frontend` so Vercel finds it. |
| 4 | Render: *"No open ports detected"*, deploy times out | Server bound to `127.0.0.1` or a fixed port | Bind `0.0.0.0:$PORT`. The Dockerfile's `CMD` does this. |
| 5 | Build: *"COPY failed … not found"*, or startup: `FileNotFoundError: …aqi_daily.parquet` | Wrong build context, or files not committed or excluded by `.dockerignore` | Build context = repo root (`dockerContext: .`). Commit `models/` and `data/processed/`. |
| 6 | Render: *"Ran out of memory (used over 512Mi)"*, restarts | Free plan = 512 MB. Locally the API uses ~345 MB | Keep `--workers 1`. Don't add workers. (SHAP is already imported only on the first /forecast call; the 345 MB was measured after one.) If it still happens, drop SHAP drivers or move to a paid instance. |
| 7 | `ModuleNotFoundError: No module named 'aqi'` / `Can't get attribute 'ChangeFromToday'` | Analysis package not installed in the image, or a different scikit-learn version than training | `pip install ./analysis` (in the Dockerfile). Keep `backend/requirements.txt` pinned to the training versions. |
| 8 | CI: `npm ci` fails: *"package.json and package-lock.json are not in sync"* | A dependency changed without updating the lock file | Run `npm install` locally and commit `package-lock.json`. |

Also seen: live cards say "not switched on" → keys missing on Render (Environment tab), not a bug.

## Verify: URLs to open

Replace the names with yours.

**Backend** (`https://aqi-insight-api.onrender.com`):

| URL | Expect |
|---|---|
| `/api/v1/health` | `status: ok`, `cities: 26`, `data_last_date: 2020-07-01`, `live_providers_enabled` lists keyed providers |
| `/docs` | Swagger UI with all endpoints |
| `/api/v1/cities` | 26 cities |
| `/api/v1/forecast/Delhi` | persistence forecast + model + drivers |
| `/api/v1/hidden-risk/matrix` | seasons × cities cells |
| `/api/v1/live/Bengaluru` | 200 with keys; 503 "not configured" without |
| `/api/v1/live/Delhi/stations` | each CPCB station with its position, AQI and pollutants |

**Frontend** (`https://air-gaurd-hazel.vercel.app`): `/`, `/map`, `/cities` (open directly + refresh), `/insights`, `/about`.

**CORS** (should print NO `access-control-allow-origin` line for a foreign site):
```powershell
curl.exe -s -D - -o NUL -H "Origin: https://evil.example" https://aqi-insight-api.onrender.com/api/v1/health
curl.exe -s -D - -o NUL -H "Origin: https://air-gaurd-hazel.vercel.app" https://aqi-insight-api.onrender.com/api/v1/health
```
**CI:** `https://github.com/Ayaan-Khan7/AirGuard/actions`
