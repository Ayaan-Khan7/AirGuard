import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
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
  city, provider: 'openaq', stations: [`${city} station`], measured_at: new Date(Date.now() - 20 * 60_000).toISOString(),
  fetched_at: new Date().toISOString(), cached: false, cache_expires_in_seconds: 1800,
  concentrations: { 'PM2.5': 85 }, concentration_source: 'test', provider_aqi: null, caveats: [],
  cpcb: { aqi: 183, category: 'Moderate', dominant: 'PM2.5', valid: true, reason: null, sub_indices: [],
    hidden_risk: { flag: true, n_groups_near_limit: 2, n_groups_above_limit: 1, groups_near_limit: ['PM', 'O3'], definition: '' } },
})

afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('Home', () => {
  it('shows Bengaluru first, the provisional note, AQI with a text label and last-updated time', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      const city = decodeURIComponent(String(url).split('/live/')[1])
      return new Response(JSON.stringify(live(city)), { status: 200 })
    })
    renderHome()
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
    renderHome()
    await waitFor(() => expect(screen.getAllByText(/not switched on/).length).toBe(6))
  })
})
