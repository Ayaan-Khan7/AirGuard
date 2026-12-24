"""/live with mocked providers: success, conversion, fallback, cache, rate limit, errors."""
import asyncio
from datetime import datetime, timedelta, timezone

import httpx
import pytest

from app.config import Settings
from app.services.cache import RateLimiter, TTLCache
from app.services.live import LiveService
from app.services.units import epa_index_to_concentration, to_cpcb_units
from tests.conftest import waqi_ok

API = "/api/v1"


def test_live_waqi_success_recomputes_cpcb_aqi(client, network):
    r = client.get(f"{API}/live/Delhi")
    assert r.status_code == 200
    body = r.json()
    assert body["provider"] == "waqi" and body["cached"] is False
    # WAQI pm25 index 104 -> EPA band 101-150 (35.5-55.4) -> 35.5 + 3 * 19.9/49
    assert body["concentrations"]["PM2.5"] == pytest.approx(35.5 + 3 * 19.9 / 49, abs=1e-3)
    assert body["provider_aqi"] == {"value": 104, "scale": "US EPA", "dominant": "pm25"}
    assert body["cpcb"]["valid"] is True and body["cpcb"]["aqi"] is not None
    assert body["measured_at"] and body["fetched_at"]
    assert any("Indicative" in c for c in body["caveats"])
    assert len([u for u in network.calls if "waqi" in u]) == 1


def test_live_second_call_is_served_from_cache(client, network):
    client.get(f"{API}/live/Delhi")
    second = client.get(f"{API}/live/delhi").json()        # same city, different case
    assert second["cached"] is True and 0 < second["cache_expires_in_seconds"] <= 1800
    assert len(network.calls) == 1                         # no new provider call


def test_live_falls_back_to_openaq(client, network):
    network.waqi = lambda req: httpx.Response(200, json={"status": "error", "data": "Unknown station"})
    body = client.get(f"{API}/live/Delhi").json()
    assert body["provider"] == "openaq"
    assert body["stations"] == ["Anand Vihar, Delhi - DPCC"]      # Mumbai station not matched
    assert body["concentrations"]["PM2.5"] == 120.0
    assert body["concentrations"]["NO2"] == pytest.approx(50 * 46.0055 / 24.45, abs=1e-3)   # ppb -> µg/m³
    assert body["provider_aqi"] is None


def test_live_stale_waqi_data_triggers_fallback(client, network):
    old = (datetime.now(timezone.utc) - timedelta(hours=12)).isoformat()
    network.waqi = lambda req: httpx.Response(200, json=waqi_ok(time_iso=old))
    assert client.get(f"{API}/live/Delhi").json()["provider"] == "openaq"


def test_live_all_providers_fail_is_502(client, network):
    network.waqi = lambda req: httpx.Response(500)
    network.openaq_locations = lambda req: httpx.Response(429)
    r = client.get(f"{API}/live/Delhi")
    assert r.status_code == 502
    assert len(r.json()["detail"]["errors"]) == 2


def test_live_without_keys_is_503(make_client):
    c = make_client(waqi_token="", openaq_api_key="")
    r = c.get(f"{API}/live/Delhi")
    assert r.status_code == 503 and "not configured" in r.json()["detail"]


def test_live_unknown_city_is_404(client):
    assert client.get(f"{API}/live/Atlantis").status_code == 404


def test_live_rate_limit_returns_429_with_retry_after(make_client):
    c = make_client(live_rate_limit_requests=2, live_rate_limit_window_seconds=60)
    assert c.get(f"{API}/live/Delhi").status_code == 200
    assert c.get(f"{API}/live/Delhi").status_code == 200
    r = c.get(f"{API}/live/Delhi")
    assert r.status_code == 429 and int(r.headers["Retry-After"]) > 0


def test_faked_forwarded_for_does_not_bypass_the_rate_limit(make_client):
    c = make_client(live_rate_limit_requests=2, trust_proxy_headers=True)
    codes = [c.get(f"{API}/live/Delhi", headers={"CF-Connecting-IP": "1.2.3.4", "X-Forwarded-For": f"9.9.9.{i}"}).status_code
             for i in range(3)]
    assert codes == [200, 200, 429]
    assert c.get(f"{API}/live/Delhi", headers={"CF-Connecting-IP": "5.6.7.8"}).status_code == 200


def test_cache_setting_outside_15_to_30_minutes_is_rejected():
    from pydantic import ValidationError
    with pytest.raises(ValidationError):
        Settings(_env_file=None, live_cache_seconds=60)


def test_waqi_token_never_reaches_responses_or_logs(make_client, network, capsys):
    c = make_client(waqi_token="SECRET-TOKEN", openaq_api_key="")
    ok = c.get(f"{API}/live/Delhi").text
    network.waqi = lambda req: httpx.Response(500)
    failed = c.get(f"{API}/live/Mumbai")
    forecast = c.get(f"{API}/live/Chennai/forecast")
    assert failed.status_code == 502 and forecast.status_code == 503
    assert failed.json()["detail"]["errors"] == ["waqi: HTTP 500"]
    logs = capsys.readouterr().out
    assert "live fetched" in logs                          # logging is on, so the next check means something
    assert "SECRET-TOKEN" not in ok + failed.text + forecast.text + logs


@pytest.mark.parametrize("index", [500, 501, 900])
def test_extreme_pm25_stays_severe(client, network, index):
    body = waqi_ok()
    body["data"]["iaqi"]["pm25"]["v"] = index
    network.waqi = lambda req: httpx.Response(200, json=body)
    cpcb = client.get(f"{API}/live/Delhi").json()["cpcb"]
    assert cpcb["category"] == "Severe" and cpcb["dominant"] == "PM2.5"


def test_outage_does_not_repeat_provider_calls(client, network):
    network.waqi = lambda req: httpx.Response(500)
    network.openaq_locations = lambda req: httpx.Response(500)
    assert {client.get(f"{API}/live/Delhi").status_code for _ in range(5)} == {502}
    client.get(f"{API}/live/Delhi/forecast")
    assert len(network.calls) == 2                         # one per provider


def test_simultaneous_requests_share_one_waqi_call():
    calls = []

    async def slow_waqi(request):
        calls.append(request)
        await asyncio.sleep(0.02)
        body = waqi_ok()
        body["data"]["forecast"] = {"daily": {"pm25": [{"day": "2099-01-01", "avg": 90, "min": 80, "max": 100}]}}
        return httpx.Response(200, json=body)

    async def load_page():
        async with httpx.AsyncClient(transport=httpx.MockTransport(slow_waqi)) as http:
            service = LiveService(Settings(_env_file=None, cpcb_feed_url="", waqi_token="x"), http)
            await asyncio.gather(service.get("Delhi"), service.get("Delhi"), service.forecast("Delhi"))

    asyncio.run(load_page())
    assert len(calls) == 1


def test_too_few_waqi_pollutants_tries_openaq(client, network):
    body = waqi_ok()
    body["data"]["iaqi"] = {"pm25": {"v": 104}}
    network.waqi = lambda req: httpx.Response(200, json=body)
    assert client.get(f"{API}/live/Delhi").json()["provider"] == "openaq"
    # Mumbai's OpenAQ station has no readings, so the partial WAQI reading is still shown.
    partial = client.get(f"{API}/live/Mumbai").json()
    assert partial["provider"] == "waqi" and partial["cpcb"]["valid"] is False


# ---------------------------------------------------------------- building blocks --
def test_epa_inverse_boundaries():
    assert epa_index_to_concentration("pm25", 50) == pytest.approx(12.0)
    assert epa_index_to_concentration("pm25", 51) == pytest.approx(12.1)    # next band starts
    assert epa_index_to_concentration("pm25", 50.5) == pytest.approx(12.0)  # in the 1-point hole
    assert epa_index_to_concentration("pm25", 0) == 0
    assert epa_index_to_concentration("o3", 350) == 0.374                   # above the table: capped, not dropped
    assert epa_index_to_concentration("pm25", 700) == 500.4
    assert epa_index_to_concentration("pm25", -1) is None
    assert epa_index_to_concentration("xyz", 10) is None


@pytest.mark.parametrize("pollutant, conc, index", [
    # Rows of the conversion table printed on aqicn.org/calculator (PM2.5 µg/m³ -> index).
    ("pm25", 20, 67), ("pm25", 55, 149), ("pm25", 100, 173), ("pm25", 149, 199), ("pm25", 199, 249),
    # Band edges from the same calculator.
    ("pm25", 350.5, 401), ("pm10", 505, 401), ("o3", 0.060, 51), ("o3", 0.076, 101), ("o3", 0.116, 201),
    ("no2", 101, 101), ("so2", 76, 101), ("co", 9.5, 101),
])
def test_conversion_matches_the_table_waqi_uses(pollutant, conc, index):
    """WAQI is still on older EPA tables; using the 2024 ones understates PM2.5."""
    # The index is rounded, so allow the concentration one index step either way.
    low, high = (epa_index_to_concentration(pollutant, index + d) for d in (-1, 1))
    assert low <= conc <= high


def test_delhi_reading_of_24_december_2026(client, network):
    """Index 381 is about 331 µg/m³ to WAQI. The 2024 table gave 266, and an AQI of 412."""
    body = waqi_ok()
    body["data"]["iaqi"]["pm25"]["v"] = 381
    network.waqi = lambda req: httpx.Response(200, json=body)
    live = client.get(f"{API}/live/Delhi").json()
    assert live["concentrations"]["PM2.5"] == pytest.approx(331.2, abs=0.1)
    assert live["cpcb"]["aqi"] == 463
    assert any("One monitoring station" in c for c in live["caveats"])


def test_unit_conversions():
    assert to_cpcb_units("no2", 100, "ppb") == pytest.approx(100 * 46.0055 / 24.45)
    assert to_cpcb_units("co", 1, "ppm") == pytest.approx(28.010 / 24.45)   # mg/m³
    assert to_cpcb_units("co", 1500, "µg/m³") == pytest.approx(1.5)
    assert to_cpcb_units("pm25", 40, "µg/m³") == 40
    assert to_cpcb_units("pm25", 40, "furlongs") is None


def test_ttl_cache_expires():
    t = [0.0]
    cache = TTLCache(10, clock=lambda: t[0])
    cache.set("k", "v")
    t[0] = 9.9
    assert cache.get("k") == "v"
    t[0] = 10.0
    assert cache.get("k") is None


def test_rate_limiter_sliding_window():
    t = [0.0]
    rl = RateLimiter(2, 60, clock=lambda: t[0])
    assert rl.hit("a")[0] and rl.hit("a")[0]
    allowed, wait = rl.hit("a")
    assert not allowed and wait == pytest.approx(60)
    assert rl.hit("b")[0]                                  # other clients unaffected
    t[0] = 60.0
    assert rl.hit("a")[0]                                  # window has passed
