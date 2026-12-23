/**
 * CPCB AQI categories. Colours are CPCB's own: read from the cell fills and font
 * colours of the legend in CPCB's AQI calculator spreadsheet (AQI-Calculator.xls).
 * A colour is NEVER shown without its text label (colour-blind users, printing).
 */
export type CategoryName = 'Good' | 'Satisfactory' | 'Moderate' | 'Poor' | 'Very Poor' | 'Severe'

export interface Category {
  name: CategoryName
  min: number
  max: number
  bg: string
  text: string
  /** A very light wash of the category colour, for large backgrounds. */
  tint: string
  /** Short, plain-language summary of what to do (our wording, not CPCB's). */
  tip: string
  advice: string
}

// `advice` = CPCB's official health statements, verbatim, from the National AQI
// report (CUPS/82/2014-15), Table 3.12 "Health Statements for AQI Categories".
export const CATEGORIES: Category[] = [
  { name: 'Good', min: 0, max: 50, bg: '#009865', text: '#FFFFFF', tint: '#e6f7ef', tip: 'Great day to be outside.',
    advice: 'Minimal Impact' },
  { name: 'Satisfactory', min: 51, max: 100, bg: '#A3C853', text: '#000000',
    tint: '#f1f8e4', tip: 'Fine for most people. Sensitive people can take it a bit easy.',
    advice: 'May cause minor breathing discomfort to sensitive people' },
  { name: 'Moderate', min: 101, max: 200, bg: '#FFF301', text: '#000000',
    tint: '#fffbd6', tip: 'People with asthma, heart problems, children and older adults should limit long outdoor activity.',
    advice: 'May cause breathing discomfort to the people with lung disease such as asthma and discomfort to people with heart disease, children and older adults' },
  { name: 'Poor', min: 201, max: 300, bg: '#F7A20A', text: '#000000',
    tint: '#fff0d9', tip: 'Cut down on long or heavy outdoor activity.',
    advice: 'May cause breathing discomfort to people on prolonged exposure and discomfort to people with heart disease with short exposure' },
  { name: 'Very Poor', min: 301, max: 400, bg: '#E93F33', text: '#FFFFFF',
    tint: '#fde4e2', tip: 'Avoid outdoor exercise. Keep windows closed when traffic is heavy.',
    advice: 'May cause respiratory illness to the people on prolonged exposure. Effect may be more pronounced in people with lung and heart diseases' },
  { name: 'Severe', min: 401, max: 500, bg: '#7E0023', text: '#FFFFFF',
    tint: '#f6dde3', tip: 'Stay indoors as much as possible.',
    advice: 'May cause respiratory effects even on healthy people and serious health impacts on people with lung/heart diseases. The health impacts may be experienced even during light physical activity' },
]

export function categoryOf(aqi: number): Category {
  return [...CATEGORIES].reverse().find((c) => aqi >= c.min) ?? CATEGORIES[0]
}

export function categoryByName(name: string | null | undefined): Category | undefined {
  return CATEGORIES.find((c) => c.name === name)
}

/** Pollutants as the API names them, with display labels and units. */
export const POLLUTANT_INFO: Record<string, { label: string; unit: string; averaging: string }> = {
  aqi: { label: 'AQI', unit: 'index', averaging: 'daily' },
  'PM2.5': { label: 'PM2.5', unit: 'µg/m³', averaging: '24-hour mean' },
  PM10: { label: 'PM10', unit: 'µg/m³', averaging: '24-hour mean' },
  NO2: { label: 'NO₂', unit: 'µg/m³', averaging: '24-hour mean' },
  SO2: { label: 'SO₂', unit: 'µg/m³', averaging: '24-hour mean' },
  CO: { label: 'CO', unit: 'mg/m³', averaging: 'highest 8-hour mean' },
  CO_8h: { label: 'CO (8-h max)', unit: 'mg/m³', averaging: 'highest 8-hour mean' },
  O3: { label: 'O₃', unit: 'µg/m³', averaging: 'highest 8-hour mean' },
  O3_8h: { label: 'O₃ (8-h max)', unit: 'µg/m³', averaging: 'highest 8-hour mean' },
  NH3: { label: 'NH₃', unit: 'µg/m³', averaging: '24-hour mean' },
  Pb: { label: 'Lead (Pb)', unit: 'µg/m³', averaging: '24-hour mean' },
}

/** National limit (INAQS) per pollutant: the concentration where the CPCB sub-index is 100. */
const LIMITS: Record<string, number> = { 'PM2.5': 60, PM10: 100, NO2: 80, SO2: 80, CO: 2, O3: 100, NH3: 400, Pb: 1 }

/**
 * A concentration as a percentage of its national limit. The sub-index can't be used
 * for this: it only matches the percentage up to 100, not above it.
 */
export function percentOfLimit(pollutant: string, concentration: number): number | null {
  const limit = LIMITS[pollutant]
  return limit ? Math.round((100 * concentration) / limit) : null
}

/** Today's date in India as YYYY-MM-DD: the forecast days are Indian calendar days. */
export const todayInIndia = (now = new Date()) => now.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })

export const pollutantLabel = (p: string) => POLLUTANT_INFO[p]?.label ?? p

/** "Bengaluru" is the dataset's name; many users search for "Bangalore". */
export const cityLabel = (city: string) => (city === 'Bengaluru' ? 'Bengaluru (Bangalore)' : city)

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']


/** "3 h ago" style text for timestamps. */
export function timeAgo(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return 'unknown'
  const minutes = Math.round((now - new Date(iso).getTime()) / 60_000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  return hours < 48 ? `${hours} h ago` : `${Math.round(hours / 24)} days ago`
}

/** Hidden-risk pollutant groups ("PM", "NO2", ...) as readable names; PM2.5 and PM10 count as one group. */
export const groupLabel = (g: string) => (g === 'PM' ? 'particles (PM)' : pollutantLabel(g))

/** ["a", "b", "c"] -> "a, b and c" */
export function joinList(items: string[]): string {
  return items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`
}
