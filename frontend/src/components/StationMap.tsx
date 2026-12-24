import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { useEffect, useRef } from 'react'
import { categoryOf } from '../lib/aqi'
import { lacksPm25, stationName, type PlacedStation, type Point } from '../lib/stations'
import { drawSurface } from '../lib/surface'

/** Below this zoom the AQI numbers would overlap, so only the small station dots are shown. */
const NUMBERS_FROM_ZOOM = 11.5

/**
 * The map itself: OpenStreetMap under a layer coloured by pollution. The small white dots are the
 * stations, where the AQI is measured; the colour between them is estimated (see lib/surface.ts).
 */
export function StationMap({ stations, city, selected, place, onSelect, onPick }: {
  stations: PlacedStation[]; city: string; selected: string | null; place: Point | null
  onSelect: (name: string) => void; onPick: (p: Point) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const map = useRef<L.Map | null>(null)
  const markers = useRef(new Map<string, L.Marker>())
  const handlers = useRef({ onSelect, onPick })
  useEffect(() => { handlers.current = { onSelect, onPick } })

  useEffect(() => {
    const el = box.current!
    const m = L.map(el, { minZoom: 9, maxZoom: 16, zoomSnap: 0.5, scrollWheelZoom: false })
    m.attributionControl.setPrefix('')
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 16, attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors',
    }).addTo(m)
    m.on('click', (e) => handlers.current.onPick({ latitude: e.latlng.lat, longitude: e.latlng.lng }))
    // The wheel scrolls the page until the map has been clicked, so the map doesn't trap it.
    m.on('focus', () => m.scrollWheelZoom.enable())
    m.on('blur', () => m.scrollWheelZoom.disable())
    const size = () => el.classList.toggle('map-far', m.getZoom() < NUMBERS_FROM_ZOOM)
    m.on('zoomend', size)
    // Below the map tiles (200), which are blended over it in index.css.
    m.createPane('surface').style.zIndex = '150'
    map.current = m
    return () => { m.remove(); map.current = null }
  }, [])

  // Show the whole city once its stations are known (and again only if the set of stations changes).
  const names = stations.map((s) => s.name).join('|')
  useEffect(() => {
    const m = map.current
    if (!m) return
    const shown = markers.current
    for (const s of stations) {
      const c = categoryOf(s.aqi)
      const label = `${stationName(s.name, city)}: AQI ${s.aqi}, ${c.name}`
      const marker = L.marker([s.latitude, s.longitude], {
        title: label, alt: label, zIndexOffset: s.aqi, riseOnHover: true,
        icon: L.divIcon({ className: 'map-pin', iconSize: [34, 34], html: `<i></i><span>${s.aqi}</span>` }),
      }).addTo(m).on('click', () => handlers.current.onSelect(s.name))
      marker.getElement()?.setAttribute('aria-label', label)
      shown.set(s.name, marker)
    }
    return () => { shown.forEach((k) => k.remove()); shown.clear() }
  }, [stations, city])

  useEffect(() => {
    // A station without PM2.5 would paint a falsely clean patch, so it doesn't count here.
    const s = drawSurface(stations.filter((x) => !lacksPm25(x)))
    if (!s || !map.current) return
    const layer = L.imageOverlay(s.url, [[s.south, s.west], [s.north, s.east]], { pane: 'surface', opacity: 0.85, interactive: false }).addTo(map.current)
    return () => { layer.remove() }
  }, [stations])

  useEffect(() => {
    if (stations.length) map.current?.fitBounds(L.latLngBounds(stations.map((s) => [s.latitude, s.longitude])), { padding: [24, 24], maxZoom: 12 })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refreshed readings must not move the map
  }, [names])

  useEffect(() => {
    const m = map.current
    if (!m) return
    markers.current.forEach((k, name) => {
      k.getElement()?.classList.toggle('is-selected', name === selected)
      k.setZIndexOffset(name === selected ? 10_000 : 0)
    })
    const at = selected ? markers.current.get(selected)?.getLatLng() : undefined
    if (!at) return
    const layers = L.layerGroup().addTo(m)
    if (place) {
      const from = L.latLng(place.latitude, place.longitude)
      L.polyline([from, at], { color: '#fff', weight: 1.5, dashArray: '4 5', interactive: false }).addTo(layers)
      L.circleMarker(from, { radius: 6, color: '#000', weight: 2, fillColor: '#fff', fillOpacity: 1, interactive: false }).addTo(layers)
      if (!m.getBounds().contains(from) || !m.getBounds().contains(at)) m.fitBounds(L.latLngBounds([from, at]), { padding: [60, 60], maxZoom: 13 })
    } else if (!m.getBounds().contains(at)) m.panTo(at)
    return () => { layers.remove() }
  }, [selected, place, stations])

  return <div ref={box} role="application" aria-label={`Map of air quality stations in ${city}`} className="station-map h-[26rem] w-full rounded-lg sm:h-[34rem]" />
}
