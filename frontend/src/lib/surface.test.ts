import { describe, expect, it } from 'vitest'
import type { PlacedStation } from './stations'
import { estimateAt, surfaceColor } from './surface'

const at = (aqi: number, latitude: number, longitude: number) => ({ aqi, latitude, longitude }) as PlacedStation
const pair = [at(150, 28.6, 77.1), at(450, 28.6, 77.2)]

describe('pollution layer', () => {
  it('uses CPCB colours at the middle of each category and blends between them', () => {
    expect(surfaceColor(150.5)).toEqual([255, 243, 1])        // Moderate: yellow
    expect(surfaceColor(350.5)).toEqual([233, 63, 51])        // Very Poor: red
    expect(surfaceColor(0)).toEqual([0, 152, 101])
    expect(surfaceColor(500)).toEqual([126, 0, 35])
    const between = surfaceColor(200)
    expect(between[1]).toBeLessThan(243)
    expect(between[1]).toBeGreaterThan(162)
  })
  it('is close to the reading at a station and in between halfway', () => {
    expect(estimateAt({ latitude: 28.6, longitude: 77.1 }, pair).aqi).toBeLessThan(155)
    expect(estimateAt({ latitude: 28.6, longitude: 77.15 }, pair).aqi).toBeCloseTo(300, 5)
  })
  it('fades out where no station is near', () => {
    expect(estimateAt({ latitude: 28.61, longitude: 77.1 }, pair).strength).toBe(1)
    expect(estimateAt({ latitude: 28.66, longitude: 77.1 }, pair).strength).toBeGreaterThan(0)
    expect(estimateAt({ latitude: 28.75, longitude: 77.1 }, pair).strength).toBe(0)
  })
})
