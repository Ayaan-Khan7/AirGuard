"""/live/{city}/stations: each CPCB station's own AQI and position."""
import pytest

from tests.test_live_cpcb import API, cpcb_client, reply, rows  # noqa: F401  (fixture)


def placed(records, places):
    return [r | dict(zip(("latitude", "longitude"), places.get(r["station"], ("NA", "NA")))) for r in records]


STATIONS = {"North, Delhi - DPCC": {"PM2.5": 180, "PM10": 90, "NO2": 40}, "South, Delhi - CPCB": {"PM2.5": 300, "PM10": 461, "NO2": 40},
            "Few, Delhi - DPCC": {"PM2.5": 499}}
PLACES = {"North, Delhi - DPCC": ("28.70", "77.10"), "South, Delhi - CPCB": ("0", "0")}


def test_each_station_has_its_own_aqi_and_position(cpcb_client, network):  # noqa: F811
    network.cpcb = reply(placed(rows(STATIONS), PLACES))
    body = cpcb_client.get(f"{API}/live/delhi/stations").json()
    assert body["city"] == "Delhi" and body["provider"] == "cpcb"
    north, south = body["stations"]                       # "Few" has too few pollutants for an AQI
    assert (north["aqi"], north["category"], north["dominant"]) == (180, "Moderate", "PM2.5")
    assert (north["latitude"], north["longitude"]) == (28.70, 77.10)
    assert (south["aqi"], south["category"], south["dominant"]) == (461, "Severe", "PM10")
    assert south["latitude"] is None                      # 0,0 is not a real position
    pm25 = next(s for s in north["sub_indices"] if s["pollutant"] == "PM2.5")
    assert pm25["sub_index_rounded"] == 180 and pm25["concentration"] == pytest.approx(84, abs=1)
    # The city's AQI is the mean of the same stations, from the same single provider call.
    assert body["city_aqi"] == cpcb_client.get(f"{API}/live/Delhi").json()["cpcb"]["aqi"] == 321
    assert len(network.calls) == 1


def test_no_stations_from_a_backup_source(client, network):
    r = client.get(f"{API}/live/Delhi/stations")          # WAQI answers
    assert r.status_code == 503 and "CPCB" in r.json()["detail"]


def test_unknown_city_is_404(client):
    assert client.get(f"{API}/live/Atlantis/stations").status_code == 404
