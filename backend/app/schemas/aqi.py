"""Schemas for the AQI calculator, forecast and live endpoints."""
from pydantic import BaseModel, ConfigDict, Field, model_validator


class PollutantInput(BaseModel):
    """Averaged concentrations, CPCB units. Field names match the CPCB/dataset
    names ("PM2.5", not "pm25"). Unknown fields are rejected (e.g. "NOx": NO2 is
    the AQI pollutant). The upper limits reject obvious typos, not real extremes."""
    model_config = ConfigDict(extra="forbid", populate_by_name=True, json_schema_extra={
        "examples": [{"PM2.5": 85, "PM10": 160, "NO2": 45, "CO": 1.4, "O3": 60}]})

    pm25: float | None = Field(None, alias="PM2.5", ge=0, le=2000, description="24-h mean, µg/m³")
    pm10: float | None = Field(None, alias="PM10", ge=0, le=3000, description="24-h mean, µg/m³")
    no2: float | None = Field(None, alias="NO2", ge=0, le=2000, description="24-h mean, µg/m³")
    so2: float | None = Field(None, alias="SO2", ge=0, le=5000, description="24-h mean, µg/m³")
    co: float | None = Field(None, alias="CO", ge=0, le=200, description="highest 8-h mean, mg/m³")
    o3: float | None = Field(None, alias="O3", ge=0, le=2000, description="highest 8-h mean, µg/m³")
    nh3: float | None = Field(None, alias="NH3", ge=0, le=5000, description="24-h mean, µg/m³")
    pb: float | None = Field(None, alias="Pb", ge=0, le=50, description="24-h mean, µg/m³")

    @model_validator(mode="after")
    def _at_least_one(self) -> "PollutantInput":
        if not self.as_dict():
            raise ValueError("Provide at least one pollutant concentration.")
        return self

    def as_dict(self) -> dict[str, float]:
        """{"PM2.5": 85.0, ...} with missing pollutants left out."""
        return {name: v for name, v in self.model_dump(by_alias=True).items() if v is not None}


class SubIndex(BaseModel):
    pollutant: str
    concentration: float
    unit: str
    averaging_hours: int
    sub_index: float
    sub_index_rounded: int


class HiddenRiskFlag(BaseModel):
    flag: bool
    n_groups_near_limit: int
    n_groups_above_limit: int
    groups_near_limit: list[str]
    definition: str


class AQIResult(BaseModel):
    aqi: int | None = Field(description="CPCB AQI (0-500), or null if data is insufficient")
    category: str | None
    dominant: str | None
    valid: bool
    reason: str | None = Field(description="Why the AQI is not valid, if it isn't")
    sub_indices: list[SubIndex]
    hidden_risk: HiddenRiskFlag
