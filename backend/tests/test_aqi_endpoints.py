"""/aqi/calculate and /forecast."""
API = "/api/v1"
EXAMPLE = {"PM2.5": 85, "PM10": 160, "NO2": 45, "CO": 1.4, "O3": 60}


def test_calculate_matches_cpcb_calculator(client):
    r = client.post(f"{API}/aqi/calculate", json=EXAMPLE)
    assert r.status_code == 200
    body = r.json()
    assert (body["aqi"], body["category"], body["dominant"], body["valid"]) == (183, "Moderate", "PM2.5", True)
    rounded = {s["pollutant"]: s["sub_index_rounded"] for s in body["sub_indices"]}
    assert rounded == {"PM2.5": 183, "PM10": 140, "NO2": 56, "CO": 67, "O3": 60}
    assert body["hidden_risk"]["flag"] is False         # only PM is near/above its limit


def test_calculate_flags_hidden_risk(client):
    body = client.post(f"{API}/aqi/calculate", json={"PM2.5": 85, "O3": 85, "NO2": 10}).json()
    assert body["category"] == "Moderate"
    assert body["hidden_risk"]["flag"] is True
    assert body["hidden_risk"]["groups_near_limit"] == ["PM", "O3"]


def test_calculate_insufficient_data_is_valid_false_not_error(client):
    body = client.post(f"{API}/aqi/calculate", json={"NO2": 50, "SO2": 40, "O3": 30}).json()
    assert body["valid"] is False and body["aqi"] is None
    assert body["reason"] == "needs PM2.5 or PM10"


def test_calculate_rejects_bad_input(client):
    url = f"{API}/aqi/calculate"
    assert client.post(url, json={"PM2.5": -5, "NO2": 10, "SO2": 10}).status_code == 422   # negative
    assert client.post(url, json={"PM2.5": 50, "NOx": 10}).status_code == 422             # unknown field
    assert client.post(url, json={"PM2.5": "lots"}).status_code == 422                    # not a number
    assert client.post(url, json={"PM2.5": 99999}).status_code == 422                     # absurd value
    assert client.post(url, json={}).status_code == 422                                    # nothing given


def test_forecast_default_uses_persistence(client):
    r = client.get(f"{API}/forecast/delhi")
    assert r.status_code == 200
    body = r.json()
    assert body["city"] == "Delhi"
    assert body["forecast"]["method"].startswith("persistence")
    assert body["model"]["beats_persistence"] is False
    assert len(body["model"]["top_drivers"]) == 5
    assert "not for today" in body["note"]


def test_forecast_for_a_past_date_includes_actual(client):
    body = client.get(f"{API}/forecast/Delhi", params={"date": "2019-11-01"}).json()
    assert body["origin_date"] == "2019-11-01" and body["target_date"] == "2019-11-02"
    assert body["actual"]["aqi"] > 0
    # persistence = today's AQI, which is the 2019-11-01 value in the time series
    ts = client.get(f"{API}/cities/Delhi/timeseries", params={"from": "2019-11-01", "to": "2019-11-01"}).json()
    assert body["forecast"]["aqi"] == round(ts["points"][0]["value"])


def test_forecast_errors(client):
    assert client.get(f"{API}/forecast/Atlantis").status_code == 404
    assert client.get(f"{API}/forecast/Delhi", params={"date": "2030-01-01"}).status_code == 422
    # Aizawl's data starts 2020-03-11: no "last week" value on its 3rd day
    r = client.get(f"{API}/forecast/Aizawl", params={"date": "2020-03-13"})
    assert r.status_code == 422 and "last week" in r.json()["detail"]
