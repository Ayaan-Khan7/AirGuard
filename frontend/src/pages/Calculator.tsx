import { ChevronDown, ShieldCheck, TriangleExclamationPoint } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useAqi } from '../api/hooks'
import type { AQIResult, PollutantInput } from '../api/types'
import { Gauge } from '../components/Gauge'
import { Card, CategoryBadge, ErrorState, PageHeader } from '../components/ui'
import { POLLUTANT_INFO, categoryOf, groupLabel, joinList } from '../lib/aqi'

type Field = 'PM2.5' | 'PM10' | 'NO2' | 'SO2' | 'CO' | 'O3' | 'NH3' | 'Pb'
/** Slider ranges cover every AQI band (up to the "Severe" top) for each pollutant. */
const SLIDERS: { field: Field; max: number; step: number }[] = [
  { field: 'PM2.5', max: 400, step: 1 },
  { field: 'PM10', max: 550, step: 1 },
  { field: 'NO2', max: 500, step: 1 },
  { field: 'O3', max: 800, step: 1 },
  { field: 'CO', max: 40, step: 0.1 },
  { field: 'SO2', max: 1000, step: 1 },
  { field: 'NH3', max: 2000, step: 5 },
  { field: 'Pb', max: 4, step: 0.1 },
]
const MAIN = 6   // NH3 and Pb are rarely measured: tucked under "More pollutants".

type State = Record<Field, { on: boolean; value: number }>
const make = (values: Partial<Record<Field, number>>): State =>
  Object.fromEntries(SLIDERS.map((s) => [s.field, { on: values[s.field] != null, value: values[s.field] ?? 0 }])) as State

/** Ready-made examples, so people can see the result change without typing numbers. */
const PRESETS: { name: string; values: Partial<Record<Field, number>> }[] = [
  { name: 'Clean day', values: { 'PM2.5': 20, PM10: 40, NO2: 25, O3: 40, CO: 0.6 } },
  { name: 'CPCB example', values: { 'PM2.5': 85, PM10: 160, NO2: 45, CO: 1.4, O3: 60 } },
  { name: 'Hidden risk', values: { 'PM2.5': 85, PM10: 120, NO2: 70, O3: 90, CO: 1.4 } },
  { name: 'Smoggy winter', values: { 'PM2.5': 260, PM10: 420, NO2: 110, O3: 30, CO: 3.2 } },
]

/** Wait until the user pauses dragging before asking the server again. */
function useDebounced<T>(value: T, ms = 250): T {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return v
}

export function Calculator() {
  const [state, setState] = useState<State>(() => make(PRESETS[1].values))
  const [preset, setPreset] = useState<string | undefined>(PRESETS[1].name)
  const [more, setMore] = useState(false)

  const body = useMemo(() => Object.fromEntries(
    SLIDERS.filter((s) => state[s.field].on).map((s) => [s.field, state[s.field].value])) as PollutantInput, [state])
  const debounced = useDebounced(body)
  const q = useAqi(debounced, Object.keys(debounced).length > 0)

  const set = (f: Field, patch: Partial<State[Field]>) => {
    setState((s) => ({ ...s, [f]: { ...s[f], ...patch } }))
    setPreset(undefined)
  }

  return (
    <>
      <PageHeader eyebrow="Tool" title="AQI calculator"
        intro="Move the sliders and watch the official CPCB AQI update. Switch off any pollutant you don't have a number for." />

      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <Card padded={false}>
          <div className="flex flex-wrap items-center gap-2 border-b border-line p-4 sm:px-6">
            <span className="mr-1 text-xs text-subtle">Examples</span>
            {PRESETS.map((p) => (
              <button key={p.name} onClick={() => { setState(make(p.values)); setPreset(p.name) }} aria-pressed={preset === p.name}
                className={`h-8 rounded-md border px-3 text-[13px] font-medium transition-colors ${preset === p.name
                  ? 'border-accent/40 bg-accent/10 text-accent' : 'border-line bg-raised text-muted hover:border-line-strong hover:text-fg'}`}>
                {p.name}
              </button>
            ))}
          </div>
          <ul className="divide-y divide-line">
            {SLIDERS.slice(0, more ? SLIDERS.length : MAIN).map(({ field, max, step }) => {
              const info = POLLUTANT_INFO[field]
              const st = state[field]
              const sub = q.data?.sub_indices.find((s) => s.pollutant === field)
              const cat = sub ? categoryOf(sub.sub_index_rounded) : undefined
              return (
                <li key={field} className={`px-4 py-4 transition-opacity sm:px-6 ${st.on ? '' : 'opacity-60'}`}>
                  <div className="flex items-center gap-3">
                    <label className="flex cursor-pointer items-center gap-3">
                      {/* A switch: is this pollutant included? */}
                      <input type="checkbox" className="peer sr-only" checked={st.on} onChange={(e) => set(field, { on: e.target.checked })} />
                      <span aria-hidden className="relative h-5 w-9 rounded-full bg-line transition-colors peer-checked:bg-accent peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent
                        after:absolute after:top-0.5 after:left-0.5 after:h-4 after:w-4 after:rounded-full after:bg-fg after:transition-transform peer-checked:after:translate-x-4 peer-checked:after:bg-[#04140d]" />
                      <span className="text-sm font-medium text-fg">{info.label}</span>
                    </label>
                    <span className="text-xs text-subtle">{info.unit}</span>
                    <span className="ml-auto flex items-center gap-3">
                      {st.on && sub && cat && (
                        <span className="hidden items-center gap-1.5 text-xs whitespace-nowrap text-subtle xl:flex" title={`${cat.name}`}>
                          <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: cat.bg }} aria-hidden />
                          sub-index <span className="tabular-nums text-muted">{sub.sub_index_rounded}</span>
                        </span>
                      )}
                      <input type="number" min={0} step={step} value={st.on ? st.value : ''} disabled={!st.on} aria-label={`${info.label} value`}
                        onChange={(e) => set(field, { value: Math.max(0, Number(e.target.value) || 0) })}
                        className="!h-9 w-24 text-right tabular-nums" />
                    </span>
                  </div>
                  <input type="range" min={0} max={max} step={step} value={Math.min(st.value, max)} disabled={!st.on}
                    aria-label={`${info.label} slider`} onChange={(e) => set(field, { value: Number(e.target.value) })} className="mt-4" />
                </li>
              )
            })}
          </ul>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3 sm:px-6">
            <button onClick={() => setMore(!more)} className="flex items-center gap-1.5 text-[13px] font-medium text-accent hover:text-[#5fe0ae]">
              <ChevronDown className={`h-4 w-4 transition-transform ${more ? 'rotate-180' : ''}`} aria-hidden />
              {more ? 'Fewer pollutants' : 'More pollutants (NH₃, lead)'}
            </button>
            <p className="text-xs text-subtle">Daily averages; CO and O₃ use the highest 8-hour average.</p>
          </div>
        </Card>

        <div className="lg:sticky lg:top-8 lg:self-start">
          {!Object.keys(body).length ? (
            <Card><p className="py-10 text-center text-sm text-subtle">Switch on at least one pollutant.</p></Card>
          ) : q.error ? (
            <ErrorState error={q.error} onRetry={() => q.refetch()} />
          ) : (
            <Result result={q.data} loading={q.isFetching} />
          )}
        </div>
      </div>
    </>
  )
}

function Result({ result, loading }: { result?: AQIResult; loading: boolean }) {
  const cat = result?.aqi != null && result.valid ? categoryOf(result.aqi) : undefined
  return (
    <section aria-live="polite"
      className={`relative overflow-hidden rounded-xl border border-line bg-surface/80 p-5 shadow-[inset_0_1px_0_rgb(255_255_255/.03),0_10px_30px_-18px_rgb(0_0_0/.7)] transition-opacity sm:p-6 ${loading ? 'opacity-75' : ''}`}>
      <div aria-hidden className="pointer-events-none absolute -top-24 left-1/2 h-56 w-56 -translate-x-1/2 rounded-full opacity-[.14] blur-3xl" style={{ backgroundColor: cat?.bg }} />
      <p className="relative text-[13px] font-medium text-muted">Result</p>
      <div className="relative flex flex-col items-center">
        <Gauge aqi={result?.valid ? result.aqi ?? null : null} size={220} />
        {result?.valid && <div className="-mt-3"><CategoryBadge category={result.category} /></div>}
      </div>
      <div className="relative">
        {!result ? (
          <p className="mt-4 text-center text-sm text-subtle">Calculating…</p>
        ) : !result.valid ? (
          <p className="mt-4 text-center text-sm text-muted">Not enough for an official AQI: {result.reason}. Switch on at least 3 pollutants, including PM2.5 or PM10.</p>
        ) : (
          <>
            {cat && <p className="mt-5 text-center font-display text-base leading-snug font-semibold text-fg">{cat.tip}</p>}
            <p className="mt-1.5 text-center text-[13px] text-subtle">Set by <span className="font-medium text-muted">{POLLUTANT_INFO[result.dominant ?? '']?.label ?? result.dominant}</span>, the highest of the pollutants.</p>
            {result.hidden_risk.flag ? (
              <div className="mt-5 flex gap-3 rounded-lg border border-amber-400/25 bg-amber-400/[.07] p-3.5 text-[13px]">
                <TriangleExclamationPoint className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" aria-hidden />
                <p className="text-muted"><strong className="font-medium text-amber-200">Hidden risk:</strong> {joinList(result.hidden_risk.groups_near_limit.map(groupLabel))} are all at 80%+ of their limit. The number only shows the worst one.</p>
              </div>
            ) : (
              <div className="mt-5 flex gap-3 rounded-lg border border-accent/25 bg-accent/[.07] p-3.5 text-[13px]">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden />
                <p className="text-muted">No hidden risk: fewer than two pollutant groups are near their limits.</p>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  )
}
