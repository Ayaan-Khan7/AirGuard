"""City list, daily time series and per-city summary statistics."""
from datetime import date

import pandas as pd
from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.deps import city_name, get_store
from app.schemas.cities import CityList, CitySummary, Pollutant, TimeSeries
from app.services.data_store import DataStore

router = APIRouter(tags=["cities"])

UNITS = {"aqi": "index (0-500)", "CO_8h": "mg/m³"}


def _pct(series: pd.Series) -> dict[str, float]:
    return {str(k): round(100 * v, 1) for k, v in series.value_counts(normalize=True).items()}


@router.get("/cities", response_model=CityList, summary="All cities in the dataset")
def list_cities(store: DataStore = Depends(get_store)):
    d = store.aqi_daily
    g = d.groupby("City")
    cities = [{"name": c, "first_date": g["Date"].min()[c].date(), "last_date": g["Date"].max()[c].date(),
               "n_valid_aqi_days": int(g["valid"].sum()[c])} for c in store.cities]
    return {"count": len(cities), "cities": cities}


@router.get("/cities/{city}/timeseries", response_model=TimeSeries, summary="Daily values for one city")
def timeseries(
    city: str = Depends(city_name),
    start: date | None = Query(None, alias="from", description="First date (YYYY-MM-DD), inclusive"),
    end: date | None = Query(None, alias="to", description="Last date (YYYY-MM-DD), inclusive"),
    pollutant: Pollutant = Query(Pollutant.aqi, description="Which daily series"),
    store: DataStore = Depends(get_store),
):
    if start and end and start > end:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail="'from' must be on or before 'to'.")
    d = store.aqi_daily[store.aqi_daily["City"] == city]
    start = start or d["Date"].min().date()
    end = end or d["Date"].max().date()
    d = d[d["Date"].between(pd.Timestamp(start), pd.Timestamp(end))]
    col = pollutant.value
    values = d[col].astype(float)
    points = [{"date": t.date(), "value": None if pd.isna(v) else round(float(v), 2)}
              for t, v in zip(d["Date"], values)]
    unit = UNITS.get(col, "µg/m³")
    return {"city": city, "pollutant": pollutant, "unit": unit, "start": start, "end": end,
            "n_points": len(points), "points": points}


@router.get("/cities/{city}/summary", response_model=CitySummary, summary="Key statistics for one city")
def summary(city: str = Depends(city_name), store: DataStore = Depends(get_store)):
    d = store.aqi_daily[store.aqi_daily["City"] == city]
    valid = d[d["valid"]]
    monthly = valid.groupby(valid["Date"].dt.month)["aqi"].median()
    hr = next((r for r in store.hidden_risk["by_city"]["data"] if r["City"] == city), None)
    return {
        "city": city,
        "first_date": d["Date"].min().date(), "last_date": d["Date"].max().date(),
        "n_days": len(d), "n_valid_aqi_days": len(valid),
        "mean_aqi": round(float(valid["aqi"].mean()), 1) if len(valid) else None,
        "median_aqi": float(valid["aqi"].median()) if len(valid) else None,
        "category_share_pct": _pct(valid["category"]),
        "dominant_share_pct": _pct(valid["dominant"]),
        "worst_month": ({"month": int(monthly.idxmax()), "median_aqi": float(monthly.max())}
                        if len(monthly) else None),
        "hidden_risk": hr and {k: hr[k] for k in ["n_days", "n_ok_days", "n_hidden", "n_satisfactory_hidden",
                                                  "pct_of_all_days", "pct_of_ok_days", "small_sample"]},
    }
