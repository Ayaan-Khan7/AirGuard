"""/health, /cities, /timeseries, /summary, /hidden-risk, /events."""
API = "/api/v1"


def test_health(client):
    r = client.get(f"{API}/health")
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "ok" and body["cities"] == 26
    assert body["model"]["beats_persistence"] is False
    assert body["live_providers_enabled"] == ["waqi", "openaq"]
    assert "test-waqi" not in r.text and "test-openaq" not in r.text     # never leak keys
    assert r.headers["X-Request-ID"]


def test_cities(client):
    body = client.get(f"{API}/cities").json()
    assert body["count"] == 26
    delhi = next(c for c in body["cities"] if c["name"] == "Delhi")
    assert delhi["first_date"] == "2015-01-01" and delhi["last_date"] == "2020-07-01"


def test_timeseries_default_is_full_aqi_series(client):
    body = client.get(f"{API}/cities/Delhi/timeseries").json()
    assert body["pollutant"] == "aqi" and body["n_points"] == 2009
    assert body["start"] == "2015-01-01" and body["end"] == "2020-07-01"


def test_timeseries_filters_and_case_insensitive_city(client):
    r = client.get(f"{API}/cities/dELHi/timeseries", params={"from": "2019-01-01", "to": "2019-01-31",
                                                            "pollutant": "PM2.5"})
    assert r.status_code == 200
    body = r.json()
    assert body["city"] == "Delhi" and body["n_points"] == 31 and body["unit"] == "µg/m³"
    assert body["points"][0]["date"] == "2019-01-01"


def test_timeseries_errors(client):
    assert client.get(f"{API}/cities/Atlantis/timeseries").status_code == 404
    assert client.get(f"{API}/cities/Delhi/timeseries", params={"pollutant": "NOx"}).status_code == 422
    assert client.get(f"{API}/cities/Delhi/timeseries", params={"from": "not-a-date"}).status_code == 422
    r = client.get(f"{API}/cities/Delhi/timeseries", params={"from": "2020-02-01", "to": "2020-01-01"})
    assert r.status_code == 422 and "on or before" in r.json()["detail"]


def test_summary(client):
    body = client.get(f"{API}/cities/Jaipur/summary").json()
    assert body["city"] == "Jaipur"
    assert abs(sum(body["category_share_pct"].values()) - 100) < 0.5
    assert body["hidden_risk"]["pct_of_ok_days"] == 43.7          # matches Part 4 report
    assert 1 <= body["worst_month"]["month"] <= 12
    assert client.get(f"{API}/cities/Atlantis/summary").status_code == 404


def test_hidden_risk_scopes(client):
    overall = client.get(f"{API}/hidden-risk").json()
    assert overall["scope"] == "overall" and overall["stats"]["pct_of_ok_days"] == 28.1
    assert overall["definition"]["near_threshold_subindex"] == 80
    city = client.get(f"{API}/hidden-risk", params={"city": "bengaluru"}).json()
    assert city["scope"] == "city" and city["city"] == "Bengaluru"
    assert city["top_combinations"][0]["near_combo"] == "PM+O3"
    season = client.get(f"{API}/hidden-risk", params={"season": "Winter"}).json()
    assert season["scope"] == "season" and season["stats"]["pct_of_ok_days"] == 38.9
    both = client.get(f"{API}/hidden-risk", params={"city": "Delhi", "season": "Monsoon"})
    assert both.status_code == 200 and both.json()["scope"] == "city+season"


def test_hidden_risk_errors(client):
    assert client.get(f"{API}/hidden-risk", params={"season": "Spring"}).status_code == 422
    assert client.get(f"{API}/hidden-risk", params={"city": "Atlantis"}).status_code == 404


def test_hidden_risk_matrix(client):
    body = client.get(f"{API}/hidden-risk/matrix").json()
    assert body["seasons"] == ["Winter", "Pre-monsoon", "Monsoon", "Post-monsoon"]
    cell = next(c for c in body["cells"] if c["city"] == "Delhi" and c["season"] == "Monsoon")
    single = client.get(f"{API}/hidden-risk", params={"city": "Delhi", "season": "Monsoon"}).json()
    assert cell["pct_of_ok_days"] == single["stats"]["pct_of_ok_days"]     # same numbers both ways


def test_events(client):
    lock = client.get(f"{API}/events/lockdown").json()
    assert lock["meta"]["lockdown_window"] == ["03-25", "05-31"]
    pm = next(r for r in lock["data"]["summary"] if r["pollutant"] == "PM2.5")
    assert pm["median_adjusted_change_pct"] == -24.3
    diwali = client.get(f"{API}/events/diwali").json()
    assert "placebo" in diwali["data"] and diwali["meta"]["diwali_dates"]["2019"] == "2019-10-27"


def test_cors_allows_configured_origin_only(make_client):
    c = make_client(cors_origins="http://localhost:5173")
    ok = c.options(f"{API}/health", headers={"Origin": "http://localhost:5173",
                                             "Access-Control-Request-Method": "GET"})
    assert ok.headers.get("access-control-allow-origin") == "http://localhost:5173"
    bad = c.options(f"{API}/health", headers={"Origin": "https://evil.example",
                                              "Access-Control-Request-Method": "GET"})
    assert "access-control-allow-origin" not in bad.headers


def test_cors_production_origin_with_trailing_slash(make_client):
    # A common copy-paste mistake: the dashboard URL ends with "/".
    c = make_client(cors_origins="https://aqi-insight.vercel.app/")
    r = c.get(f"{API}/health", headers={"Origin": "https://aqi-insight.vercel.app"})
    assert r.headers.get("access-control-allow-origin") == "https://aqi-insight.vercel.app"
    # Vercel preview deployments have other URLs and are NOT allowed.
    preview = c.get(f"{API}/health", headers={"Origin": "https://aqi-insight-git-dev-me.vercel.app"})
    assert "access-control-allow-origin" not in preview.headers


def test_cors_wildcard_rejected():
    import pytest
    from pydantic import ValidationError
    from app.config import Settings
    with pytest.raises(ValidationError, match="not allowed"):
        Settings(_env_file=None, cors_origins="*")
