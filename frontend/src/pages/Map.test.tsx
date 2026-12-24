import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Point } from '../lib/stations'
import { MapPage } from './Map'

// Leaflet needs a real layout, so the drawing is replaced; this page decides what is selected.
vi.mock('../components/StationMap', () => ({
  StationMap: ({ stations, onPick }: { stations: { name: string }[]; onPick: (p: Point) => void }) => (
    <button onClick={() => onPick({ latitude: 28.61, longitude: 77.2 })}>map with {stations.length} circles</button>
  ),
}))

const station = (name: string, aqi: number, latitude: number | null, longitude: number | null, pollutant = 'PM2.5') => ({
  name: `${name}, Delhi - DPCC`, latitude, longitude, measured_at: new Date().toISOString(), aqi, category: '', dominant: pollutant,
  sub_indices: [{ pollutant, concentration: aqi * 0.6, unit: 'µg/m³', averaging_hours: 24, sub_index: aqi, sub_index_rounded: aqi }],
})
const body = { city: 'Delhi', provider: 'cpcb', measured_at: new Date().toISOString(), city_aqi: 250, cache_expires_in_seconds: 900,
  stations: [station('Alipur', 180, 28.8, 77.15), station('Sirifort', 461, 28.6, 77.2), station('Nowhere', 109, null, null, 'PM10')] }

function renderMap(reply: (url: string) => Response = () => new Response(JSON.stringify(body)), path = '/map') {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => reply(String(url)))
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={[path]}><MapPage /></MemoryRouter></QueryClientProvider>)
}
const locateAt = (latitude: number, longitude: number, accuracy = 50) => vi.stubGlobal('navigator', {
  ...navigator, geolocation: { getCurrentPosition: (ok: (p: unknown) => void) => ok({ coords: { latitude, longitude, accuracy } }) } })

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

describe('Station map', () => {
  it('shows the city average, its range and every station, worst first', async () => {
    renderMap()
    await waitFor(() => expect(screen.getByText('map with 2 circles')).toBeTruthy())   // no position, no circle
    expect(screen.getByText(/average of 3 stations/).textContent).toMatch(/180 in Alipur to 461 in Sirifort/)       // Nowhere has no PM2.5
    expect(screen.getAllByRole('button', { pressed: false }).map((b) => b.textContent)).toEqual(['SirifortSevere461', 'AlipurModerate180', 'Nowhere · no PM2.5Moderate109'])
  })

  it('gives a chosen station its own alert and safety steps', async () => {
    renderMap()
    fireEvent.click(await screen.findByRole('button', { name: /Alipur/ }))
    const panel = within(screen.getByRole('region', { name: 'Selected station' }))
    expect(panel.getByText('OK to go out, but PM2.5 is over its safe limit')).toBeTruthy()
    expect(panel.getByText(/70 below the city average/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Sirifort/ }))
    expect(screen.getByText('Stay indoors')).toBeTruthy()
  })

  it('warns that a station without PM2.5 may look cleaner than it is', async () => {
    renderMap()
    fireEvent.click(await screen.findByRole('button', { name: /Nowhere/ }))
    expect(screen.getByText(/isn't reporting PM2.5 now/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Alipur/ }))
    expect(screen.queryByText(/isn't reporting PM2.5 now/)).toBeNull()
  })

  it('finds the station nearest to a tapped place', async () => {
    renderMap()
    fireEvent.click(await screen.findByText('map with 2 circles'))
    expect(screen.getByRole('heading', { name: 'Sirifort' })).toBeTruthy()
    expect(screen.getByText(/Nearest station, 1.1 km from the place you tapped/)).toBeTruthy()
  })

  it('finds the station nearest to the visitor, and warns when it is far', async () => {
    locateAt(28.73, 77.2)
    renderMap()
    fireEvent.click(await screen.findByRole('button', { name: 'Near me' }))
    expect(await screen.findByRole('heading', { name: 'Alipur' })).toBeTruthy()
    expect(screen.queryByText(/only knows your location/)).toBeNull()
    expect(screen.getByText(/9.2 km from you/)).toBeTruthy()
    expect(screen.getByText(/quite different/)).toBeTruthy()
  })

  it("opens the visitor's own city when another one is showing", async () => {
    locateAt(12.97, 77.6, 8000)
    const blr = { ...body, city: 'Bengaluru', stations: [{ ...station('x', 120, 12.94, 77.6), name: 'Hombegowda Nagar, Bengaluru - KSPCB' }] }
    renderMap((url) => new Response(JSON.stringify(url.includes('Bengaluru') ? blr : body)))
    fireEvent.click(await screen.findByRole('button', { name: 'Near me' }))
    expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(/Bengaluru/)
    expect(await screen.findByRole('heading', { name: 'Hombegowda Nagar' })).toBeTruthy()
    expect(screen.getByText(/3.3 km from you/)).toBeTruthy()
    expect(screen.getByText(/only knows your location to within about 8.0 km/)).toBeTruthy()
  })

  it('does not pretend to know the air for someone far from every city', async () => {
    locateAt(26.9, 70.9)      // Jaisalmer
    renderMap()
    fireEvent.click(await screen.findByRole('button', { name: 'Near me' }))
    expect(screen.getByText(/from Ahmedabad, .* too far to say anything about your air/)).toBeTruthy()
    expect(screen.queryByRole('region', { name: 'Selected station' })).toBeNull()
  })

  it('opens the city in the address and switches to another one', async () => {
    const urls: string[] = []
    const patna = { ...body, city: 'Patna', city_aqi: 180, stations: [{ ...station('x', 180, 25.6, 85.1), name: 'Danapur, Patna - BSPCB' }] }
    renderMap((url) => { urls.push(url); return new Response(JSON.stringify(url.includes('Patna') ? patna : body)) }, '/map?city=patna')
    await waitFor(() => expect(screen.getByText(/Measured at one station, Danapur/)).toBeTruthy())
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Patna pollution map')
    expect(screen.getByText(/Only one station here measures PM2.5/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'City: Patna, Bihar' }))
    fireEvent.change(screen.getByLabelText('Search city'), { target: { value: 'maharashtra' } })      // by state
    fireEvent.keyDown(screen.getByLabelText('Search city'), { key: 'Enter' })
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Mumbai pollution map')
    await waitFor(() => expect(urls.at(-1)).toMatch(/\/live\/Mumbai\/stations$/))
  })

  it.each([['Banglore', 'Bengaluru'], ['bombay', 'Mumbai'], ['Calcutta', 'Kolkata'], ['Madras', 'Chennai'], ['Gurgaon', 'Gurugram'], ['vizag', 'Visakhapatnam'], ['Trivandrum', 'Thiruvananthapuram']])(
    'finds a city by another name: %s', async (typed, city) => {
      renderMap()
      fireEvent.click(await screen.findByRole('button', { name: 'City: Delhi' }))
      fireEvent.change(screen.getByLabelText('Search city'), { target: { value: typed } })
      expect(screen.getAllByRole('option')).toHaveLength(1)
      fireEvent.keyDown(screen.getByLabelText('Search city'), { key: 'Enter' })
      expect(screen.getByRole('heading', { level: 1 }).textContent).toContain(city)
    })

  it('explains when CPCB has no station readings', async () => {
    renderMap(() => new Response(JSON.stringify({ detail: 'x' }), { status: 503 }))
    await waitFor(() => expect(screen.getByText(/no usable station readings for Delhi/)).toBeTruthy())
  })

  it('does not blame the city when the servers did not respond', async () => {
    const detail = { message: '', errors: ['cpcb: timed out', 'waqi: data is 37.1 h old'] }
    renderMap(() => new Response(JSON.stringify({ detail }), { status: 502 }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy(), { timeout: 4000 })
    expect(screen.queryByText(/no usable station readings/)).toBeNull()
  })
})
