import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from './client'

const reply = (status: number, body: unknown) =>
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify(body), { status }))

afterEach(() => vi.restoreAllMocks())

describe('api client', () => {
  it('calls the versioned URL and returns JSON', async () => {
    const spy = reply(200, { count: 0, cities: [] })
    await expect(api.cities()).resolves.toEqual({ count: 0, cities: [] })
    expect(String(spy.mock.calls[0][0])).toMatch(/\/api\/v1\/cities$/)
  })

  it('encodes city names and query parameters', async () => {
    const spy = reply(200, {})
    await api.timeseries('New Delhi', { pollutant: 'PM2.5', from: '2019-01-01' })
    expect(String(spy.mock.calls[0][0])).toContain('/cities/New%20Delhi/timeseries?pollutant=PM2.5&from=2019-01-01')
  })

  it('turns a 422 validation error into a readable message', async () => {
    reply(422, { detail: [{ loc: ['body', 'PM2.5'], msg: 'Input should be greater than or equal to 0' }] })
    const err = await api.calculate({ 'PM2.5': -1 }).catch((e) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect(err.status).toBe(422)
    expect(err.message).toBe('PM2.5: Input should be greater than or equal to 0')
  })

  it('keeps the status code for other errors', async () => {
    reply(503, { detail: 'Live data is not configured on this server.' })
    const err = await api.live('Delhi').catch((e) => e)
    expect(err.status).toBe(503)
    expect(err.message).toContain('not configured')
  })

  it('reports network failures without crashing', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'))
    const err = await api.health().catch((e) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect(err.status).toBe(0)
    expect(err.message).toContain('Could not reach the server')
  })
})
