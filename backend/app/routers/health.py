"""Health check, used by Render (healthCheckPath) and by the About page."""
from fastapi import APIRouter, Request

from app.schemas.insights import Health

router = APIRouter(tags=["health"])


@router.get("/health", response_model=Health, summary="Service status")
def health(request: Request):
    s = request.app.state
    meta = s.forecaster.meta
    return {
        "status": "ok",
        "version": s.settings.app_version,
        "cities": len(s.store.cities),
        "data_rows": len(s.store.aqi_daily),
        "data_last_date": s.store.aqi_daily["Date"].max().date(),
        "model": {k: meta[k] for k in ["name", "version", "algorithm", "beats_persistence"]},
        # Which providers have a key: never the keys themselves.
        "live_providers_enabled": s.live.enabled_providers(),
        "live_cache_seconds": s.settings.live_cache_seconds,
    }
