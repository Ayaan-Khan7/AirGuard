/**
 * Friendly names for the types generated from the backend's OpenAPI schema.
 * schema.d.ts is GENERATED: never edit it by hand. Regenerate after any backend
 * schema change with:  npm run gen:api   (see package.json)
 */
import type { components } from './schema'

type S = components['schemas']

export type Health = S['Health']
export type CityList = S['CityList']
export type City = S['City']
export type Pollutant = S['Pollutant']
export type TimeSeries = S['TimeSeries']
export type CitySummary = S['CitySummary']
export type Season = S['Season']
export type HiddenRiskResponse = S['HiddenRiskResponse']
export type HiddenRiskMatrix = S['HiddenRiskMatrix']
export type EventPayload = S['EventPayload']
export type ForecastResponse = S['ForecastResponse']
export type LiveResponse = S['LiveResponse']
export type StationsResponse = S['StationsResponse']
export type LiveForecast = S['LiveForecastResponse']
export type AQIResult = S['AQIResult']
/** Request body for /aqi/calculate, keyed by CPCB pollutant names ("PM2.5", ...). */
export type PollutantInput = S['PollutantInput']
