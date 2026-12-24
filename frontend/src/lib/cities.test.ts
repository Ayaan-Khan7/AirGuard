import { describe, expect, it } from 'vitest'
import { ALL_CITIES, cityNear, citySearchNames, cityWithState } from './cities'

describe('cities', () => {
  it('gives every city other names, and no name to two cities', () => {
    const names = ALL_CITIES.flatMap((c) => citySearchNames(c).slice(1).map((n) => n.toLowerCase()))
    expect(ALL_CITIES.filter((c) => citySearchNames(c).length < 2)).toEqual([])
    expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([])
  })

  it('names the state, and finds the city a place belongs to', () => {
    expect(ALL_CITIES).toHaveLength(26)
    expect(cityWithState('Patna')).toBe('Patna, Bihar')
    expect(cityWithState('Delhi')).toBe('Delhi')
    const near = (latitude: number, longitude: number) => cityNear({ latitude, longitude }).city
    expect(near(12.97, 77.75)).toBe('Bengaluru')      // Whitefield
    expect(near(28.59, 77.05)).toBe('Delhi')          // Dwarka: closer to Gurugram's centre, but in Delhi
    expect(near(28.45, 77.04)).toBe('Gurugram')
    expect(near(28.57, 77.32)).toBe('Delhi')          // Noida
  })
})
