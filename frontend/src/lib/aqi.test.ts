import { describe, expect, it } from 'vitest'
import { CATEGORIES, categoryOf, cityLabel, timeAgo } from './aqi'

describe('categoryOf', () => {
  it.each([
    [0, 'Good'], [50, 'Good'], [51, 'Satisfactory'], [100, 'Satisfactory'], [101, 'Moderate'],
    [200, 'Moderate'], [201, 'Poor'], [300, 'Poor'], [301, 'Very Poor'], [400, 'Very Poor'],
    [401, 'Severe'], [500, 'Severe'],
  ])('AQI %i is %s', (aqi, name) => {
    expect(categoryOf(aqi).name).toBe(name)
  })
})

describe('CATEGORIES', () => {
  it('has a colour, a text colour and advice for each of the 6 CPCB categories', () => {
    expect(CATEGORIES).toHaveLength(6)
    for (const c of CATEGORIES) {
      expect(c.bg).toMatch(/^#[0-9A-F]{6}$/i)
      expect(c.text).toMatch(/^#(000000|FFFFFF)$/)
      expect(c.advice.length).toBeGreaterThan(5)
    }
  })
})

describe('helpers', () => {
  it('shows Bangalore next to Bengaluru', () => {
    expect(cityLabel('Bengaluru')).toBe('Bengaluru (Bangalore)')
    expect(cityLabel('Delhi')).toBe('Delhi')
  })

  it('formats relative times', () => {
    const now = Date.parse('2026-01-01T12:00:00Z')
    expect(timeAgo('2026-01-01T11:30:00Z', now)).toBe('30 min ago')
    expect(timeAgo('2026-01-01T09:00:00Z', now)).toBe('3 h ago')
    expect(timeAgo(null, now)).toBe('unknown')
  })
})
