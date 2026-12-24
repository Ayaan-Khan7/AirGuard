"""
All configuration comes from environment variables (or a local .env file).
Secrets (API keys) are NEVER written in code. See backend/.env.example.
"""
from functools import lru_cache
from pathlib import Path

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

REPO_ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    app_name: str = "AQI Insight API"
    app_version: str = "1.0.0"
    log_level: str = "INFO"

    # Comma-separated list, e.g. "http://localhost:5173,https://my-app.vercel.app"
    cors_origins: str = "http://localhost:5173"

    data_dir: Path = REPO_ROOT / "data" / "processed"
    model_dir: Path = REPO_ROOT / "models"

    # Live data. Empty value = that provider is switched off.
    # CPCB's feed needs no key but refuses servers outside India, so it is read through a small
    # function on the website, which runs in Mumbai (frontend/api/cpcb.js).
    cpcb_feed_url: str = "https://air-gaurd-hazel.vercel.app/api/cpcb"
    waqi_token: str = ""
    openaq_api_key: str = ""
    live_providers: str = "cpcb,waqi,openaq"       # order = priority
    live_cache_seconds: int = Field(1800, ge=900, le=1800)   # 15-30 minutes, as specified
    live_max_age_hours: float = Field(6, gt=0)    # ignore readings older than this
    http_timeout_seconds: float = Field(10, gt=0)

    # Rate limit for /live: N requests per window per client.
    live_rate_limit_requests: int = Field(30, gt=0)
    live_rate_limit_window_seconds: int = Field(60, gt=0)
    # Only trust X-Forwarded-For when running behind a known proxy (e.g. Render).
    trust_proxy_headers: bool = False

    @field_validator("live_providers")
    @classmethod
    def _known_providers(cls, v: str) -> str:
        names = [p.strip() for p in v.split(",") if p.strip()]
        unknown = set(names) - {"cpcb", "waqi", "openaq"}
        if unknown:
            raise ValueError(f"Unknown live providers: {sorted(unknown)}")
        return ",".join(names)

    @field_validator("cors_origins")
    @classmethod
    def _explicit_origins(cls, v: str) -> str:
        # "*" would let ANY website call this API from a visitor's browser.
        # Production must list the real frontend domain(s) instead.
        if "*" in v:
            raise ValueError("CORS_ORIGINS must list exact origins, e.g. https://my-app.vercel.app; '*' is not allowed")
        return v

    @property
    def cors_origin_list(self) -> list[str]:
        """CORS_ORIGINS as a list, without spaces or trailing slashes."""
        # Browsers send the Origin header WITHOUT a trailing slash, so
        # "https://my-app.vercel.app/" would never match. Strip it.
        return [o.strip().rstrip("/") for o in self.cors_origins.split(",") if o.strip()]

    @property
    def provider_order(self) -> list[str]:
        """Live providers in priority order."""
        return self.live_providers.split(",") if self.live_providers else []


@lru_cache
def get_settings() -> Settings:
    """Settings read once from the environment, then reused."""
    return Settings()
