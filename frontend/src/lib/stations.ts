import type { StationsResponse } from '../api/types'

export type Station = StationsResponse['stations'][number]
export type PlacedStation = Station & { latitude: number; longitude: number }
export interface Point { latitude: number; longitude: number }

/** Beyond this, the nearest station says little about the air at a place. */
export const FAR_KM = 5
/** Beyond this, the place isn't in or next to the city at all. */
export const OUTSIDE_KM = 30

export const hasPlace = (s: Station): s is PlacedStation => s.latitude != null && s.longitude != null

/** PM2.5 is often the worst pollutant, so a station without it can look cleaner than its air is. */
export const lacksPm25 = (s: Station) => !s.sub_indices.some((x) => x.pollutant === 'PM2.5')

/** "Anand Vihar, Delhi - DPCC" -> "Anand Vihar" (the page already says which city). */
export function stationName(name: string, city: string): string {
  const i = name.toLowerCase().lastIndexOf(`, ${city.toLowerCase()}`)
  return i > 0 ? name.slice(0, i).trim() : name
}

/** Great-circle distance in kilometres. */
export function distanceKm(a: Point, b: Point): number {
  const rad = Math.PI / 180
  const h = Math.sin(((b.latitude - a.latitude) * rad) / 2) ** 2
    + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(((b.longitude - a.longitude) * rad) / 2) ** 2
  return 12742 * Math.asin(Math.sqrt(h))
}

export function nearestStation(stations: PlacedStation[], from: Point): { station: PlacedStation; km: number } | null {
  let best: { station: PlacedStation; km: number } | null = null
  for (const station of stations) {
    const km = distanceKm(from, station)
    if (!best || km < best.km) best = { station, km }
  }
  return best
}

export const formatKm = (km: number) => (km < 1 ? `${Math.round(km * 10) * 100} m` : km < 10 ? `${km.toFixed(1)} km` : `${Math.round(km)} km`)
