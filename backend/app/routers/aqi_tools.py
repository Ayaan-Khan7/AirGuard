"""Forecast, live data and the AQI calculator."""
from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status

from app.deps import city_name, live_rate_limit
from app.schemas.aqi import AQIResult, PollutantInput
from app.schemas.insights import ForecastResponse, LiveForecastResponse, LiveResponse, StationsResponse
from app.services.assess import assess
from app.services.forecast import NotEnoughHistory
from app.services.live import AllProvidersFailed, ForecastUnavailable, NoProvidersConfigured, StationsUnavailable

router = APIRouter(tags=["aqi"])


@router.post("/aqi/calculate", response_model=AQIResult,
             summary="CPCB AQI from pollutant concentrations")
def calculate(body: PollutantInput):
    """Send AVERAGED concentrations: 24-h means, except CO and O3 (highest 8-h mean).
    Units: µg/m³, CO in mg/m³. Fewer than 3 pollutants, or no PM2.5/PM10, is not an
    error: the response says `valid: false` with the reason, as CPCB's own
    calculator does."""
    return assess(body.as_dict())


@router.get("/forecast/{city}", response_model=ForecastResponse, summary="Next-day AQI forecast")
def forecast(
    request: Request,
    city: str = Depends(city_name),
    origin: date | None = Query(None, alias="date",
                                description="Forecast made at the end of this day (YYYY-MM-DD). "
                                            "Default: the latest day in the dataset."),
):
    service = request.app.state.forecaster
    first, last = service.date_range
    if origin is not None and not (first <= origin <= last):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT,
                            detail=f"'date' must be between {first} and {last} (the dataset period).")
    try:
        return service.forecast(city, origin)
    except NotEnoughHistory as e:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(e))


@router.get("/live/{city}/forecast", response_model=LiveForecastResponse, dependencies=[Depends(live_rate_limit)],
            summary="Estimated CPCB AQI for the coming days")
async def live_forecast(request: Request, city: str = Depends(city_name)):
    """From today on: Open-Meteo's forecast, corrected with CPCB's current reading. Without a CPCB
    reading it is WAQI's own forecast (PM2.5, PM10, O3), uncorrected. `provider` says which."""
    try:
        forecast, expires_in = await request.app.state.live.forecast(city)
    except ForecastUnavailable as e:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(e))
    return forecast | {"cache_expires_in_seconds": int(expires_in)}


def _live_error(e: NoProvidersConfigured | AllProvidersFailed) -> HTTPException:
    if isinstance(e, NoProvidersConfigured):
        return HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE,
                             detail="Live data is not configured on this server (no DATA_GOV_API_KEY, WAQI_TOKEN or OPENAQ_API_KEY).")
    return HTTPException(status.HTTP_502_BAD_GATEWAY,
                         detail={"message": "All live data providers failed.", "errors": e.errors})


@router.get("/live/{city}/stations", response_model=StationsResponse, dependencies=[Depends(live_rate_limit)],
            summary="Each CPCB station in the city, with its own AQI and position")
async def live_stations(request: Request, city: str = Depends(city_name)):
    """The stations behind the city's AQI. Only CPCB's data has them: while a backup source is in
    use this answers 503."""
    try:
        reading, expires_in = await request.app.state.live.stations(city)
    except StationsUnavailable as e:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(e))
    except (NoProvidersConfigured, AllProvidersFailed) as e:
        raise _live_error(e)
    return {"city": city, "provider": reading.provider, "measured_at": reading.measured_at,
            "city_aqi": reading.city_aqi, "cache_expires_in_seconds": int(expires_in),
            "stations": reading.station_readings}


@router.get("/live/{city}", response_model=LiveResponse, dependencies=[Depends(live_rate_limit)],
            summary="Current readings with the AQI recomputed by the CPCB method")
async def live(request: Request, city: str = Depends(city_name)):
    """CPCB's own data first, then WAQI, then OpenAQ (configurable), cached 15-30 minutes,
    rate-limited per client. `basis` says what the AQI is: CPCB's gives the city's 24-hour
    AQI; the others give the latest readings, so theirs is indicative. See `caveats`."""
    try:
        reading, cached, expires_in = await request.app.state.live.get(city)
    except (NoProvidersConfigured, AllProvidersFailed) as e:
        raise _live_error(e)
    return {
        "city": city, "provider": reading.provider, "stations": reading.stations,
        "measured_at": reading.measured_at, "fetched_at": reading.fetched_at,
        "cached": cached, "cache_expires_in_seconds": int(expires_in),
        "basis": "latest_reading" if reading.city_aqi is None else "city_24h",
        "concentrations": reading.concentrations,
        "concentration_source": reading.concentration_source,
        "provider_aqi": reading.provider_aqi,
        "cpcb": assess(reading.concentrations, reading.city_aqi),
        "caveats": reading.caveats,
    }
