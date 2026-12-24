import { describe, expect, it } from 'vitest'
import type { LiveResponse } from '../api/types'
import { pollutantAlert } from './alert'
import { categoryOf } from './aqi'

const alertFor = (aqi: number, subs: Record<string, number>) => pollutantAlert({
  aqi, sub_indices: Object.entries(subs).map(([pollutant, v]) => ({ pollutant, concentration: v, sub_index: v, sub_index_rounded: v })),
} as unknown as LiveResponse['cpcb'], categoryOf(aqi))

describe('pollutantAlert', () => {
  it('warns when PM2.5 alone is over its limit on an "OK" day', () => {
    const a = alertFor(192, { 'PM2.5': 192, NO2: 66 })!
    expect(a.level).toBe('over')
    expect(a.title).toBe('OK to go out, but PM2.5 is over its safe limit')
    expect(a.measures.join(' ')).toMatch(/N95/)
    expect(a.advice.mask).not.toMatch(/Optional|Not needed/)
  })

  it('warns on a "fine" day too, without telling people a mask is not needed', () => {
    const a = alertFor(98, { PM10: 104, 'PM2.5': 90 })!
    expect(a.title).toBe('Fine to go out, but PM10 is over its safe limit')
    expect(a.high.map((h) => h.pollutant)).toEqual(['PM10', 'PM2.5'])
    expect(a.advice.mask).toMatch(/^Wear/)
    expect(a.advice.home).not.toMatch(/Fine to open/)
  })

  it('gives a gentler notice when a pollutant is only close to its limit', () => {
    const a = alertFor(100, { 'PM2.5': 100, PM10: 80, CO: 79 })!
    expect(a.level).toBe('near')
    expect(a.title).toBe('Fine to go out, but PM2.5 and PM10 are close to their safe limits')
  })

  it('gives advice for each gas and says masks do not stop gases', () => {
    const a = alertFor(130, { O3: 130, NO2: 85 })!
    expect(a.measures.join(' ')).toMatch(/early morning.*busy roads.*don't stop gases/)
    expect(a.measures.join(' ')).not.toMatch(/Wear a well-fitted/)
  })

  it('stays quiet when everything is low, and when the normal advice is already strict', () => {
    expect(alertFor(79, { 'PM2.5': 79, PM10: 75 })).toBeNull()
    expect(alertFor(201, { 'PM2.5': 201, PM10: 180 })).toBeNull()
  })
})
