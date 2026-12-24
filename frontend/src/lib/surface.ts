/**
 * The coloured pollution layer: AQI estimated between stations, as an inverse-distance
 * weighted average of the stations' readings. It is an ESTIMATE and a rough one, so it
 * fades out away from stations and the page says so.
 */
import { CATEGORIES } from './aqi'
import { distanceKm, type PlacedStation, type Point } from './stations'

/** Full colour up to FADE_FROM km from a station, none from FADE_TO km. */
const FADE_FROM = 4
const FADE_TO = 9
/** Softens the peak right at a station (km²), so the layer has no sharp spikes. */
const SOFTEN = 0.4

type Rgb = [number, number, number]
const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb
/** CPCB's category colours, each placed at the middle of its AQI band. */
const STOPS = CATEGORIES.map((c) => ({ at: (c.min + c.max) / 2, color: rgb(c.bg) }))

/** The colour for an AQI, blended smoothly between CPCB's category colours. */
export function surfaceColor(aqi: number): Rgb {
  const next = STOPS.findIndex((s) => s.at >= aqi)
  if (next === 0) return STOPS[0].color
  if (next < 0) return STOPS[STOPS.length - 1].color
  const [a, b] = [STOPS[next - 1], STOPS[next]]
  const t = (aqi - a.at) / (b.at - a.at)
  return a.color.map((v, i) => Math.round(v + (b.color[i] - v) * t)) as Rgb
}

/** The legend's gradient, on the same 0-500 scale. */
export const SURFACE_GRADIENT = `linear-gradient(to right, ${STOPS.map((s) => `rgb(${s.color.join(' ')}) ${s.at / 5}%`).join(', ')})`

/** The estimated AQI at a place, and how strongly to show it (1 near a station, 0 far from all of them). */
export function estimateAt(place: Point, stations: PlacedStation[]): { aqi: number; strength: number } {
  let total = 0, weights = 0, nearest = Infinity
  for (const s of stations) {
    const km = distanceKm(place, s)
    const w = 1 / (km * km + SOFTEN)
    total += w * s.aqi
    weights += w
    if (km < nearest) nearest = km
  }
  const t = Math.min(1, Math.max(0, (FADE_TO - nearest) / (FADE_TO - FADE_FROM)))
  return { aqi: weights ? total / weights : 0, strength: t * t * (3 - 2 * t) }
}

export interface Surface { url: string; south: number; west: number; north: number; east: number }

/** Paints the layer as an image covering the stations plus a margin. Null if there is nothing to draw. */
export function drawSurface(stations: PlacedStation[], width = 200): Surface | null {
  if (!stations.length) return null
  const lats = stations.map((s) => s.latitude), lons = stations.map((s) => s.longitude)
  const south = Math.min(...lats) - 0.085, north = Math.max(...lats) + 0.085     // about FADE_TO km
  const west = Math.min(...lons) - 0.095, east = Math.max(...lons) + 0.095
  const height = Math.round((width * (north - south)) / ((east - west) * Math.cos(((north + south) / 2) * (Math.PI / 180))))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  const image = ctx.createImageData(width, height)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const place = { latitude: north - ((y + 0.5) / height) * (north - south), longitude: west + ((x + 0.5) / width) * (east - west) }
      const { aqi, strength } = estimateAt(place, stations)
      image.data.set([...surfaceColor(aqi), Math.round(strength * 255)], (y * width + x) * 4)
    }
  }
  ctx.putImageData(image, 0, 0)
  return { url: canvas.toDataURL(), south, west, north, east }
}
