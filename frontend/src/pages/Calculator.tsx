import { useState, type FormEvent } from 'react'
import { ApiError } from '../api/client'
import { useCalculate } from '../api/hooks'
import type { PollutantInput } from '../api/types'
import { Card, CategoryBadge, ErrorState, PageHeader } from '../components/ui'
import { POLLUTANT_INFO, categoryOf } from '../lib/aqi'

const FIELDS = ['PM2.5', 'PM10', 'NO2', 'SO2', 'CO', 'O3', 'NH3', 'Pb'] as const
type Field = (typeof FIELDS)[number]
/** CPCB's own calculator example: gives AQI 183 (Moderate). */
const EXAMPLE: Partial<Record<Field, string>> = { 'PM2.5': '85', PM10: '160', NO2: '45', CO: '1.4', O3: '60' }

export function Calculator() {
  const [values, setValues] = useState<Partial<Record<Field, string>>>({})
  const calc = useCalculate()

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const body: Record<string, number> = {}
    for (const f of FIELDS) {
      const v = values[f]?.trim()
      if (v) body[f] = Number(v)
    }
    calc.mutate(body as PollutantInput)
  }

  // Field-level messages from a 422 response, e.g. {"loc": ["body", "PM2.5"], "msg": "..."}
  const fieldErrors: Partial<Record<string, string>> = {}
  if (calc.error instanceof ApiError && calc.error.status === 422 && Array.isArray(calc.error.detail)) {
    for (const d of calc.error.detail as { loc: string[]; msg: string }[]) fieldErrors[d.loc[1] ?? ''] = d.msg
  }
  const hasFieldErrors = Object.keys(fieldErrors).some((k) => FIELDS.includes(k as Field))

  return (
    <>
      <PageHeader eyebrow="Tool" title="AQI calculator"
        intro="Enter averaged concentrations to get the CPCB AQI. Leave a pollutant empty if you don't have it. A valid AQI needs at least 3 pollutants, including PM2.5 or PM10." />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <form onSubmit={submit} noValidate>
            <div className="grid gap-4 sm:grid-cols-2">
              {FIELDS.map((f) => {
                const info = POLLUTANT_INFO[f]
                const id = `in-${f}`
                return (
                  <div key={f}>
                    <label htmlFor={id} className="block text-sm font-medium text-slate-800">
                      {info.label} <span className="font-normal text-slate-500">({info.unit})</span>
                    </label>
                    <input id={id} type="number" inputMode="decimal" min={0} step="any" value={values[f] ?? ''}
                      onChange={(e) => setValues({ ...values, [f]: e.target.value })}
                      aria-invalid={Boolean(fieldErrors[f])} aria-describedby={`${id}-hint`}
                      className={`mt-1.5 w-full ${fieldErrors[f] ? '!border-red-500' : ''}`} />
                    <p id={`${id}-hint`} className={`mt-0.5 text-xs ${fieldErrors[f] ? 'text-red-700' : 'text-slate-500'}`}>
                      {fieldErrors[f] ?? info.averaging}
                    </p>
                  </div>
                )
              })}
            </div>
            <div className="mt-5 flex flex-wrap gap-2">
              <button type="submit" disabled={calc.isPending}
                className="rounded-full bg-brand-700 px-5 py-2.5 font-semibold text-white shadow-sm transition hover:bg-brand-800 disabled:opacity-60">
                {calc.isPending ? 'Calculating…' : 'Calculate AQI'}
              </button>
              <button type="button" onClick={() => { setValues(EXAMPLE); calc.reset() }}
                className="rounded-full border border-slate-200 bg-white px-5 py-2.5 font-semibold text-slate-700 transition hover:bg-slate-50">
                Fill CPCB example
              </button>
              <button type="button" onClick={() => { setValues({}); calc.reset() }}
                className="rounded-full px-5 py-2.5 font-semibold text-slate-500 transition hover:bg-slate-100">Clear</button>
            </div>
          </form>
        </Card>

        <div>
          {calc.isIdle && <Card><p className="text-slate-600">Your result will appear here.</p></Card>}
          {calc.error && !hasFieldErrors && <ErrorState error={calc.error} />}
          {calc.error && hasFieldErrors && <ErrorState error={new Error('Please fix the highlighted fields.')} />}
          {calc.data && <Result result={calc.data} />}
        </div>
      </div>
    </>
  )
}

function Result({ result }: { result: NonNullable<ReturnType<typeof useCalculate>['data']> }) {
  if (!result.valid) {
    return (
      <Card title="Not enough data for an AQI">
        <p className="text-slate-700">CPCB rule: {result.reason}. Sub-indices so far:</p>
        <SubIndexList result={result} />
      </Card>
    )
  }
  const cat = categoryOf(result.aqi ?? 0)
  return (
    <Card>
      <div className="flex flex-wrap items-end gap-3">
        <span className="font-display text-6xl font-extrabold tabular-nums">{result.aqi}</span>
        <span className="pb-2"><CategoryBadge category={result.category} /></span>
      </div>
      <p className="mt-2 text-slate-700">Set by <strong>{POLLUTANT_INFO[result.dominant ?? '']?.label ?? result.dominant}</strong>, the highest sub-index.</p>
      <p className="mt-1 text-sm text-slate-600">{cat.advice}.</p>
      {result.hidden_risk.flag ? (
        <p className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
          <strong>⚠ Hidden risk:</strong> {result.hidden_risk.groups_near_limit.join(' and ')} are both at 80% or more of
          their national standard. The AQI number only shows the worst one.
        </p>
      ) : (
        <p className="mt-4 text-sm text-slate-600">No hidden risk: fewer than two pollutant groups are near their limits.</p>
      )}
      <h3 className="mt-5 font-semibold text-slate-900">Breakdown</h3>
      <SubIndexList result={result} />
    </Card>
  )
}

function SubIndexList({ result }: { result: NonNullable<ReturnType<typeof useCalculate>['data']> }) {
  const max = Math.max(...result.sub_indices.map((s) => s.sub_index), 1)
  return (
    <ul className="mt-2 space-y-2">
      {[...result.sub_indices].sort((a, b) => b.sub_index - a.sub_index).map((s) => {
        const c = categoryOf(s.sub_index_rounded)
        return (
          <li key={s.pollutant} className="text-sm">
            <div className="flex justify-between">
              <span>{POLLUTANT_INFO[s.pollutant]?.label ?? s.pollutant}: {s.concentration} {s.unit}</span>
              <span className="tabular-nums">sub-index <strong>{s.sub_index_rounded}</strong> · {c.name}</span>
            </div>
            <div className="mt-1 h-2 rounded bg-slate-100">
              <div className="h-2 rounded" style={{ width: `${(100 * s.sub_index) / max}%`, backgroundColor: c.bg, outline: '1px solid rgb(0 0 0 / .1)' }} />
            </div>
          </li>
        )
      })}
    </ul>
  )
}
