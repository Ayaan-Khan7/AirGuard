"""Schemas for the city list, time series and summary endpoints."""
from datetime import date
from enum import Enum

from pydantic import BaseModel


class City(BaseModel):
    name: str
    first_date: date
    last_date: date
    n_valid_aqi_days: int


class CityList(BaseModel):
    count: int
    cities: list[City]


class Pollutant(str, Enum):
    """Series available per city. CO_8h/O3_8h are the day's highest 8-hour mean."""
    aqi = "aqi"
    pm25 = "PM2.5"
    pm10 = "PM10"
    no2 = "NO2"
    so2 = "SO2"
    co = "CO_8h"
    o3 = "O3_8h"
    nh3 = "NH3"


class Point(BaseModel):
    date: date
    value: float | None


class TimeSeries(BaseModel):
    city: str
    pollutant: Pollutant
    unit: str
    start: date
    end: date
    n_points: int
    points: list[Point]


class HiddenRiskStats(BaseModel):
    n_days: int
    n_ok_days: int
    n_hidden: int
    n_satisfactory_hidden: int
    pct_of_all_days: float | None
    pct_of_ok_days: float | None
    small_sample: bool


class WorstMonth(BaseModel):
    month: int
    median_aqi: float


class CitySummary(BaseModel):
    city: str
    first_date: date
    last_date: date
    n_days: int
    n_valid_aqi_days: int
    mean_aqi: float | None
    median_aqi: float | None
    category_share_pct: dict[str, float]
    dominant_share_pct: dict[str, float]
    worst_month: WorstMonth | None
    hidden_risk: HiddenRiskStats | None
