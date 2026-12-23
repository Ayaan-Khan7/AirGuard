"""/live/{city}/forecast: WAQI's daily forecast turned into estimated CPCB AQI."""
from datetime import date, datetime, timedelta

import httpx
import pytest

import aqi
from app.services.live import IST, forecast_days
from app.services.units import epa_index_to_concentration
from tests.conftest import waqi_ok

API = "/api/v1"


def day(offset: int) -> str:
    return (datetime.now(IST).date() + timedelta(days=offset)).isoformat()


def waqi_with_forecast():
    body = waqi_ok()
    body["data"]["forecast"] = {"daily": {
        "pm25": [{"day": day(d), "avg": 150 + 10 * d, "min": 100, "max": 180} for d in (-1, 0, 1, 2)],
        "pm10": [{"day": day(d), "avg": 90, "min": 60, "max": 120} for d in (-1, 0, 1, 2)],
        "o3":   [{"day": "2025-04-05", "avg": 1, "min": 1, "max": 1}],      # stale entry, as WAQI sometimes sends
        "uvi":  [{"day": day(0), "avg": 1, "min": 0, "max": 3}],
    }}
    return body


def test_forecast_lists_today_onwards_with_cpcb_estimates(client, network):
    network.waqi = lambda req: httpx.Response(200, json=waqi_with_forecast())
    r = client.get(f"{API}/live/Delhi/forecast")
    assert r.status_code == 200
    body = r.json()
    assert body["provider"] == "waqi" and body["station"] == "Delhi station"
    assert [d["date"] for d in body["days"]] == [day(0), day(1), day(2)]        # yesterday dropped
    first = body["days"][0]
    # Today: PM2.5 EPA index 150 -> 55.4 µg/m³ -> CPCB ~92; PM10 EPA 90 -> ~134 µg/m³ -> CPCB ~123.
    # The estimate is the higher one, so PM10 sets it.
    pm25 = aqi.sub_index("PM2.5", epa_index_to_concentration("pm25", 150))
    pm10 = aqi.sub_index("PM10", epa_index_to_concentration("pm10", 90))
    expected = aqi.round_half_up(max(pm25, pm10))
    assert first["aqi"] == expected and first["dominant"] == "PM10"
    assert first["category"] == aqi.category(expected)
    assert first["aqi_low"] <= first["aqi"] <= first["aqi_high"]
    assert "O3" not in first["concentrations"]                                  # stale O3 ignored
    assert any("estimate" in c for c in body["caveats"])


def test_forecast_shares_the_cached_waqi_feed_with_live(client, network):
    network.waqi = lambda req: httpx.Response(200, json=waqi_with_forecast())
    client.get(f"{API}/live/Delhi")
    client.get(f"{API}/live/Delhi/forecast")
    assert len([u for u in network.calls if "waqi" in u]) == 1


def test_old_forecast_does_not_show_past_days(client, network):
    body = waqi_with_forecast()
    body["data"]["time"]["iso"] = (datetime.now(IST) - timedelta(days=3)).isoformat()
    body["data"]["forecast"]["daily"]["pm25"] += [{"day": day(-3), "avg": 90, "min": 80, "max": 99}]
    network.waqi = lambda req: httpx.Response(200, json=body)
    assert client.get(f"{API}/live/Delhi/forecast").json()["days"][0]["date"] == day(0)


def test_forecast_without_waqi_token_is_503(make_client):
    c = make_client(waqi_token="")
    r = c.get(f"{API}/live/Delhi/forecast")
    assert r.status_code == 503 and "WAQI_TOKEN" in r.json()["detail"]


def test_forecast_when_waqi_has_none_is_503(client, network):
    r = client.get(f"{API}/live/Delhi/forecast")            # default canned feed has no forecast
    assert r.status_code == 503 and "no forecast" in r.json()["detail"]


def test_forecast_waqi_error_is_503(client, network):
    network.waqi = lambda req: httpx.Response(500)
    assert client.get(f"{API}/live/Delhi/forecast").status_code == 503


def test_forecast_unknown_city_is_404(client):
    assert client.get(f"{API}/live/Atlantis/forecast").status_code == 404


@pytest.mark.parametrize("daily", [{}, {"pm25": [{"day": "not-a-date", "avg": 50}]}, {"o3": [{"day": "2030-01-01", "avg": 40}]}])
def test_forecast_days_skips_unusable_input(daily):
    # No particle forecast -> nothing meaningful to show.
    assert forecast_days(daily, today=date(2030, 1, 1)) == []
