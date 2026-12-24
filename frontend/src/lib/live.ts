import { ApiError } from '../api/client'
import type { LiveResponse } from '../api/types'
import { categoryOf, type Category } from './aqi'

/** Cities with live readings: Bengaluru first, then other large cities in the dataset. */
export const LIVE_CITIES = ['Bengaluru', 'Delhi', 'Mumbai', 'Chennai', 'Kolkata', 'Hyderabad'] as const
export type LiveCity = (typeof LIVE_CITIES)[number]

/** The per-provider messages in the backend's 502 detail, e.g. "waqi: data is 77.3 h old". */
function providerErrors(detail: unknown): string[] {
  if (!detail || typeof detail !== 'object' || !('errors' in detail) || !Array.isArray(detail.errors)) return []
  return detail.errors.map(String)
}

/** Hours since the newest reading any provider had, or null if none of them reported an age. */
function staleHours(errors: string[]): number | null {
  const hours = errors.map((e) => /data is ([\d.]+) h old/.exec(e)?.[1]).filter((h) => h !== undefined)
  return hours.length ? Math.min(...hours.map(Number)) : null
}

/** True for messages that mean the provider could not be reached, as opposed to having no usable data. */
const isOutage = (e: string) => /timed out|connection failed|HTTP \d+/.test(e)

/** A friendly sentence for a failed /live request. */
export function liveErrorText(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 503) return 'Live data is not switched on for this server yet.'
    if (error.status === 429) return 'Too many requests. Please wait a minute and refresh.'
    if (error.status === 502) {
      const errors = providerErrors(error.detail)
      const hours = staleHours(errors)
      if (hours !== null) {
        const age = hours < 48 ? `${Math.round(hours)} hours` : `${Math.round(hours / 24)} days`
        return `No current reading: this city's monitoring station last reported about ${age} ago.`
      }
      if (errors.some((e) => !isOutage(e))) return 'No current reading: no monitoring station in this city has reported recently.'
      return 'The live data providers did not respond. Try again later.'
    }
  }
  return error instanceof Error ? error.message : 'Could not load live data.'
}

/**
 * The category to base safety advice on, or undefined if the reading can't support any.
 *
 * With too few pollutants there is no official AQI. But the AQI is the HIGHEST sub-index,
 * so the ones we do have set a minimum: the air is at least that bad. That is worth warning
 * about from Moderate up. A low partial reading proves nothing (the missing pollutant may
 * be the bad one), so it gives no advice.
 */
export function adviceFor(live: LiveResponse | undefined): { category: Category; partial: boolean } | undefined {
  if (!live) return undefined
  const { valid, aqi, sub_indices } = live.cpcb
  if (valid && aqi != null) return { category: categoryOf(aqi), partial: false }
  const highest = Math.max(0, ...sub_indices.map((s) => s.sub_index_rounded))
  return highest > 100 ? { category: categoryOf(highest), partial: true } : undefined
}

/** CPCB's dashboard, with the official 24-hour AQI of each city. */
export const CPCB_URL = 'https://airquality.cpcb.gov.in/ccr/'

/** What a live number covers. It is never the city's AQI: CPCB averages 24 hours over all of a city's stations. */
export const readingScope = (stations: string[]) =>
  stations.length > 1 ? `Latest readings from ${stations.length} stations` : "One station's latest reading"
