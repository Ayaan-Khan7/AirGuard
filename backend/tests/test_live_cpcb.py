"""/live from CPCB's own data (its public feed): city AQI, averaging, stale data and fallback."""
from datetime import datetime, timedelta

import httpx
import pytest

from app.services.live import IST
from tests.conftest import CPCB_FEED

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


def city_xml(stations: dict, city="Bengaluru", hours_old: float = 0.5) -> str:
    """Same shape as CPCB's feed (checked against the real one)."""
    when = (datetime.now(IST) - timedelta(hours=hours_old)).strftime("%d-%m-%Y %H:%M:%S")
    body = "".join(
        f'<Station id="{name}" lastupdate="{when}" latitude="12.9" longitude="77.6">'
        + "".join(f'<Pollutant_Index id="{p}" Min="1" Max="500" Avg="{v}" Hourly_sub_index="9"/>' for p, v in values.items())
        + '<Air_Quality_Index Value="1" Predominant_Parameter="PM10"/></Station>'
        for name, values in stations.items())
    return f'<City id="{city}">{body}</City>'


def reply(*cities: str):
    xml = f'<AqIndex><Country id="India"><State id="S">{"".join(cities)}</State></Country></AqIndex>'
    return lambda req: httpx.Response(200, text=xml)


@pytest.fixture
def cpcb_client(make_client):
    return make_client(cpcb_feed_url=CPCB_FEED)


def test_city_aqi_matches_cpcb_dashboard(cpcb_client, network):
    network.cpcb = reply(city_xml(BENGALURU))
    body = cpcb_client.get(f"{API}/live/bengaluru").json()
    assert body["provider"] == "cpcb" and body["basis"] == "city_24h"
    assert body["cpcb"]["aqi"] == 110 and body["cpcb"]["category"] == "Moderate" and body["cpcb"]["valid"] is True
    assert len(body["stations"]) == 8
    assert "8 CPCB station" in body["caveats"][0]
    assert not any("waqi" in u for u in network.calls)


def test_stations_without_a_valid_aqi_are_left_out(cpcb_client, network):
    network.cpcb = reply(city_xml({
        "Good station": {"PM2.5": "100", "PM10": "60", "OZONE": "20"},
        "Other station": {"PM2.5": "201", "PM10": "60", "OZONE": "NA", "NO2": "10"},
        "Too few": {"PM2.5": "400", "PM10": "NA", "OZONE": "20"},
        "No particles": {"CO": "400", "NO2": "20", "OZONE": "20"},
    }, "Delhi"))
    body = cpcb_client.get(f"{API}/live/Delhi").json()
    assert body["cpcb"]["aqi"] == 151                      # (100 + 201) / 2 = 150.5, rounded up
    assert body["stations"] == ["Good station", "Other station"]


def test_only_the_requested_city_is_used(cpcb_client, network):
    other = {"X": {"PM2.5": "400", "PM10": "60", "OZONE": "20"}}
    network.cpcb = reply(city_xml(other, "Delhi"), city_xml(BENGALURU))
    assert cpcb_client.get(f"{API}/live/Bengaluru").json()["cpcb"]["aqi"] == 110
    assert cpcb_client.get(f"{API}/live/Delhi").json()["cpcb"]["aqi"] == 400


@pytest.mark.parametrize("cpcb", [
    reply(),
    reply(city_xml({"Too few": {"PM2.5": "90"}})),
    reply(city_xml(BENGALURU, hours_old=9)),
    lambda req: httpx.Response(502, json={"error": "CPCB feed unavailable"}),
    lambda req: httpx.Response(200, text="<!doctype html><p>down"),
])
def test_falls_back_to_waqi(cpcb_client, network, cpcb):
    network.cpcb = cpcb
    body = cpcb_client.get(f"{API}/live/Bengaluru").json()
    assert body["provider"] == "waqi" and body["basis"] == "latest_reading"


def test_one_old_station_does_not_count(cpcb_client, network):
    fresh = {"Fresh": {"PM2.5": "100", "PM10": "60", "OZONE": "20"}}
    old = {"Old": {"PM2.5": "400", "PM10": "60", "OZONE": "20"}}
    network.cpcb = reply(city_xml(fresh), city_xml(old, hours_old=9))
    assert cpcb_client.get(f"{API}/live/Bengaluru").json()["cpcb"]["aqi"] == 100


def test_works_without_any_api_key(make_client, network):
    network.cpcb = reply(city_xml(BENGALURU))
    client = make_client(cpcb_feed_url=CPCB_FEED, waqi_token="", openaq_api_key="")
    assert client.get(f"{API}/health").json()["live_providers_enabled"] == ["cpcb"]
    assert client.get(f"{API}/live/Bengaluru").json()["provider"] == "cpcb"
