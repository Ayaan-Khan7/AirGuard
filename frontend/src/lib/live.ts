import { ApiError } from '../api/client'

/** Cities with live readings: Bengaluru first, then other large cities in the dataset. */
export const LIVE_CITIES = ['Bengaluru', 'Delhi', 'Mumbai', 'Chennai', 'Kolkata', 'Hyderabad'] as const
export type LiveCity = (typeof LIVE_CITIES)[number]

/**
 * Hours since the station's last reading, when EVERY provider failed only because
 * its data was too old. The backend's 502 detail lists errors such as
 * "waqi: data is 77.3 h old". Returns null for any other kind of failure.
 */
function staleHours(detail: unknown): number | null {
  if (!detail || typeof detail !== 'object' || !('errors' in detail) || !Array.isArray(detail.errors)) return null
  const hours = detail.errors.map((e) => /data is ([\d.]+) h old/.exec(String(e))?.[1])
  if (!hours.length || hours.some((h) => h === undefined)) return null
  return Math.min(...hours.map(Number))
}

/** A friendly sentence for a failed /live request. */
export function liveErrorText(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 503) return 'Live data is not switched on for this server yet.'
    if (error.status === 429) return 'Too many requests. Please wait a minute and refresh.'
    if (error.status === 502) {
      const hours = staleHours(error.detail)
      if (hours !== null) {
        const age = hours < 48 ? `${Math.round(hours)} hours` : `${Math.round(hours / 24)} days`
        return `No current reading: this city's monitoring station last reported about ${age} ago.`
      }
      return 'The live data providers did not respond. Try again later.'
    }
  }
  return error instanceof Error ? error.message : 'Could not load live data.'
}
