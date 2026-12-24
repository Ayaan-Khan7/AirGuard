import { describe, expect, it } from 'vitest'
import { distanceKm, formatKm, nearestStation, stationName, type PlacedStation } from './stations'

const at = (name: string, latitude: number, longitude: number) => ({ name, latitude, longitude }) as PlacedStation

describe('stations', () => {
  it('shortens station names', () => {
    expect(stationName('Vasundhara Enclave, Delhi - DPCC', 'Delhi')).toBe('Vasundhara Enclave')
    expect(stationName('Burari, Delhi-DPCC', 'Delhi')).toBe('Burari')
    expect(stationName('Delhi Airport', 'Delhi')).toBe('Delhi Airport')
  })
  it('measures distance and finds the nearest station', () => {
    expect(distanceKm(at('Delhi', 28.6139, 77.209), at('Mumbai', 19.076, 72.8777))).toBeCloseTo(1148, -1)
    const best = nearestStation([at('far', 28.8, 77.0), at('near', 28.61, 77.2)], { latitude: 28.6, longitude: 77.2 })!
    expect(best.station.name).toBe('near')
    expect(best.km).toBeCloseTo(1.1, 1)
    expect(nearestStation([], { latitude: 0, longitude: 0 })).toBeNull()
  })
  it('writes distances plainly', () => {
    expect([0.42, 2.74, 1148.3].map(formatKm)).toEqual(['400 m', '2.7 km', '1148 km'])
  })
})
