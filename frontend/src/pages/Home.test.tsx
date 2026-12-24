import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { todayInIndia } from '../lib/aqi'
import { Home } from './Home'

function renderHome() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter><Home /></MemoryRouter>
    </QueryClientProvider>,
  )
}

const live = (city: string) => ({
  city, provider: 'openaq', basis: 'latest_reading', stations: [`${city} station`], measured_at: new Date(Date.now() - 20 * 60_000).toISOString(),
  fetched_at: new Date().toISOString(), cached: false, cache_expires_in_seconds: 1800,
  concentrations: { 'PM2.5': 85 }, concentration_source: 'test', provider_aqi: null, caveats: [],
  cpcb: { aqi: 183, category: 'Moderate', dominant: 'PM2.5', valid: true, reason: null,
    sub_indices: [{ pollutant: 'PM2.5', concentration: 85, unit: 'µg/m³', averaging_hours: 24, sub_index: 182.9, sub_index_rounded: 183 }],
    hidden_risk: { flag: true, n_groups_near_limit: 2, n_groups_above_limit: 1, groups_near_limit: ['PM', 'O3'], definition: '' } },
})
const hiddenRisk = { stats: { pct_of_ok_days: 28.1, n_ok_days: 1000, n_hidden: 281 }, top_combinations: [] }

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

const today = todayInIndia()
const tomorrow = todayInIndia(new Date(Date.now() + 86_400_000))
const forecast = {
  city: 'Delhi', provider: 'waqi', station: 'Delhi station', issued_at: new Date(Date.now() - 3 * 86_400_000).toISOString(), cache_expires_in_seconds: 1800, caveats: [],
  days: [
    { date: today, aqi: 241, category: 'Poor', dominant: 'PM2.5', aqi_low: 180, aqi_high: 300, concentrations: {} },
    { date: tomorrow, aqi: 312, category: 'Very Poor', dominant: 'PM2.5', aqi_low: null, aqi_high: null, concentrations: {} },
  ],
}

/** Routes the app's requests to canned answers. `liveReply` decides each /live/{city} call. */
function mockApi(liveReply: (city: string) => Response, forecastReply: () => Response = () => json(forecast)) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
    const u = String(url)
    if (u.endsWith('/forecast')) return forecastReply()
    if (u.includes('/live/')) return liveReply(decodeURIComponent(u.split('/live/')[1]))
    return json(hiddenRisk)
  })
}

beforeEach(() => localStorage.clear())
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('Home (live air quality)', () => {
  it('shows the chosen city with AQI, a text category, plain advice, last-updated time and hidden risk', async () => {
    mockApi((city) => json(live(city)))
    renderHome()
    expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(/Delhi/)
    await waitFor(() => expect(screen.getByLabelText('AQI 183, Moderate')).toBeTruthy())
    expect(screen.getByText(/limit long outdoor activity/)).toBeTruthy()      // plain-language tip
    expect(screen.getByText(/Updated 20 min ago/)).toBeTruthy()
    expect(screen.getByText(/One station's latest reading, not the city's official AQI/)).toBeTruthy()
    expect(screen.getByText(/Hidden risk:/)).toBeTruthy()
    expect(screen.getByText('142% of limit')).toBeTruthy()
    expect(screen.getByText(/28% of "okay" air days/)).toBeTruthy()
    // Safety advice for a Moderate day, with the pollutant alert and matching mask advice.
    expect(screen.getByText('Safety today')).toBeTruthy()
    expect(screen.getByText('OK to go out, take it easy')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'OK to go out, but PM2.5 is over its safe limit' })).toBeTruthy()
    expect(screen.getAllByText(/Wear a well-fitted N95 outside/).length).toBe(2)      // alert and safety card agree
    expect(screen.queryByText(/Optional\. A well-fitted/)).toBeNull()
    // The dial shows 183, and so do the five other city tiles.
    await waitFor(() => expect(screen.getAllByText('183').length).toBe(6))
  })

  it('says how many stations a reading covers', async () => {
    mockApi((city) => json({ ...live(city), stations: ['A', 'B', 'C'] }))
    renderHome()
    await waitFor(() => expect(screen.getByText(/Latest readings from 3 stations, not the city's official AQI/)).toBeTruthy())
  })

  it("shows CPCB's data as the city's 24-hour AQI", async () => {
    mockApi((city) => json({ ...live(city), provider: 'cpcb', basis: 'city_24h', stations: ['A', 'B', 'C', 'D'] }))
    renderHome()
    await waitFor(() => expect(screen.getByText(/24-hour average of 4 CPCB stations/)).toBeTruthy())
    expect(screen.getByText('CPCB · provisional')).toBeTruthy()
    expect(screen.getByText(/city's average over the last 24 hours/)).toBeTruthy()
    expect(screen.queryByText(/not the city's official AQI/)).toBeNull()
  })

  it('switches city from the pills and remembers the choice', async () => {
    mockApi(() => json(live('x')))
    renderHome()
    fireEvent.click(screen.getByRole('radio', { name: 'Mumbai' }))
    expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(/Mumbai/)
    expect(localStorage.getItem('airguard.city')).toBe('Mumbai')
  })

  it('explains a 503 instead of showing a generic error', async () => {
    mockApi(() => json({ detail: 'Live data is not configured' }, 503))
    renderHome()
    await waitFor(() => expect(screen.getByText(/not switched on/)).toBeTruthy())
  })

  it('says when a station is out of date', async () => {
    mockApi(() => json({ detail: { message: 'All live data providers failed.', errors: ['waqi: data is 77.3 h old'] } }, 502))
    renderHome()
    // 502 is retried once (about 1 s later), so allow longer than the default 1 s.
    await waitFor(() => expect(screen.getByText(/last reported about 3 days ago/)).toBeTruthy(), { timeout: 4000 })
  })

  it('says the station is out of date even when the backup failed for another reason', async () => {
    mockApi(() => json({ detail: { message: 'All live data providers failed.', errors: ['waqi: data is 19.0 h old', 'openaq: no usable pollutant values'] } }, 502))
    renderHome()
    await waitFor(() => expect(screen.getByText(/last reported about 19 hours ago/)).toBeTruthy(), { timeout: 4000 })
    expect(screen.queryByText(/did not respond/)).toBeNull()
  })

  it('only blames the providers when they really did not respond', async () => {
    mockApi(() => json({ detail: { message: 'All live data providers failed.', errors: ['waqi: timed out', 'openaq: HTTP 500'] } }, 502))
    renderHome()
    await waitFor(() => expect(screen.getByText(/did not respond/)).toBeTruthy(), { timeout: 4000 })
  })

  it("never advises going out today when the live reading says stay indoors", async () => {
    const severe = live('Delhi')
    severe.cpcb = { ...severe.cpcb, aqi: 412, category: 'Severe', hidden_risk: { ...severe.cpcb.hidden_risk, flag: false } }
    const mild = { ...forecast, days: [{ ...forecast.days[0], aqi: 165, category: 'Moderate' }] }
    mockApi(() => json(severe), () => json(mild))
    renderHome()
    await waitFor(() => expect(screen.getByText(/worse than today's forecast \(Moderate\)/)).toBeTruthy())
    expect(screen.queryByLabelText('Pollutant alert')).toBeNull()       // the advice is already strict
    expect(screen.getAllByText('Stay indoors').length).toBe(2)          // safety card and today's tile
    expect(screen.queryByText('OK to go out, take it easy')).toBeNull()
  })

  /** One pollutant only: no official AQI. */
  const partial = (subIndex: number) => {
    const base = live('Mumbai')
    return { ...base, cpcb: { ...base.cpcb, aqi: null, category: null, dominant: null, valid: false, reason: 'needs >= 3 pollutants, got 1',
      sub_indices: [{ ...base.cpcb.sub_indices[0], sub_index: subIndex, sub_index_rounded: subIndex }],
      hidden_risk: { ...base.cpcb.hidden_risk, flag: false } } }
  }

  it('still gives safety advice when one reported pollutant is already very high', async () => {
    mockApi(() => json(partial(339)), () => json({ detail: 'none' }, 503))
    renderHome()
    await waitFor(() => expect(screen.getByText('Safety today')).toBeTruthy())
    expect(screen.getByText('Avoid going out')).toBeTruthy()
    expect(screen.getByText(/the air may be worse than this/)).toBeTruthy()
  })

  it('gives no all-clear from a low partial reading', async () => {
    mockApi(() => json(partial(40)), () => json({ detail: 'none' }, 503))
    renderHome()
    await waitFor(() => expect(screen.getByText(/too few pollutants/)).toBeTruthy())
    expect(screen.queryByText('Safety today')).toBeNull()
  })

  it('shows the coming days from the forecast', async () => {
    mockApi((city) => json(live(city)))
    renderHome()
    await waitFor(() => expect(screen.getByText('Tomorrow')).toBeTruthy())
    expect(screen.getByText('Today')).toBeTruthy()
    expect(screen.getByText('312')).toBeTruthy()
    expect(screen.getByText('Very Poor')).toBeTruthy()                 // category as text
    expect(screen.getByText('180–300 during the day')).toBeTruthy()
    expect(screen.getByText('Limit time outdoors')).toBeTruthy()        // Poor day
    expect(screen.getByText('Avoid going out')).toBeTruthy()            // Very Poor day
  })

  it('labels the corrected forecast as an estimate with a likely range', async () => {
    mockApi((city) => json(live(city)), () => json({ ...forecast, provider: 'open-meteo' }))
    renderHome()
    await waitFor(() => expect(screen.getByText('Likely 180–300')).toBeTruthy())
    expect(screen.getByText(/from CPCB's readings and Open-Meteo's forecast/)).toBeTruthy()
    expect(screen.queryByText(/during the day/)).toBeNull()
  })

  it('says so when no forecast is available', async () => {
    mockApi((city) => json(live(city)), () => json({ detail: 'WAQI has no forecast for Delhi.' }, 503))
    renderHome()
    await waitFor(() => expect(screen.getByText(/forecast for Delhi isn't available/)).toBeTruthy())
  })
})
