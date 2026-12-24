"""
Coming-days AQI for a city: Open-Meteo's hourly model (CAMS), corrected with CPCB's own reading.

The model follows the weather but is often far off in level (24 Dec 2026, 16:00: Mumbai 301 against
CPCB's 174), so it is never shown uncorrected:
  1. Start from CPCB's reading of each pollutant.
  2. Move it by HALF of the change the model expects between the past 24 hours and each coming day.
Half, because the model swings too much: from 21 to 23 Dec 2026 its PM2.5 for Delhi rose about 60% while
CPCB's AQI went 359, 323, 340. "No change" is also a hard rule to beat in this project's own tests.
"""
from datetime import date, datetime, timedelta

import aqi

OPEN_METEO_URL = "https://air-quality-api.open-meteo.com/v1/air-quality"
SCALED = {"pm2_5": "PM2.5", "pm10": "PM10", "nitrogen_dioxide": "NO2", "sulphur_dioxide": "SO2"}   # 24-h pollutants
# CO and O3 use 8-hour averages, which swing between day and night, so a ratio taken at one hour
# would mislead. They stay at CPCB's current level instead of being ignored: they set the AQI on
# about a quarter of the days in the 2015-2020 data for the app's six cities. NH3 isn't forecast.
HELD = ("CO", "O3", "NH3")
MIN_HOURS = 18                     # of 24, for a usable average
MAX_RATIO = 5.0                    # beyond 5x either way the model is no guide for that pollutant
MAX_DAYS = 5
TRUST = 0.5                        # 0 = no change from now, 1 = the model's full change; not tuned yet
# How far a city's AQI moves in 1, 2, 3 and 4 days: the middle 80% of changes, 2015-2020, six cities.
SPREAD = ((0.72, 1.38), (0.65, 1.53), (0.61, 1.60), (0.60, 1.67))


def params(latitude: float, longitude: float) -> dict:
    return {"latitude": round(latitude, 2), "longitude": round(longitude, 2), "hourly": ",".join(SCALED),
            "past_days": 2, "forecast_days": 6, "timezone": "Asia/Kolkata"}


def _mean(values: list[float | None]) -> float | None:
    known = [v for v in values if v is not None]
    return sum(known) / len(known) if len(known) >= MIN_HOURS else None


def estimated_aqi(conc: dict[str, float | None]) -> tuple[float, str] | None:
    """Highest CPCB sub-index and its pollutant, or None without a particle value."""
    subs = {p: aqi.sub_index(p, c) for p, c in conc.items() if c is not None}
    subs = {p: v for p, v in subs.items() if v is not None}
    if not any(p in subs for p in aqi.PM):
        return None
    best = max(subs, key=lambda p: (aqi.round_half_up(subs[p]), -aqi.POLLUTANTS.index(p)))
    return subs[best], best


def corrected_days(hourly: dict, observed: dict[str, float], city_aqi: int,
                   measured_at: datetime, now: datetime) -> list[dict]:
    """`observed`: CPCB's averages at `measured_at`. Both times in Indian time.
    Returns [] when there is nothing to correct with."""
    times = [datetime.fromisoformat(t) for t in hourly["time"]]
    end = measured_at.replace(tzinfo=None)
    past = [i for i, t in enumerate(times) if end - timedelta(hours=24) < t <= end]
    model_now = {}
    for key, name in SCALED.items():
        model = _mean([hourly[key][i] for i in past])
        if name in observed and model:
            if 1 / MAX_RATIO <= observed[name] / model <= MAX_RATIO:
                model_now[key] = model
    base = estimated_aqi(observed)
    if base is None or not base[0] or not any(SCALED[k] in aqi.PM for k in model_now):
        return []
    # A city's AQI is the mean of its stations' AQIs, which is not quite the AQI of its mean air.
    city_factor = city_aqi / base[0]
    held = {p: observed[p] for p in observed if p in HELD}

    by_day: dict[date, list[int]] = {}
    for i, t in enumerate(times):
        if t.date() >= now.date():
            by_day.setdefault(t.date(), []).append(i)
    days = []
    for d in sorted(by_day)[:MAX_DAYS]:
        conc = {}
        for key, model in model_now.items():
            mean = _mean([hourly[key][i] for i in by_day[d]])
            if mean is not None:
                conc[SCALED[key]] = observed[SCALED[key]] * (mean / model) ** TRUST
        best = estimated_aqi(conc | held) if conc else None
        if best is None:
            continue
        value = best[0] * city_factor
        ahead = (d - now.date()).days
        low, high = SPREAD[min(max(ahead, 1), len(SPREAD)) - 1]
        if ahead == 0:                              # only the rest of today is still unknown
            left = 1 - now.hour / 24
            low, high = 1 - (1 - low) * left, 1 + (high - 1) * left

        def rounded(x: float) -> int:
            return min(aqi.round_half_up(x), aqi.AQI_MAX)
        days.append({
            "date": d, "aqi": rounded(value), "category": aqi.category(rounded(value)), "dominant": best[1],
            "aqi_low": rounded(value * low), "aqi_high": rounded(value * high),
            "concentrations": {p: round(c, 2) for p, c in (conc | held).items()},
        })
    return days
