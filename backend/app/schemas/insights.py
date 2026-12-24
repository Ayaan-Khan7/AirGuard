"""Schemas for hidden risk, events (lockdown, Diwali) and health."""
from datetime import date, datetime
from enum import Enum
from typing import Any, Literal

from pydantic import BaseModel, Field

from app.schemas.aqi import AQIResult, SubIndex
from app.schemas.cities import HiddenRiskStats


class Season(str, Enum):
    winter = "Winter"
    pre_monsoon = "Pre-monsoon"
    monsoon = "Monsoon"
    post_monsoon = "Post-monsoon"


class Combination(BaseModel):
    near_combo: str
    n_days: int
    pct_of_hidden_days: float


class HiddenRiskResponse(BaseModel):
    scope: str                       # "overall" | "city" | "season" | "city+season"
    city: str | None
    season: Season | None
    stats: HiddenRiskStats
    top_combinations: list[Combination]
    definition: dict[str, Any]


class MatrixCell(BaseModel):
    city: str
    season: Season
    pct_of_ok_days: float | None
    n_ok_days: int
    small_sample: bool


class HiddenRiskMatrix(BaseModel):
    seasons: list[Season]
    cities: list[str]
    cells: list[MatrixCell]
    definition: dict[str, Any]


class EventPayload(BaseModel):
    """Served exactly as exported by analysis/src/eda.py (meta + data)."""
    meta: dict[str, Any]
    data: Any


class Driver(BaseModel):
    feature: str
    value: Any
    shap: float
    effect: str


class ForecastValue(BaseModel):
    aqi: int
    category: str
    method: str


class ModelForecast(BaseModel):
    name: str
    version: str
    algorithm: str
    aqi: int
    category: str
    beats_persistence: bool
    top_drivers: list[Driver]


class Actual(BaseModel):
    aqi: int
    category: str


class ForecastResponse(BaseModel):
    city: str
    origin_date: date
    target_date: date
    forecast: ForecastValue
    model: ModelForecast
    actual: Actual | None
    note: str


class LiveResponse(BaseModel):
    city: str
    provider: str
    stations: list[str]
    measured_at: datetime | None     # when the provider's reading was taken (last-updated)
    fetched_at: datetime             # when this API fetched it
    cached: bool
    cache_expires_in_seconds: int
    basis: Literal["city_24h", "latest_reading"] = Field(
        description="city_24h: CPCB's official kind of AQI (24-hour averages, mean of the city's stations). "
                    "latest_reading: computed from the latest readings, usually of one station.")
    concentrations: dict[str, float]
    concentration_source: str
    provider_aqi: dict[str, Any] | None
    cpcb: AQIResult
    caveats: list[str]


class Station(BaseModel):
    name: str
    latitude: float | None = Field(description="null if CPCB gives no position")
    longitude: float | None
    measured_at: datetime
    aqi: int = Field(description="The station's AQI: its highest sub-index (24-hour averages; CO and O3: 8-hour)")
    category: str
    dominant: str
    sub_indices: list[SubIndex]


class StationsResponse(BaseModel):
    city: str
    provider: str
    measured_at: datetime | None
    city_aqi: int = Field(description="Mean of the stations' AQIs")
    cache_expires_in_seconds: int
    stations: list[Station]


class LiveForecastDay(BaseModel):
    date: date
    aqi: int = Field(description="Estimated CPCB AQI from the day's forecast averages")
    category: str
    dominant: str
    aqi_low: int | None = Field(description="open-meteo: low end of the likely range. waqi: from the day's minimum values")
    aqi_high: int | None = Field(description="open-meteo: high end of the likely range. waqi: from the day's maximum values")
    concentrations: dict[str, float] = Field(description="Forecast daily averages, CPCB units")


class LiveForecastResponse(BaseModel):
    city: str
    provider: str
    station: str
    issued_at: datetime | None
    cache_expires_in_seconds: int
    days: list[LiveForecastDay]
    caveats: list[str]


class Health(BaseModel):
    status: str
    version: str
    cities: int
    data_rows: int
    data_last_date: date
    model: dict[str, Any]
    live_providers_enabled: list[str]
    live_cache_seconds: int
