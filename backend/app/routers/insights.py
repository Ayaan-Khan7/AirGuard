"""Hidden-risk results (Part 4) and natural experiments (Part 3), served as exported."""
from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.deps import get_store
from app.schemas.insights import EventPayload, HiddenRiskMatrix, HiddenRiskResponse, Season
from app.services.data_store import DataStore

router = APIRouter(tags=["insights"])

STAT_KEYS = ["n_days", "n_ok_days", "n_hidden", "n_satisfactory_hidden",
             "pct_of_all_days", "pct_of_ok_days", "small_sample"]


@router.get("/hidden-risk", response_model=HiddenRiskResponse,
            summary="Share of Satisfactory/Moderate days with 2+ pollutant groups near their limits")
def hidden_risk(
    city: str | None = Query(None, description="Optional city (case-insensitive)"),
    season: Season | None = Query(None, description="Optional season"),
    store: DataStore = Depends(get_store),
):
    hr = store.hidden_risk
    if city is not None:
        resolved = store.resolve_city(city)
        if resolved is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail=f"Unknown city {city!r}. See /api/v1/cities.")
        city = resolved

    if city and season:
        scope, rows = "city+season", [r for r in hr["by_city_season"]["data"]
                                      if r["City"] == city and r["season"] == season.value]
    elif city:
        scope, rows = "city", [r for r in hr["by_city"]["data"] if r["City"] == city]
    elif season:
        scope, rows = "season", [r for r in hr["by_season"]["data"] if r["season"] == season.value]
    else:
        scope, rows = "overall", hr["summary"]["data"]["overall"]
    if not rows:
        # e.g. a city with no complete days in that season
        raise HTTPException(status.HTTP_404_NOT_FOUND,
                            detail=f"No hidden-risk data for city={city!r}, season={season and season.value!r}.")

    combos = hr["combinations"]["data"]
    top = ([c for c in combos["by_city"] if c["City"] == city] if city else combos["overall"])[:5]
    return {
        "scope": scope, "city": city, "season": season,
        "stats": {k: rows[0][k] for k in STAT_KEYS},
        "top_combinations": [{k: c[k] for k in ["near_combo", "n_days", "pct_of_hidden_days"]} for c in top],
        "definition": hr["summary"]["meta"]["definition"],
    }


@router.get("/hidden-risk/matrix", response_model=HiddenRiskMatrix,
            summary="Every city x season cell in one call (for a heatmap)")
def hidden_risk_matrix(store: DataStore = Depends(get_store)):
    """Added in Part 7: a heatmap needs all 26 x 4 cells, which would otherwise take 104 calls."""
    rows = store.hidden_risk["by_city_season"]["data"]
    return {
        "seasons": list(Season),
        "cities": sorted({r["City"] for r in rows}),
        "cells": [{"city": r["City"], "season": r["season"], "pct_of_ok_days": r["pct_of_ok_days"],
                   "n_ok_days": r["n_ok_days"], "small_sample": r["small_sample"]} for r in rows],
        "definition": store.hidden_risk["summary"]["meta"]["definition"],
    }


@router.get("/events/lockdown", response_model=EventPayload, summary="COVID-19 lockdown vs 2018-19")
def lockdown(store: DataStore = Depends(get_store)):
    return store.eda["lockdown"]


@router.get("/events/diwali", response_model=EventPayload, summary="Diwali week vs surrounding weeks")
def diwali(store: DataStore = Depends(get_store)):
    return store.eda["diwali"]
