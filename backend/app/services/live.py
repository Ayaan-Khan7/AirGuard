"""
Live air quality: CPCB's own data first, then WAQI, then OpenAQ (order set by LIVE_PROVIDERS),
cached for LIVE_CACHE_SECONDS. Also the coming days: Open-Meteo's forecast
corrected with CPCB's reading, or WAQI's own forecast when that isn't possible.

CPCB (via data.gov.in) gives each station's 24-h / 8-h averages, so its AQI is the city's
official kind of AQI. WAQI and OpenAQ return the LATEST readings, so the AQI computed
from them is indicative only. Every response says which it is.
"""
import asyncio
import logging
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone
from urllib.parse import quote

import httpx

import aqi
import hidden_risk

from app.config import Settings
from app.services import outlook
from app.services.cache import TTLCache
from app.services.units import CPCB_NAME, WAQI_BREAKPOINTS, epa_index_to_concentration, to_cpcb_units

log = logging.getLogger(__name__)

# "Real time Air Quality Index from various locations", published by CPCB, updated hourly.
# (CPCB's own site has the same data without a key, but blocks servers outside India.)
CPCB_URL = "https://api.data.gov.in/resource/3b01bcb8-0b14-4abf-b6f2-c1bfd384ba69"
CPCB_PAGE = 1000                 # rows per request; Delhi, the largest city, has about 400
CPCB_POLLUTANTS = {"PM2.5": "PM2.5", "PM10": "PM10", "NO2": "NO2", "SO2": "SO2", "CO": "CO", "OZONE": "O3", "NH3": "NH3"}
WAQI_URL = "https://api.waqi.info/feed/{city}/"
OPENAQ_URL = "https://api.openaq.org/v3"
OPENAQ_MAX_STATIONS = 5          # latest-reading calls per city refresh (rate limit: 60/min)
OPENAQ_MAX_PAGES = 5
FAILURE_CACHE_SECONDS = 60       # after a failure, wait this long before asking the provider again
IST = timezone(timedelta(hours=5, minutes=30))   # every city in the dataset is in India

COMMON_CAVEAT = ("Computed from the latest readings, not the 24-hour (8-hour for CO and O3) "
                 "averages the official CPCB AQI uses. Indicative only.")


class ProviderError(Exception):
    """One provider failed (bad response, no data, stale data)."""


class NoProvidersConfigured(Exception):
    """No provider has an API key set."""


class StationsUnavailable(Exception):
    """The current reading isn't CPCB's, so there are no per-station AQIs."""


class ForecastUnavailable(Exception):
    """No forecast source worked for this city."""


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
    city_aqi: int | None = None               # CPCB only: the city's AQI (mean of its stations)
    location: tuple[float, float] | None = None   # CPCB only: the middle of its stations
    station_readings: list[dict] = field(default_factory=list)   # CPCB only: each station's own AQI
    fetched_at: datetime = field(default_factory=lambda: datetime.now(timezone.utc))


def _safe_message(e: Exception) -> str:
    """What went wrong, safe for logs and API responses. httpx error texts contain
    the request URL, and WAQI's token is part of that URL, so never use them."""
    if isinstance(e, ProviderError):
        return str(e)
    if isinstance(e, httpx.HTTPStatusError):
        return f"HTTP {e.response.status_code}"
    if isinstance(e, httpx.TimeoutException):
        return "timed out"
    if isinstance(e, httpx.HTTPError):
        return "connection failed"
    return "unexpected response"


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
        # Raw WAQI feed per city: one WAQI call serves both /live and the forecast.
        self.feed_cache = TTLCache(settings.live_cache_seconds)
        self.outlook_cache = TTLCache(settings.live_cache_seconds)
        self.locations_cache = TTLCache(24 * 3600)     # OpenAQ station list changes rarely
        self.failure_cache = TTLCache(FAILURE_CACHE_SECONDS)
        # One lock per item being fetched, so simultaneous requests share one provider call.
        self._locks: defaultdict[tuple[str, str], asyncio.Lock] = defaultdict(asyncio.Lock)

    def enabled_providers(self) -> list[str]:
        """Providers that have a key, in priority order (never the keys themselves)."""
        keys = {"cpcb": self.settings.data_gov_api_key, "waqi": self.settings.waqi_token, "openaq": self.settings.openaq_api_key}
        return [p for p in self.settings.provider_order if keys.get(p)]

    async def get(self, city: str) -> tuple[LiveReading, bool, float]:
        """Returns (reading, served_from_cache, seconds_until_cache_expires)."""
        async with self._locks["live", city]:
            return await self._get(city)

    async def _get(self, city: str) -> tuple[LiveReading, bool, float]:
        cached = self.cache.get(city)
        if cached is not None:
            return cached, True, self.cache.remaining(city)
        providers = self.enabled_providers()
        if not providers:
            raise NoProvidersConfigured()
        recent_errors = self.failure_cache.get(("live", city))
        if recent_errors is not None:
            raise AllProvidersFailed(recent_errors)
        errors = []
        partial = None          # first reading with too few pollutants for an AQI
        for name in providers:
            try:
                fetch = {"cpcb": self._cpcb, "waqi": self._waqi, "openaq": self._openaq}[name]
                reading = await fetch(city)
                self._check_fresh(reading)
                if reading.city_aqi is not None or aqi.compute_aqi(reading.concentrations).valid:
                    return self._store(city, reading)
                partial = partial or reading
            except (ProviderError, httpx.HTTPError, KeyError, TypeError, ValueError) as e:
                log.warning("live provider failed", extra={"city": city, "provider": name,
                                                        "error": _safe_message(e)})
                errors.append(f"{name}: {_safe_message(e)}")
        if partial is not None:
            return self._store(city, partial)
        self.failure_cache.set(("live", city), errors)
        raise AllProvidersFailed(errors)

    def _store(self, city: str, reading: LiveReading) -> tuple[LiveReading, bool, float]:
        self.cache.set(city, reading)
        log.info("live fetched", extra={"city": city, "provider": reading.provider})
        return reading, False, self.cache.remaining(city)

    def _check_fresh(self, reading: LiveReading) -> None:
        if not reading.concentrations:
            raise ProviderError("no usable pollutant values")
        if reading.measured_at is not None:
            age = datetime.now(timezone.utc) - reading.measured_at
            if age > timedelta(hours=self.settings.live_max_age_hours):
                raise ProviderError(f"data is {age.total_seconds() / 3600:.1f} h old")

    # ------------------------------------------------------------------ CPCB --
    async def _cpcb(self, city: str) -> LiveReading:
        rows: list[dict] = []
        while True:
            r = await self.client.get(CPCB_URL, params={
                "api-key": self.settings.data_gov_api_key, "format": "json",
                "limit": CPCB_PAGE, "offset": len(rows), "filters[city]": city})
            r.raise_for_status()
            body = r.json()
            page = body.get("records") or []
            rows += page
            if not page or len(rows) >= int(body.get("total") or 0):
                break
        oldest = datetime.now(timezone.utc) - timedelta(hours=self.settings.live_max_age_hours)
        return cpcb_city_reading(rows, oldest)

    # ------------------------------------------------------------------ WAQI --
    async def _waqi_feed(self, city: str) -> dict:
        """WAQI's feed for a city (current readings + daily forecast), cached.
        A failure is remembered briefly too, so an outage doesn't use up the WAQI quota."""
        async with self._locks["waqi", city]:
            cached = self.feed_cache.get(city)
            if cached is not None:
                return cached
            recent_error = self.failure_cache.get(("waqi", city))
            if recent_error is not None:
                raise ProviderError(recent_error)
            try:
                data = await self._fetch_waqi_feed(city)
            except (ProviderError, httpx.HTTPError, KeyError, TypeError, ValueError) as e:
                self.failure_cache.set(("waqi", city), _safe_message(e))
                raise
            self.feed_cache.set(city, data)
            return data

    async def _fetch_waqi_feed(self, city: str) -> dict:
        r = await self.client.get(WAQI_URL.format(city=quote(city.lower())),
                                  params={"token": self.settings.waqi_token})
        r.raise_for_status()
        body = r.json()
        if body.get("status") != "ok":
            raise ProviderError(f"WAQI status {body.get('status')!r}: {body.get('data')!r}")
        return body["data"]

    async def _waqi(self, city: str) -> LiveReading:
        data = await self._waqi_feed(city)
        conc = {}
        for key, (unit, _) in WAQI_BREAKPOINTS.items():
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
                                 "concentrations with the breakpoint tables WAQI uses (aqicn.org/calculator).",
            caveats=[COMMON_CAVEAT,
                     "One monitoring station, not a city average: other parts of the city can differ a lot.",
                     "Concentrations are reconstructed from WAQI's US EPA indices, so they are approximate. "
                     "Gases are converted from ppb/ppm at 25 °C, 1 atm."],
            provider_aqi={"value": data.get("aqi"), "scale": "US EPA", "dominant": data.get("dominentpol")},
        )

    # ------------------------------------------------------------ stations --
    async def stations(self, city: str) -> tuple[LiveReading, float]:
        """The reading behind /live/{city}, if it has CPCB's stations (no extra provider call).
        Returns (reading, seconds_until_cache_expires)."""
        reading, _, expires_in = await self.get(city)
        if not reading.station_readings:
            raise StationsUnavailable(f"Station readings for {city} come from CPCB, which isn't available right now.")
        return reading, expires_in

    # ------------------------------------------------------------ forecast --
    async def forecast(self, city: str) -> tuple[dict, float]:
        """Coming days: Open-Meteo corrected with CPCB, else WAQI's forecast.
        Returns (forecast, seconds_until_cache_expires)."""
        try:
            async with self._locks["outlook", city]:
                return await self._corrected_forecast(city)
        except (AllProvidersFailed, NoProvidersConfigured, ProviderError,
                httpx.HTTPError, KeyError, IndexError, TypeError, ValueError) as e:
            log.warning("corrected forecast failed", extra={"city": city, "error": _safe_message(e)})
        return await self._waqi_forecast(city)

    async def _corrected_forecast(self, city: str) -> tuple[dict, float]:
        now = datetime.now(IST)
        cached = self.outlook_cache.get(city)
        if cached is not None and cached["days"][0]["date"] == now.date():     # not across midnight
            return cached, self.outlook_cache.remaining(city)
        reading, _, _ = await self.get(city)
        if reading.city_aqi is None or reading.location is None or reading.measured_at is None:
            raise ProviderError("no CPCB reading to correct the forecast with")
        if (error := self.failure_cache.get("open-meteo")) is not None:
            raise ProviderError(error)
        try:
            r = await self.client.get(outlook.OPEN_METEO_URL, params=outlook.params(*reading.location))
            r.raise_for_status()
        except httpx.HTTPError as e:
            self.failure_cache.set("open-meteo", _safe_message(e))
            raise
        days = outlook.corrected_days(r.json()["hourly"], reading.concentrations, reading.city_aqi,
                                      reading.measured_at.astimezone(IST), now)
        if not days or days[0]["date"] != now.date():
            raise ProviderError("Open-Meteo's forecast could not be corrected")
        result = {
            "city": city, "provider": "open-meteo",
            "station": f"Average of {len(reading.stations)} CPCB station(s)",
            "issued_at": None,          # Open-Meteo doesn't say when its model last ran
            "days": days,
            "caveats": [
                "CPCB's current reading, moved by half of the change that Open-Meteo's forecast (CAMS model) expects, "
                "because the model tends to swing too much. CO, O3 and NH3 are kept at their current level.",
                "The low-high range is how much these cities' AQI usually changed over the same number of days "
                "in 2015-2020 (the middle 80%). The accuracy of this forecast itself has not been measured yet.",
            ],
        }
        self.outlook_cache.set(city, result)
        return result, self.outlook_cache.remaining(city)

    async def _waqi_forecast(self, city: str) -> tuple[dict, float]:
        """WAQI's daily forecast from today on, turned into estimated CPCB AQI values.
        Returns (forecast, seconds_until_cache_expires)."""
        if not self.settings.waqi_token:
            raise ForecastUnavailable("No forecast: CPCB's reading is unavailable, and the backup, WAQI, is not configured (no WAQI_TOKEN).")
        try:
            data = await self._waqi_feed(city)
        except (ProviderError, httpx.HTTPError, KeyError, TypeError, ValueError) as e:
            log.warning("waqi forecast failed", extra={"city": city, "error": _safe_message(e)})
            raise ForecastUnavailable(f"WAQI did not respond: {_safe_message(e)}") from e
        issued = _parse_time(data.get("time", {}).get("iso"))
        days = forecast_days(data.get("forecast", {}).get("daily", {}),
                             today=datetime.now(IST).date())   # not the issue date: that can be days old
        if not days:
            raise ForecastUnavailable(f"WAQI has no forecast for {city}.")
        return {
            "city": city, "provider": "waqi",
            "station": data.get("city", {}).get("name", "unknown"),
            "issued_at": issued,
            "days": days,
            "caveats": [
                "WAQI's own forecast (PM2.5, PM10 and ozone only), not this project's model.",
                "WAQI forecasts US EPA index values; they are converted back to concentrations and then to "
                "the CPCB scale, so the AQI is an estimate.",
            ],
        }, self.feed_cache.remaining(city)

    # ---------------------------------------------------------------- OpenAQ --
    async def _openaq_locations(self, city: str) -> list[dict]:
        """Indian monitoring stations whose name or locality contains the city name.
        Fetched from OpenAQ's own station list (cached 24 h), so we don't hard-code coordinates."""
        async with self._locks["openaq", "IN"]:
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


def station_reading(name: str, subs: dict[str, float], measured_at: datetime, place: tuple[float, float] | None) -> dict:
    """One CPCB station: its AQI (the highest sub-index) and each pollutant."""
    value = aqi.round_half_up(min(max(subs.values()), aqi.AQI_MAX))
    return {
        "name": name, "latitude": place and place[0], "longitude": place and place[1], "measured_at": measured_at,
        "aqi": value, "category": aqi.category(value), "dominant": max(subs, key=subs.get),
        "sub_indices": [
            {"pollutant": p, "concentration": round(hidden_risk.concentration_at(p, min(v, aqi.AQI_MAX)), 3), "unit": aqi.UNITS[p],
             "averaging_hours": aqi.AVERAGING_HOURS[p], "sub_index": v, "sub_index_rounded": aqi.round_half_up(v)}
            for p, v in subs.items()
        ],
    }


def cpcb_city_reading(rows: list[dict], oldest: datetime) -> LiveReading:
    """CPCB's station rows (one per station and pollutant) -> one reading for the city.

    `avg_value` is a SUB-INDEX of the 24-h (CO, O3: 8-h) average, not a concentration.
    Station AQI = its highest sub-index, if it has enough pollutants; city AQI = the mean of
    its stations' AQIs. Checked on 2026-12-24 against CPCB's dashboard: all 542 station
    AQIs and the 11 cities compared were identical."""
    stations: dict[str, dict[str, float]] = {}
    updated: dict[str, datetime] = {}
    places: dict[str, tuple[float, float]] = {}
    newest = None
    for row in rows:
        pollutant, value = CPCB_POLLUTANTS.get(row.get("pollutant_id")), row.get("avg_value")
        if pollutant is None or value in (None, "", "NA"):
            continue
        when = datetime.strptime(row["last_update"], "%d-%m-%Y %H:%M:%S").replace(tzinfo=IST)
        newest = when if newest is None else max(newest, when)
        if when >= oldest:
            stations.setdefault(row["station"], {})[pollutant] = float(value)
            updated[row["station"]] = when
            try:
                place = float(row["latitude"]), float(row["longitude"])
            except (KeyError, TypeError, ValueError):
                continue                   # some stations have no position
            if 6 <= place[0] <= 38 and 68 <= place[1] <= 98:      # inside India's bounding box, so not 0,0
                places[row["station"]] = place
    if newest is None:
        raise ProviderError("no usable pollutant values")
    if not stations:
        age = datetime.now(timezone.utc) - newest
        raise ProviderError(f"data is {age.total_seconds() / 3600:.1f} h old")
    valid = {name: subs for name, subs in stations.items() if aqi.is_valid(subs)}
    if not valid:
        raise ProviderError("no station has enough pollutants for an AQI")

    def mean(values: list[float]) -> float:
        return sum(values) / len(values)
    located = [places[name] for name in valid if name in places]
    conc = {}
    for p in aqi.POLLUTANTS:
        subs = [s[p] for s in valid.values() if p in s]
        if subs:
            conc[p] = round(hidden_risk.concentration_at(p, min(mean(subs), aqi.AQI_MAX)), 3)
    return LiveReading(
        provider="cpcb",
        concentrations=conc,
        measured_at=max(updated[name] for name in valid),
        stations=sorted(valid),
        location=(mean([x for x, _ in located]), mean([y for _, y in located])) if located else None,
        station_readings=[station_reading(name, subs, updated[name], places.get(name)) for name, subs in sorted(valid.items())],
        city_aqi=aqi.round_half_up(mean([max(s.values()) for s in valid.values()])),
        concentration_source="Estimated: CPCB publishes sub-indices of 24-hour (CO and O3: 8-hour) averages; "
                             "their mean over the stations is converted back with CPCB's breakpoint table.",
        caveats=[f"Mean of {len(valid)} CPCB station(s), using 24-hour averages (8-hour for CO and O3), as in "
                 "CPCB's own city AQI. Air at one place, or right now, can be better or worse."],
    )


# WAQI forecast keys -> CPCB names (UV index is not an AQI pollutant).
FORECAST_POLLUTANTS = {"pm25": "PM2.5", "pm10": "PM10", "o3": "O3"}
MAX_FORECAST_DAYS = 6


def _cpcb_conc(key: str, epa_index: float | None) -> float | None:
    """A WAQI (US EPA) index value -> concentration in CPCB units."""
    if epa_index is None:
        return None
    c = epa_index_to_concentration(key, float(epa_index))
    return None if c is None else to_cpcb_units(key, c, WAQI_BREAKPOINTS[key][0])


def _estimated_aqi(conc: dict[str, float | None]) -> tuple[int, str] | None:
    """Not an official AQI: CPCB needs 3+ pollutants, and WAQI forecasts at most PM2.5, PM10 and O3."""
    best = outlook.estimated_aqi(conc)
    return None if best is None else (aqi.round_half_up(best[0]), best[1])


def forecast_days(daily: dict, today: date) -> list[dict]:
    """Group WAQI's per-pollutant daily lists by day, from `today` on.
    Each day: estimated CPCB AQI from the daily averages, plus a low-high range from WAQI's min/max."""
    by_day: dict[date, dict[str, dict]] = {}
    for key, name in FORECAST_POLLUTANTS.items():
        for item in daily.get(key) or []:
            try:
                d = date.fromisoformat(item["day"])
            except (KeyError, TypeError, ValueError):
                continue
            if d >= today:
                by_day.setdefault(d, {})[name] = item
    days = []
    for d in sorted(by_day)[:MAX_FORECAST_DAYS]:
        items = by_day[d]
        inverse = {v: k for k, v in FORECAST_POLLUTANTS.items()}
        avg = {p: _cpcb_conc(inverse[p], it.get("avg")) for p, it in items.items()}
        low = {p: _cpcb_conc(inverse[p], it.get("min")) for p, it in items.items()}
        high = {p: _cpcb_conc(inverse[p], it.get("max")) for p, it in items.items()}
        main = _estimated_aqi(avg)
        if main is None:
            continue
        lo, hi = _estimated_aqi(low), _estimated_aqi(high)
        days.append({
            "date": d,
            "aqi": main[0], "category": aqi.category(main[0]), "dominant": main[1],
            "aqi_low": lo[0] if lo else None, "aqi_high": hi[0] if hi else None,
            "concentrations": {p: round(c, 2) for p, c in avg.items() if c is not None},
        })
    return days
