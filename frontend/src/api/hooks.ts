/**
 * React Query hooks: one per endpoint. React Query caches each response by its
 * key, so revisiting a page or city is instant and doesn't hit the API again.
 */
import { QueryClient, keepPreviousData, useMutation, useQueries, useQuery } from '@tanstack/react-query'
import { ApiError, api } from './client'
import type { Pollutant, PollutantInput, Season } from './types'

const HOUR = 60 * 60 * 1000

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Historical data never changes while the app is open.
      staleTime: HOUR,
      // Retry network/server errors once (helps with cold starts), never 4xx:
      // a 404 or 422 will not fix itself.
      retry: (failures, error) =>
        failures < 1 && !(error instanceof ApiError && error.status >= 400 && error.status < 500),
      refetchOnWindowFocus: false,
    },
  },
})

export const useHealth = () => useQuery({ queryKey: ['health'], queryFn: api.health })
export const useCities = () => useQuery({ queryKey: ['cities'], queryFn: api.cities })

export const useSummary = (city: string) =>
  useQuery({ queryKey: ['summary', city], queryFn: () => api.summary(city), enabled: Boolean(city) })

/** One request per selected pollutant; each is cached separately. */
export const useTimeseries = (city: string, pollutants: Pollutant[], from?: string, to?: string) =>
  useQueries({
    queries: pollutants.map((pollutant) => ({
      queryKey: ['timeseries', city, pollutant, from, to],
      queryFn: () => api.timeseries(city, { pollutant, from, to }),
      enabled: Boolean(city),
    })),
  })

export const useHiddenRisk = (city?: string, season?: Season) =>
  useQuery({ queryKey: ['hidden-risk', city, season], queryFn: () => api.hiddenRisk({ city, season }) })
export const useHiddenRiskMatrix = () => useQuery({ queryKey: ['hidden-risk-matrix'], queryFn: api.hiddenRiskMatrix })
export const useLockdown = () => useQuery({ queryKey: ['lockdown'], queryFn: api.lockdown })
export const useDiwali = () => useQuery({ queryKey: ['diwali'], queryFn: api.diwali })

/** Live data: the backend caches for 15-30 min, so we don't ask more often than 15 min. */
export const useLive = (city: string) =>
  useQuery({
    queryKey: ['live', city],
    queryFn: () => api.live(city),
    staleTime: 15 * 60 * 1000,
    refetchInterval: 15 * 60 * 1000,
    // 429 (rate limit) and 503 (not configured) must not be retried automatically.
    retry: (failures, error) => failures < 1 && !(error instanceof ApiError && [404, 429, 503].includes(error.status)),
  })

/** WAQI's forecast for the coming days. It changes a few times a day at most. */
export const useLiveForecast = (city: string) =>
  useQuery({
    queryKey: ['live-forecast', city],
    queryFn: () => api.liveForecast(city),
    staleTime: 30 * 60 * 1000,
    retry: (failures, error) => failures < 1 && !(error instanceof ApiError && [404, 429, 503].includes(error.status)),
  })

export const useCalculate = () => useMutation({ mutationFn: api.calculate })

/** AQI for a set of concentrations, as a cached query: the calculator re-asks as
 * sliders move, and the previous result stays on screen while the next one loads. */
export const useAqi = (body: PollutantInput, enabled: boolean) =>
  useQuery({
    queryKey: ['aqi', body],
    queryFn: () => api.calculate(body),
    enabled,
    staleTime: Infinity,
    placeholderData: keepPreviousData,
  })
