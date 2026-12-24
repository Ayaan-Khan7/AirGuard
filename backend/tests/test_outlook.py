"""Coming days: Open-Meteo's forecast scaled to CPCB's reading, with WAQI as the backup."""
from datetime import datetime, timedelta

import httpx
import pytest

import aqi
from app.services import outlook
from app.services.live import IST
from tests.test_live_cpcb import BENGALURU, reply, rows
from tests.test_live_forecast import waqi_with_forecast

API = "/api/v1"
NOW = datetime(2026, 12, 24, 17, 30, tzinfo=IST)
MEASURED = datetime(2026, 12, 24, 17, 0, tzinfo=IST)


def hourly(now: datetime, past: float = 100.0, future: float = 100.0, days: int = 8) -> dict:
    """Every pollutant is `past` up to today's end and `future` from tomorrow on."""
    start = now.replace(tzinfo=None, hour=0, minute=0, second=0, microsecond=0) - timedelta(days=2)
    times = [start + timedelta(hours=h) for h in range(24 * days)]
    values = [past if t.date() <= now.date() else future for t in times]
    return {"time": [t.isoformat(timespec="minutes") for t in times]} | {k: list(values) for k in outlook.SCALED}


def run(model: dict, observed: dict, city_aqi: int | None = None, now=NOW) -> list[dict]:
    city = city_aqi or aqi.round_half_up(outlook.estimated_aqi(observed)[0])
    return outlook.corrected_days(model, observed, city, MEASURED, now)


def test_unchanged_model_repeats_the_current_aqi():
    """If the model expects no change, every day must equal CPCB's AQI, however wrong the model's level is."""
    days = run(hourly(NOW, 100, 100), {"PM2.5": 50, "PM10": 90, "O3": 40}, city_aqi=95)
    assert [d["aqi"] for d in days] == [95] * 5
    assert [d["date"].day for d in days] == [24, 25, 26, 27, 28]


def test_half_of_the_models_change_is_applied_to_the_observed_level():
    days = run(hourly(NOW, 100, 225), {"PM2.5": 40})                 # model x2.25 -> x1.5: CPCB 40 -> 60
    assert days[1]["concentrations"]["PM2.5"] == pytest.approx(60)
    assert days[1]["aqi"] == 100 and days[1]["dominant"] == "PM2.5"


def test_8_hour_pollutants_keep_their_current_level():
    days = run(hourly(NOW, 100, 10), {"PM2.5": 40, "O3": 120})
    assert days[1]["concentrations"]["O3"] == 120 and days[1]["dominant"] == "O3"


def test_range_surrounds_the_estimate_and_widens():
    days = run(hourly(NOW), {"PM2.5": 80})
    widths = [d["aqi_high"] - d["aqi_low"] for d in days]
    assert all(d["aqi_low"] <= d["aqi"] <= d["aqi_high"] <= 500 for d in days)
    assert widths == sorted(widths) and widths[0] < widths[1]


def test_never_above_500():
    assert run(hourly(NOW, 100, 900), {"PM2.5": 200})[1]["aqi"] == 500


def test_days_with_too_few_hours_are_left_out():
    model = hourly(NOW)
    for key in outlook.SCALED:                                       # the model ends at 06:00 on the 27th
        model[key] = [None if t >= "2026-12-27T06:00" else v for t, v in zip(model["time"], model[key])]
    assert [d["date"].day for d in run(model, {"PM2.5": 80})] == [24, 25, 26]


@pytest.mark.parametrize("model, observed", [
    (hourly(NOW, 1000, 1000), {"PM2.5": 20}),                         # 50x off: no guide at all
    (hourly(NOW, 0, 100), {"PM2.5": 20}),
    (hourly(NOW), {"NO2": 50, "O3": 60}),                             # no particle reading
])
def test_nothing_when_it_cannot_be_corrected(model, observed):
    assert outlook.corrected_days(model, observed, 100, MEASURED, NOW) == []


# ---------------------------------------------------------------- through the API --
@pytest.fixture
def client(make_client, network):
    located = [r | {"latitude": "12.97", "longitude": "77.59"} for r in rows(BENGALURU)]
    network.cpcb = reply(located)
    network.waqi = lambda req: httpx.Response(200, json=waqi_with_forecast())
    network.open_meteo = lambda req: httpx.Response(200, json={"hourly": hourly(datetime.now(IST))})
    return make_client(data_gov_api_key="SECRET-KEY")


def test_forecast_uses_open_meteo_and_is_cached(client, network):
    body = client.get(f"{API}/live/Bengaluru/forecast").json()
    assert body["provider"] == "open-meteo" and [d["aqi"] for d in body["days"]] == [110] * 5
    assert "8 CPCB station" in body["station"] and any("not been measured" in c for c in body["caveats"])
    client.get(f"{API}/live/Bengaluru/forecast")
    calls = [u for u in network.calls if "open-meteo" in u]
    assert len(calls) == 1 and "latitude=12.97" in calls[0] and "SECRET" not in calls[0]


@pytest.mark.parametrize("bad", [
    lambda req: httpx.Response(500),
    lambda req: httpx.Response(200, json={"error": True}),
    lambda req: httpx.Response(200, text="<html>"),
])
def test_falls_back_to_waqi_when_open_meteo_fails(client, network, bad):
    network.open_meteo = bad
    assert client.get(f"{API}/live/Bengaluru/forecast").json()["provider"] == "waqi"


def test_model_is_never_shown_without_a_cpcb_reading(client, network):
    network.cpcb = lambda req: httpx.Response(500)
    assert client.get(f"{API}/live/Bengaluru/forecast").json()["provider"] == "waqi"
    assert not any("open-meteo" in u for u in network.calls)
