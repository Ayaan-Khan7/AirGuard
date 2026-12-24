"""
Shared test setup. The app runs on the REAL processed data (data/processed,
models/) but NEVER calls the internet: outgoing HTTP goes through
httpx.MockTransport, which returns canned WAQI/OpenAQ responses.
"""
from datetime import datetime, timezone

import httpx
import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app


def now_iso():
    return datetime.now(timezone.utc).isoformat()


def waqi_ok(city="Delhi", time_iso=None):
    """Same shape as a real WAQI feed response (verified against api.waqi.info)."""
    return {"status": "ok", "data": {
        "aqi": 104, "idx": 1, "dominentpol": "pm25",
        "city": {"geo": [28.6, 77.2], "name": f"{city} station", "url": "", "location": ""},
        "iaqi": {"pm25": {"v": 104}, "pm10": {"v": 80}, "no2": {"v": 11.9}, "o3": {"v": 32.5},
                 "so2": {"v": 6.1}, "co": {"v": 4.6}, "t": {"v": 14}, "h": {"v": 30}},
        "time": {"iso": time_iso or now_iso()},
    }}


def openaq_locations():
    return {"meta": {"found": 2}, "results": [
        {"id": 1, "name": "Anand Vihar, Delhi - DPCC", "locality": "Delhi",
         "datetimeLast": {"utc": now_iso()},
         "sensors": [{"id": 11, "name": "pm25 µg/m³", "parameter": {"id": 2, "name": "pm25", "units": "µg/m³"}},
                     {"id": 12, "name": "no2 ppb", "parameter": {"id": 7, "name": "no2", "units": "ppb"}},
                     {"id": 13, "name": "pm10 µg/m³", "parameter": {"id": 1, "name": "pm10", "units": "µg/m³"}}]},
        {"id": 2, "name": "Colaba, Mumbai - MPCB", "locality": "Mumbai",
         "datetimeLast": {"utc": now_iso()}, "sensors": []},
    ]}


def openaq_latest():
    return {"results": [
        {"datetime": {"utc": now_iso()}, "value": 120.0, "sensorsId": 11, "locationsId": 1},
        {"datetime": {"utc": now_iso()}, "value": 50.0, "sensorsId": 12, "locationsId": 1},
        {"datetime": {"utc": now_iso()}, "value": 200.0, "sensorsId": 13, "locationsId": 1},
    ]}


class FakeNetwork:
    """Routes requests to canned responses and records every call."""

    def __init__(self):
        self.calls: list[str] = []
        self.cpcb = lambda req: httpx.Response(200, json={"total": 0, "records": []})
        self.open_meteo = lambda req: httpx.Response(503)
        self.waqi = lambda req: httpx.Response(200, json=waqi_ok())
        self.openaq_locations = lambda req: httpx.Response(200, json=openaq_locations())
        self.openaq_latest = lambda req: httpx.Response(200, json=openaq_latest())

    def __call__(self, request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        self.calls.append(url)
        if "api.data.gov.in" in url:
            return self.cpcb(request)
        if "open-meteo.com" in url:
            return self.open_meteo(request)
        if "api.waqi.info" in url:
            return self.waqi(request)
        if url.endswith("/latest"):
            return self.openaq_latest(request)
        if "api.openaq.org/v3/locations" in url:
            return self.openaq_locations(request)
        return httpx.Response(404)


@pytest.fixture
def network():
    return FakeNetwork()


@pytest.fixture
def make_client(network):
    """Factory: make_client(**setting_overrides) -> TestClient with mocked network."""
    clients = []

    def _make(**overrides):
        values = {"waqi_token": "test-waqi", "openaq_api_key": "test-openaq"} | overrides
        settings = Settings(_env_file=None, **values)
        http = httpx.AsyncClient(transport=httpx.MockTransport(network))
        client = TestClient(create_app(settings, http_client=http))
        client.__enter__()          # runs the startup (lifespan): loads data and model
        clients.append(client)
        return client

    yield _make
    for c in clients:
        c.__exit__(None, None, None)


@pytest.fixture
def client(make_client):
    return make_client()
