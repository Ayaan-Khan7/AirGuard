"""Reusable FastAPI dependencies."""
import math

from fastapi import HTTPException, Path, Request, status

from app.services.data_store import DataStore


def get_store(request: Request) -> DataStore:
    """The in-memory data loaded at startup."""
    return request.app.state.store


def city_name(request: Request, city: str = Path(description="City name, case-insensitive, e.g. 'delhi'")) -> str:
    """Resolve the {city} path parameter to its canonical name, or 404."""
    resolved = get_store(request).resolve_city(city)
    if resolved is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail=f"Unknown city {city!r}. See /api/v1/cities.")
    return resolved


def client_key(request: Request) -> str:
    """Who is calling, for rate limiting. X-Forwarded-For can be faked by any
    client, so it is only used when TRUST_PROXY_HEADERS=true (behind Render's proxy)."""
    if request.app.state.settings.trust_proxy_headers:
        forwarded = request.headers.get("x-forwarded-for")
        if forwarded:
            return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


def live_rate_limit(request: Request) -> None:
    """Raise 429 (with Retry-After) when this client has used up its /live requests."""
    allowed, retry_after = request.app.state.rate_limiter.hit(client_key(request))
    if not allowed:
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS,
                            detail="Too many /live requests. Please wait before retrying.",
                            headers={"Retry-After": str(math.ceil(retry_after))})
