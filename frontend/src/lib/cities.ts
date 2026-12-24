import { cityLabel } from './aqi'
import { distanceKm, type Point } from './stations'

/**
 * Each city in the dataset: its state or union territory, the middle of its CPCB stations
 * (the city centre for Kochi and Ernakulam, which have none), and roughly how far it reaches in km.
 */
const CITIES: Record<string, [state: string, latitude: number, longitude: number, km: number]> = {
  Ahmedabad: ['Gujarat', 23.03, 72.56, 12], Aizawl: ['Mizoram', 23.72, 92.72, 8], Amaravati: ['Andhra Pradesh', 16.52, 80.52, 8],
  Amritsar: ['Punjab', 31.62, 74.88, 8], Bengaluru: ['Karnataka', 12.94, 77.58, 19], Bhopal: ['Madhya Pradesh', 23.24, 77.4, 8],
  Brajrajnagar: ['Odisha', 21.8, 83.84, 8], Chandigarh: ['Chandigarh', 30.74, 76.76, 8], Chennai: ['Tamil Nadu', 13.08, 80.25, 15],
  Coimbatore: ['Tamil Nadu', 10.94, 76.98, 8], Delhi: ['Delhi', 28.63, 77.16, 22], Ernakulam: ['Kerala', 9.98, 76.3, 8],
  Gurugram: ['Haryana', 28.43, 77.05, 8], Guwahati: ['Assam', 26.17, 91.7, 13], Hyderabad: ['Telangana', 17.47, 78.39, 25],
  Jaipur: ['Rajasthan', 26.89, 75.79, 12], Jorapokhar: ['Jharkhand', 23.71, 86.41, 8], Kochi: ['Kerala', 9.93, 76.27, 8],
  Kolkata: ['West Bengal', 22.55, 88.37, 12], Lucknow: ['Uttar Pradesh', 26.85, 80.95, 10], Mumbai: ['Maharashtra', 19.08, 72.87, 21],
  Patna: ['Bihar', 25.6, 85.12, 10], Shillong: ['Meghalaya', 25.57, 91.9, 8], Talcher: ['Odisha', 20.94, 85.17, 8],
  Thiruvananthapuram: ['Kerala', 8.54, 76.92, 8], Visakhapatnam: ['Andhra Pradesh', 17.72, 83.29, 8],
}

export const ALL_CITIES = Object.keys(CITIES)

/** "Patna, Bihar"; just "Delhi" where the city and the state share a name. */
export const cityWithState = (city: string) => (CITIES[city] && CITIES[city][0] !== city ? `${cityLabel(city)}, ${CITIES[city][0]}` : cityLabel(city))

/**
 * The city a place belongs to, or the closest one. `outside` is the distance beyond the city's own
 * reach, so a place in west Delhi counts as Delhi although Gurugram's centre is closer.
 */
export function cityNear(place: Point): { city: string; km: number; outside: number } {
  return ALL_CITIES.map((city) => {
    const [, latitude, longitude, reach] = CITIES[city]
    const km = distanceKm(place, { latitude, longitude })
    return { city, km, outside: km - reach }
  }).reduce((a, b) => (b.outside < a.outside ? b : a))
}
