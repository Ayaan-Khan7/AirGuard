"""/live from CPCB's own data (data.gov.in): city AQI, averaging, stale data and fallback."""
from datetime import datetime, timedelta

import httpx
import pytest

from app.services.live import IST

API = "/api/v1"

# Bengaluru, 24 Dec 2026 15:00, as published by CPCB. Its dashboard showed 110 for the city.
BENGALURU = {
    "Jigani": {"PM2.5": "52", "PM10": "78", "NO2": "20", "NH3": "2", "SO2": "NA", "CO": "38", "OZONE": "22"},
    "Hebbal": {"PM2.5": "97", "PM10": "106", "NO2": "39", "NH3": "NA", "SO2": "37", "CO": "5", "OZONE": "134"},
    "Jayanagar 5th Block": {"PM2.5": "156", "PM10": "108", "NO2": "22", "NH3": "3", "SO2": "16", "CO": "31", "OZONE": "42"},
    "Hombegowda Nagar": {"PM2.5": "72", "PM10": "105", "NO2": "25", "NH3": "4", "SO2": "14", "CO": "18", "OZONE": "96"},
    "Shivapura_Peenya": {"PM2.5": "73", "PM10": "109", "NO2": "30", "NH3": "3", "SO2": "5", "CO": "NA", "OZONE": "25"},
    "City Railway Station": {"PM2.5": "NA", "PM10": "100", "NO2": "39", "NH3": "NA", "SO2": "15", "CO": "101", "OZONE": "NA"},
    "Silk Board": {"PM2.5": "84", "PM10": "113", "NO2": "43", "NH3": "4", "SO2": "16", "CO": "28", "OZONE": "76"},
    "Bapuji Nagar": {"PM2.5": "58", "PM10": "87", "NO2": "26", "NH3": "2", "SO2": "23", "CO": "22", "OZONE": "37"},
}


def rows(stations: dict, hours_old: float = 0.5) -> list[dict]:
    when = (datetime.now(IST) - timedelta(hours=hours_old)).strftime("%d-%m-%Y %H:%M:%S")
    return [{"city": "Bengaluru", "station": name, "last_update": when, "pollutant_id": p,
             "min_value": v, "max_value": v, "avg_value": v}
            for name, values in stations.items() for p, v in values.items()]


def reply(records: list[dict]):
    """data.gov.in's behaviour: honours limit and offset, reports the total."""
    def handler(request: httpx.Request) -> httpx.Response:
        q = request.url.params
        start = int(q["offset"])
        return httpx.Response(200, json={"total": len(records), "records": records[start:start + int(q["limit"])]})
    return handler


@pytest.fixture
def cpcb_client(make_client):
    return make_client(data_gov_api_key="SECRET-KEY")


def test_city_aqi_matches_cpcb_dashboard(cpcb_client, network):
    network.cpcb = reply(rows(BENGALURU))
    body = cpcb_client.get(f"{API}/live/bengaluru").json()
    assert body["provider"] == "cpcb" and body["basis"] == "city_24h"
    assert body["cpcb"]["aqi"] == 110 and body["cpcb"]["category"] == "Moderate" and body["cpcb"]["valid"] is True
    assert len(body["stations"]) == 8
    assert "8 CPCB station" in body["caveats"][0]
    assert not any("waqi" in u for u in network.calls)
    assert "filters%5Bcity%5D=Bengaluru" in network.calls[0]


def test_stations_without_a_valid_aqi_are_left_out(cpcb_client, network):
    network.cpcb = reply(rows({
        "Good station": {"PM2.5": "100", "PM10": "60", "OZONE": "20"},
        "Other station": {"PM2.5": "201", "PM10": "60", "OZONE": "NA", "NO2": "10"},
        "Too few": {"PM2.5": "400", "PM10": "NA", "OZONE": "20"},
        "No particles": {"CO": "400", "NO2": "20", "OZONE": "20"},
    }))
    body = cpcb_client.get(f"{API}/live/Delhi").json()
    assert body["cpcb"]["aqi"] == 151                      # (100 + 201) / 2 = 150.5, rounded up
    assert body["stations"] == ["Good station", "Other station"]


def test_all_pages_are_read(cpcb_client, network, monkeypatch):
    monkeypatch.setattr("app.services.live.CPCB_PAGE", 10)
    network.cpcb = reply(rows(BENGALURU))
    assert cpcb_client.get(f"{API}/live/Bengaluru").json()["cpcb"]["aqi"] == 110
    assert len(network.calls) == 6                         # 56 rows


@pytest.mark.parametrize("cpcb", [
    reply([]),
    reply(rows(BENGALURU, hours_old=9)),
    lambda req: httpx.Response(429, json={"error": "Rate limit exceeded"}),
    lambda req: httpx.Response(200, json={"error": "unexpected"}),
    lambda req: httpx.Response(200, text="<html>down</html>"),
])
def test_falls_back_to_waqi(cpcb_client, network, cpcb):
    network.cpcb = cpcb
    body = cpcb_client.get(f"{API}/live/Bengaluru").json()
    assert body["provider"] == "waqi" and body["basis"] == "latest_reading"


def test_one_old_station_does_not_count(cpcb_client, network):
    fresh = {"Fresh": {"PM2.5": "100", "PM10": "60", "OZONE": "20"}}
    old = {"Old": {"PM2.5": "400", "PM10": "60", "OZONE": "20"}}
    network.cpcb = reply(rows(fresh) + rows(old, hours_old=9))
    assert cpcb_client.get(f"{API}/live/Bengaluru").json()["cpcb"]["aqi"] == 100


def test_key_never_reaches_responses_or_logs(make_client, network, capsys):
    client = make_client(data_gov_api_key="SECRET-KEY")        # created here so its logs are captured
    network.cpcb = reply(rows(BENGALURU))
    ok = client.get(f"{API}/live/Bengaluru").text
    network.cpcb = network.waqi = lambda req: httpx.Response(500)
    network.openaq_locations = lambda req: httpx.Response(500)
    r = client.get(f"{API}/live/Delhi")
    assert r.status_code == 502 and r.json()["detail"]["errors"][0] == "cpcb: HTTP 500"
    logs = capsys.readouterr().out
    assert "live provider failed" in logs and "SECRET-KEY" not in ok + r.text + logs
