/**
 * The pollutant alert: when the AQI says it is fine or OK to go out, but one or more
 * pollutants are over (or close to) their own national limit, say so and say what to do.
 * From "Poor" upwards the normal advice is already strict, so there is no extra alert.
 * General guidance in our own words, not medical advice.
 */
import type { LiveResponse } from '../api/types'
import { joinList, percentOfLimit, pollutantLabel, type Category } from './aqi'
import { SAFETY, type SafetyAdvice } from './safety'

/** Sub-index 100 is the national limit. 80 is the project's "close to the limit" line, as in the hidden-risk rule. */
const LIMIT = 100
const NEAR = 80

export interface PollutantAlert {
  /** over: at least one pollutant is above its limit. near: only close to it, or several high together. */
  level: 'over' | 'near'
  title: string
  /** Every pollutant at or above the "close" line, worst first. */
  high: { pollutant: string; label: string; percent: number | null }[]
  measures: string[]
  /** Everyday advice, made more careful so it never contradicts the alert. */
  advice: SafetyAdvice
}

const isParticle = (p: string) => p === 'PM2.5' || p === 'PM10'

const GAS_MEASURES: Record<string, string> = {
  O3: 'Go out in the early morning or evening. Ozone is usually highest on sunny afternoons.',
  NO2: 'Keep away from busy roads and idling vehicles, and choose quieter streets.',
  CO: 'Avoid traffic jams, and never burn coal or wood in a closed room. If you get a headache or feel dizzy, move to fresh air and get medical help.',
  SO2: 'Keep away from factory smoke. If you have asthma, carry your inhaler.',
  NH3: 'Keep away from burning waste and open drains. Go inside if your eyes or throat sting.',
  Pb: 'Wash hands before eating, and wipe dust with a damp cloth instead of sweeping.',
}

const MASK_ON = 'Wear a well-fitted N95 outside, especially near traffic or on longer trips.'

export function pollutantAlert(cpcb: Pick<LiveResponse['cpcb'], 'sub_indices'>, category: Category): PollutantAlert | null {
  const base = SAFETY[category.name]
  if (base.level !== 'go' && base.level !== 'care') return null
  const subs = cpcb.sub_indices.filter((s) => s.sub_index_rounded >= NEAR).sort((a, b) => b.sub_index - a.sub_index)
  if (!subs.length) return null

  const over = subs.filter((s) => s.sub_index_rounded > LIMIT)
  const named = over.length ? over : subs
  const names = joinList(named.map((s) => pollutantLabel(s.pollutant)))
  const where = over.length ? 'over' : 'close to'
  const title = `${base.level === 'go' ? 'Fine' : 'OK'} to go out, but ${names} ${named.length > 1 ? `are ${where} their safe limits` : `is ${where} its safe limit`}`

  const particlesOver = over.some((s) => isParticle(s.pollutant))
  const gases = subs.filter((s) => GAS_MEASURES[s.pollutant])
  const measures: string[] = []
  if (particlesOver) {
    measures.push(`${MASK_ON} Cloth and surgical masks let fine particles through.`,
      'Keep trips short, and exercise indoors or away from main roads.',
      'Close windows when traffic is heavy, and run an air purifier if you have one.')
  } else if (subs.some((s) => isParticle(s.pollutant))) {
    measures.push('If you have asthma or a heart or lung condition, wear a well-fitted N95 on longer trips.',
      'Exercise away from main roads.')
  }
  measures.push(...gases.map((s) => GAS_MEASURES[s.pollutant]))
  if (gases.length) measures.push("N95 masks don't stop gases, so for these, less time outside matters more than a mask.")

  const careful = base.level === 'go' ? { ...SAFETY.Moderate, verdict: base.verdict, level: base.level } : base
  return {
    level: over.length ? 'over' : 'near',
    title,
    high: subs.map((s) => ({ pollutant: s.pollutant, label: pollutantLabel(s.pollutant), percent: percentOfLimit(s.pollutant, s.concentration) })),
    measures,
    advice: particlesOver ? { ...careful, mask: MASK_ON } : careful,
  }
}
