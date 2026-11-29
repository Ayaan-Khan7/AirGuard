import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Live } from './Live'

function renderLive() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter><Live /></MemoryRouter>
    </QueryClientProvider>,
  )
}

const live = (city: string) => ({
  city, provider: 'openaq', stations: [`${city} station`], measured_at: new Date(Date.now() - 20 * 60_000).toISOString(),
  fetched_at: new Date().toISOString(), cached: false, cache_expires_in_seconds: 1800,
  concentrations: { 'PM2.5': 85 }, concentration_source: 'test', provider_aqi: null, caveats: [],
  cpcb: { aqi: 183, category: 'Moderate', dominant: 'PM2.5', valid: true, reason: null, sub_indices: [],
    hidden_risk: { flag: true, n_groups_near_limit: 2, n_groups_above_limit: 1, groups_near_limit: ['PM', 'O3'], definition: '' } },
})

afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('Live', () => {
  it('shows Bengaluru first, the provisional note, AQI with a text label and last-updated time', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      const city = decodeURIComponent(String(url).split('/live/')[1])
      return new Response(JSON.stringify(live(city)), { status: 200 })
    })
    renderLive()
    const headings = screen.getAllByRole('heading', { level: 2 })
    expect(headings[0].textContent).toBe('Bengaluru (Bangalore)')
    expect(screen.getByText(/Live data is provisional/)).toBeTruthy()
    await waitFor(() => expect(screen.getAllByText('183').length).toBe(6))
    expect(screen.getAllByText('Moderate').length).toBe(6)        // category as text, not only colour
    expect(screen.getAllByText(/20 min ago/).length).toBe(6)
    expect(screen.getAllByText(/Hidden risk/).length).toBe(6)
  })

  it('explains a 503 instead of showing a generic error', async () => {
    // A Response body can only be read once, so each call needs its own Response.
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      new Response(JSON.stringify({ detail: 'Live data is not configured' }), { status: 503 }))
    renderLive()
    await waitFor(() => expect(screen.getAllByText(/not switched on/).length).toBe(6))
  })

  it('says the station data is out of date when every provider only had old readings', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      const stale = String(url).includes('Bengaluru')
      return stale
        ? new Response(JSON.stringify({ detail: { message: 'All live data providers failed.', errors: ['waqi: data is 77.3 h old'] } }), { status: 502 })
        : new Response(JSON.stringify({ detail: { message: 'All live data providers failed.', errors: ['waqi: timeout'] } }), { status: 502 })
    })
    renderLive()
    // 502 is retried once (about 1 s later), so allow longer than the default 1 s.
    await waitFor(() => expect(screen.getByText(/last reported about 3 days ago/)).toBeTruthy(), { timeout: 4000 })
    expect(screen.getAllByText(/did not respond/).length).toBe(5)   // other failures keep the generic text
  })
})
