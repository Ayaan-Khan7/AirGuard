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

const health = { status: 'ok', version: '1.0.0', cities: 26, data_rows: 29531, data_last_date: '2020-07-01', model: {} }
const hiddenRisk = { stats: { pct_of_ok_days: 23.4, n_ok_days: 1000, n_hidden: 234 }, top_combinations: [] }

afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('Home', () => {
  it('shows the headline, links to every section and key figures from the API', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) =>
      new Response(JSON.stringify(String(url).endsWith('/health') ? health : hiddenRisk), { status: 200 }))
    renderHome()
    expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(/hides the risk/)
    for (const name of ['Live AQI', 'City Explorer', 'Hidden Risk', 'Natural Experiments', 'Next-day Forecast', 'AQI Calculator']) {
      expect(screen.getByRole('heading', { name })).toBeTruthy()
    }
    await waitFor(() => expect(screen.getByText('26')).toBeTruthy())
    expect(screen.getByText('29,531')).toBeTruthy()
    expect(screen.getByText('23.4%')).toBeTruthy()
  })

  it('still renders and offers a retry when the API is down', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'))
    renderHome()
    expect(screen.getByRole('heading', { level: 1 })).toBeTruthy()
    await waitFor(() => expect(screen.getByText(/could not load/)).toBeTruthy())
  })
})
