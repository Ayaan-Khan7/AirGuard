/**
 * Everyday safety advice for each CPCB AQI category: whether to go out,
 * masks, windows, and people who are more sensitive. General guidance in our
 * own words, written to match CPCB's health statements; not medical advice.
 */
import type { CategoryName } from './aqi'

export type Level = 'go' | 'care' | 'limit' | 'avoid' | 'stay'

export interface SafetyAdvice {
  /** One-line answer to "should I go out today?" */
  verdict: string
  level: Level
  outdoors: string
  mask: string
  home: string
  sensitive: string
}

export const SAFETY: Record<CategoryName, SafetyAdvice> = {
  Good: {
    verdict: 'Good day to go out', level: 'go',
    outdoors: 'Great for walks, sport and outdoor plans.',
    mask: 'Not needed.',
    home: 'Open the windows and let fresh air in.',
    sensitive: 'No special care needed.',
  },
  Satisfactory: {
    verdict: 'Fine to go out', level: 'go',
    outdoors: 'Fine for most outdoor activities.',
    mask: 'Not needed.',
    home: 'Fine to open the windows.',
    sensitive: 'If you have asthma or a heart or lung condition, watch for symptoms on long outings.',
  },
  Moderate: {
    verdict: 'OK to go out, take it easy', level: 'care',
    outdoors: 'Short trips are fine. Cut down on long or intense exercise outside.',
    mask: 'Optional. A well-fitted N95 helps if you are sensitive or near heavy traffic.',
    home: 'Keep windows closed during rush hours.',
    sensitive: 'Children, older adults and people with asthma or heart disease should cut down on long outdoor activity and keep their medicines handy.',
  },
  Poor: {
    verdict: 'Limit time outdoors', level: 'limit',
    outdoors: 'Keep trips short. Avoid outdoor exercise; move workouts indoors.',
    mask: 'Wear an N95 or equivalent mask outside.',
    home: 'Keep windows closed. Run an air purifier if you have one.',
    sensitive: 'Stay indoors as much as possible.',
  },
  'Very Poor': {
    verdict: 'Avoid going out', level: 'avoid',
    outdoors: 'Go out only if you need to. No outdoor exercise.',
    mask: 'Wear a well-fitted N95 whenever you are outside.',
    home: 'Keep windows and doors closed. Run an air purifier.',
    sensitive: 'Stay indoors. Follow your doctor\'s advice if breathing feels harder.',
  },
  Severe: {
    verdict: 'Stay indoors', level: 'stay',
    outdoors: 'Avoid all outdoor activity, even for healthy people.',
    mask: 'An N95 is essential if you must step out.',
    home: 'Seal windows and doors. Run an air purifier on high.',
    sensitive: 'Stay indoors and get medical help if you feel unwell.',
  },
}

/** Colour of each level's verdict, from calm green to deep red. */
export const LEVEL_STYLE: Record<Level, { text: string; bg: string; border: string }> = {
  go: { text: '#6ee7b7', bg: 'rgb(52 211 153 / .1)', border: 'rgb(52 211 153 / .3)' },
  care: { text: '#fde68a', bg: 'rgb(253 230 138 / .08)', border: 'rgb(253 230 138 / .28)' },
  limit: { text: '#fdba74', bg: 'rgb(251 146 60 / .1)', border: 'rgb(251 146 60 / .3)' },
  avoid: { text: '#fca5a5', bg: 'rgb(248 113 113 / .1)', border: 'rgb(248 113 113 / .3)' },
  stay: { text: '#fda4af', bg: 'rgb(225 29 72 / .14)', border: 'rgb(225 29 72 / .4)' },
}
