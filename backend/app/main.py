"""
AQI Insight API.

Run locally (from the backend/ folder):
    uvicorn app.main:app --reload
Then open http://127.0.0.1:8000/docs
"""
import logging
import time
import uuid
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response

from app.config import Settings, get_settings
from app.logging_setup import setup_logging
from app.routers import aqi_tools, cities, health, insights
from app.services.cache import RateLimiter
from app.services.data_store import load_store
from app.services.forecast import ForecastService
from app.services.live import LiveService

API_PREFIX = "/api/v1"
log = logging.getLogger("app.request")


def create_app(settings: Settings | None = None, http_client: httpx.AsyncClient | None = None) -> FastAPI:
    """Build the app. Tests pass their own settings and an http_client whose
    transport is mocked, so no real network calls are made."""
    settings = settings or get_settings()
    setup_logging(settings.log_level)

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        # Runs once at startup: load data and model into memory.
        app.state.settings = settings
        app.state.store = load_store(settings.data_dir)
        app.state.forecaster = ForecastService(settings.model_dir, app.state.store.aqi_daily)
        client = http_client or httpx.AsyncClient(timeout=settings.http_timeout_seconds,
                                                  headers={"User-Agent": "aqi-insight-api"})
        app.state.live = LiveService(settings, client)
        app.state.rate_limiter = RateLimiter(settings.live_rate_limit_requests,
                                             settings.live_rate_limit_window_seconds)
        yield
        if http_client is None:
            await client.aclose()

    app = FastAPI(title=settings.app_name, version=settings.app_version, lifespan=lifespan,
                  description="India AQI analysis: CPCB AQI, hidden multi-pollutant risk, "
                              "next-day forecast and live readings.")

    app.add_middleware(CORSMiddleware, allow_origins=settings.cors_origin_list,
                       allow_methods=["GET", "POST"], allow_headers=["Content-Type"])

    @app.middleware("http")
    async def log_requests(request: Request, call_next: Callable[[Request], Awaitable[Response]]) -> Response:
        """Add X-Request-ID and log one JSON line per request (method, path, status, duration)."""
        request_id = request.headers.get("x-request-id") or uuid.uuid4().hex[:12]
        start = time.perf_counter()
        response = await call_next(request)
        response.headers["X-Request-ID"] = request_id
        log.info("request", extra={"request_id": request_id, "method": request.method,
                                   "path": request.url.path, "status": response.status_code,
                                   "duration_ms": round(1000 * (time.perf_counter() - start), 1)})
        return response

    @app.exception_handler(Exception)
    async def unexpected_error(request: Request, exc: Exception) -> JSONResponse:
        # Log the full error for us; give the client no internal details.
        log.exception("unhandled error", extra={"path": request.url.path})
        return JSONResponse(status_code=500, content={"detail": "Internal server error."})

    for router in (health.router, cities.router, insights.router, aqi_tools.router):
        app.include_router(router, prefix=API_PREFIX)
    return app


app = create_app()
