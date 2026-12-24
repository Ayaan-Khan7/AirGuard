/**
 * Typed API client. Every backend call goes through `request`, so errors,
 * timeouts and the base URL are handled in one place.
 */
import type {
  AQIResult, CityList, CitySummary, EventPayload, ForecastResponse, Health, HiddenRiskMatrix,
  HiddenRiskResponse, LiveForecast, LiveResponse, Pollutant, PollutantInput, Season, StationsResponse, TimeSeries,
} from './types'

const RAW_BASE = import.meta.env.VITE_API_URL
if (!RAW_BASE) {
  // Fine in development; in production a missing value would call localhost.
  console.warn('VITE_API_URL is not set; using http://127.0.0.1:8000')
}
const API_BASE = `${(RAW_BASE ?? 'http://127.0.0.1:8000').replace(/\/+$/, '')}/api/v1`

/** A free Render server can take ~1 minute to wake up, so allow plenty of time. */
const TIMEOUT_MS = 90_000

export class ApiError extends Error {
  readonly status: number
  readonly detail: unknown

  constructor(status: number, detail: unknown, message: string) {
    super(message)
    this.status = status
    this.detail = detail
  }
}

/** Turn FastAPI's error body into one readable sentence. */
function describe(status: number, detail: unknown): string {
  if (typeof detail === 'string') return detail
  if (Array.isArray(detail)) {
    // 422 validation errors: [{loc: ["body", "PM2.5"], msg: "..."}]
    return detail
      .map((d: { loc?: unknown[]; msg?: string }) => `${(d.loc ?? []).slice(1).join('.') || 'input'}: ${d.msg}`)
      .join('; ')
  }
  if (detail && typeof detail === 'object' && 'message' in detail) return String(detail.message)
  return `Request failed (HTTP ${status})`
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response
  try {
    response = await fetch(`${API_BASE}${path}`, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) })
  } catch (err) {
    const timedOut = err instanceof DOMException && err.name === 'TimeoutError'
    throw new ApiError(0, null, timedOut
      ? 'The server took too long to respond. It may still be waking up; please try again.'
      : 'Could not reach the server. Check your connection or try again shortly.')
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    const detail = body?.detail ?? null
    throw new ApiError(response.status, detail, describe(response.status, detail))
  }
  return response.json() as Promise<T>
}

function query(params: Record<string, string | undefined>): string {
  const entries = Object.entries(params).filter((e): e is [string, string] => Boolean(e[1]))
  return entries.length ? `?${new URLSearchParams(entries)}` : ''
}

const enc = encodeURIComponent

export const api = {
  health: () => request<Health>('/health'),
  cities: () => request<CityList>('/cities'),
  timeseries: (city: string, p: { from?: string; to?: string; pollutant?: Pollutant }) =>
    request<TimeSeries>(`/cities/${enc(city)}/timeseries${query(p)}`),
  summary: (city: string) => request<CitySummary>(`/cities/${enc(city)}/summary`),
  hiddenRisk: (p: { city?: string; season?: Season }) => request<HiddenRiskResponse>(`/hidden-risk${query(p)}`),
  hiddenRiskMatrix: () => request<HiddenRiskMatrix>('/hidden-risk/matrix'),
  lockdown: () => request<EventPayload>('/events/lockdown'),
  diwali: () => request<EventPayload>('/events/diwali'),
  forecast: (city: string, date?: string) => request<ForecastResponse>(`/forecast/${enc(city)}${query({ date })}`),
  live: (city: string) => request<LiveResponse>(`/live/${enc(city)}`),
  stations: (city: string) => request<StationsResponse>(`/live/${enc(city)}/stations`),
  liveForecast: (city: string) => request<LiveForecast>(`/live/${enc(city)}/forecast`),
  calculate: (body: PollutantInput) =>
    request<AQIResult>('/aqi/calculate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
}
