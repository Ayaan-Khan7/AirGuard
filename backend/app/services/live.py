"""
Live readings: WAQI first, OpenAQ as fallback (order set by LIVE_PROVIDERS),
cached for LIVE_CACHE_SECONDS.

Both providers return the LATEST readings, not the 24-h / 8-h averages CPCB
uses, so the AQI computed from them is indicative only. Every response says so.
"""
import logging
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from urllib.parse import quote

import httpx

from app.config import Settings
from app.services.cache import TTLCache
from app.services.units import CPCB_NAME, EPA_BREAKPOINTS, epa_index_to_concentration, to_cpcb_units

log = logging.getLogger(__name__)

WAQI_URL = "https://api.waqi.info/feed/{city}/"
OPENAQ_URL = "https://api.openaq.org/v3"
OPENAQ_MAX_STATIONS = 5          # latest-reading calls per city refresh (rate limit: 60/min)
OPENAQ_MAX_PAGES = 5

COMMON_CAVEAT = ("Computed from the latest readings, not the 24-hour (8-hour for CO and O3) "
                 "averages the official CPCB AQI uses. Indicative only.")


class ProviderError(Exception):
    """One provider failed (bad response, no data, stale data)."""


class NoProvidersConfigured(Exception):
    """No provider has an API key set."""


class AllProvidersFailed(Exception):
    def __init__(self, errors: list[str]):
        super().__init__("; ".join(errors))
        self.errors = errors


@dataclass
class LiveReading:
    provider: str
    concentrations: dict[str, float]          # CPCB names and units
    measured_at: datetime | None
    stations: list[str]
    concentration_source: str
    caveats: list[str] = field(default_factory=list)
    provider_aqi: dict | None = None          # the provider's own index, for transparency
    fetched_at: datetime = field(default_factory=lambda: datetime.now(timezone.utc))


def _parse_time(value: str | None) -> datetime | None:
    if not value:
        return None
    t = datetime.fromisoformat(value.replace("Z", "+00:00"))
    return t if t.tzinfo else t.replace(tzinfo=timezone.utc)


class LiveService:
    """Fetches current readings from the enabled providers, with caching and fallback."""

    def __init__(self, settings: Settings, client: httpx.AsyncClient):
        self.settings = settings
        self.client = client
        self.cache = TTLCache(settings.live_cache_seconds)
        self.locations_cache = TTLCache(24 * 3600)     # OpenAQ station list changes rarely

    def enabled_providers(self) -> list[str]:
        """Providers that have a key, in priority order (never the keys themselves)."""
        keys = {"waqi": self.settings.waqi_token, "openaq": self.settings.openaq_api_key}
        return [p for p in self.settings.provider_order if keys.get(p)]

    async def get(self, city: str) -> tuple[LiveReading, bool, float]:
        """Returns (reading, served_from_cache, seconds_until_cache_expires)."""
        cached = self.cache.get(city)
        if cached is not None:
            return cached, True, self.cache.remaining(city)
        providers = self.enabled_providers()
        if not providers:
            raise NoProvidersConfigured()
        errors = []
        for name in providers:
            try:
                reading = await (self._waqi(city) if name == "waqi" else self._openaq(city))
                self._check_fresh(reading)
                self.cache.set(city, reading)
                log.info("live fetched", extra={"city": city, "provider": name})
                return reading, False, self.cache.remaining(city)
            except (ProviderError, httpx.HTTPError, KeyError, TypeError, ValueError) as e:
                log.warning("live provider failed", extra={"city": city, "provider": name, "error": str(e)})
                errors.append(f"{name}: {e}")
        raise AllProvidersFailed(errors)

    def _check_fresh(self, reading: LiveReading) -> None:
        if not reading.concentrations:
            raise ProviderError("no usable pollutant values")
        if reading.measured_at is not None:
            age = datetime.now(timezone.utc) - reading.measured_at
            if age > timedelta(hours=self.settings.live_max_age_hours):
                raise ProviderError(f"data is {age.total_seconds() / 3600:.1f} h old")

    # ------------------------------------------------------------------ WAQI --
    async def _waqi(self, city: str) -> LiveReading:
        r = await self.client.get(WAQI_URL.format(city=quote(city.lower())),
                                  params={"token": self.settings.waqi_token})
        r.raise_for_status()
        body = r.json()
        if body.get("status") != "ok":
            raise ProviderError(f"WAQI status {body.get('status')!r}: {body.get('data')!r}")
        data = body["data"]
        conc = {}
        for key, (unit, _) in EPA_BREAKPOINTS.items():
            v = data.get("iaqi", {}).get(key, {}).get("v")
            if v is None:
                continue
            c = epa_index_to_concentration(key, float(v))
            if c is not None:
                conc[CPCB_NAME[key]] = round(to_cpcb_units(key, c, unit), 3)
        return LiveReading(
            provider="waqi",
            concentrations=conc,
            measured_at=_parse_time(data.get("time", {}).get("iso")),
            stations=[data.get("city", {}).get("name", "unknown")],
            concentration_source="Estimated: WAQI reports US EPA index values; converted back to "
                                 "concentrations with the US EPA breakpoint table (40 CFR 58 App. G).",
            caveats=[COMMON_CAVEAT,
                     "Concentrations are reconstructed from WAQI's US EPA indices, so they are approximate. "
                     "Gases are converted from ppb/ppm at 25 °C, 1 atm."],
            provider_aqi={"value": data.get("aqi"), "scale": "US EPA", "dominant": data.get("dominentpol")},
        )

    # ---------------------------------------------------------------- OpenAQ --
    async def _openaq_locations(self, city: str) -> list[dict]:
        """Indian monitoring stations whose name or locality contains the city name.
        Fetched from OpenAQ's own station list (cached 24 h), so we don't hard-code coordinates."""
        all_locations = self.locations_cache.get("IN")
        if all_locations is None:
            all_locations = []
            for page in range(1, OPENAQ_MAX_PAGES + 1):
                r = await self.client.get(f"{OPENAQ_URL}/locations", headers=self._openaq_headers(),
                                          params={"iso": "IN", "limit": 1000, "page": page})
                r.raise_for_status()
                results = r.json().get("results", [])
                all_locations += results
                if len(results) < 1000:
                    break
            self.locations_cache.set("IN", all_locations)
        needle = city.lower()
        matches = [loc for loc in all_locations
                   if needle in (loc.get("name") or "").lower() or needle in (loc.get("locality") or "").lower()]
        matches.sort(key=lambda loc: (loc.get("datetimeLast") or {}).get("utc") or "", reverse=True)
        return matches[:OPENAQ_MAX_STATIONS]

    def _openaq_headers(self) -> dict:
        return {"X-API-Key": self.settings.openaq_api_key}

    async def _openaq(self, city: str) -> LiveReading:
        locations = await self._openaq_locations(city)
        if not locations:
            raise ProviderError(f"no OpenAQ station found for {city!r}")
        cutoff = datetime.now(timezone.utc) - timedelta(hours=self.settings.live_max_age_hours)
        values: dict[str, list[float]] = {}
        newest, stations = None, []
        for loc in locations:
            sensors = {s["id"]: s["parameter"] for s in loc.get("sensors", [])}
            r = await self.client.get(f"{OPENAQ_URL}/locations/{loc['id']}/latest", headers=self._openaq_headers())
            r.raise_for_status()
            used = False
            for item in r.json().get("results", []):
                param = sensors.get(item.get("sensorsId"))
                when = _parse_time((item.get("datetime") or {}).get("utc"))
                if not param or param.get("name") not in CPCB_NAME or when is None or when < cutoff:
                    continue
                value = to_cpcb_units(param["name"], float(item["value"]), param.get("units", ""))
                if value is None or value < 0:
                    continue
                values.setdefault(CPCB_NAME[param["name"]], []).append(value)
                newest = when if newest is None or when > newest else newest
                used = True
            if used:
                stations.append(loc.get("name", str(loc["id"])))
        # City value = average over stations (like the historical city-level data)
        conc = {p: round(sum(v) / len(v), 3) for p, v in values.items()}
        return LiveReading(
            provider="openaq",
            concentrations=conc,
            measured_at=newest,
            stations=stations,
            concentration_source=f"Measured concentrations from OpenAQ, averaged over {len(stations)} station(s).",
            caveats=[COMMON_CAVEAT],
        )
