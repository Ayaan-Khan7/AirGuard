import { ChevronDown, Flame, Layers, TrendingDown } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router'
import { CartesianGrid, Line, LineChart, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useDiwali, useHiddenRisk, useHiddenRiskMatrix, useLockdown } from '../api/hooks'
import type { HiddenRiskMatrix, Season } from '../api/types'
import { Card, Loading, PageHeader, Pills, QueryView } from '../components/ui'
import { cityLabel, pollutantLabel } from '../lib/aqi'
import { CHART } from '../lib/chart'

const TOPICS = ['Hidden risk', 'Lockdown', 'Diwali'] as const
type Topic = (typeof TOPICS)[number]

export function Insights() {
  const [params, setParams] = useSearchParams()
  const topic = (TOPICS as readonly string[]).includes(params.get('t') ?? '') ? (params.get('t') as Topic) : 'Hidden risk'
  return (
    <>
      <PageHeader eyebrow="Analysis" title="Insights" intro="Three findings from five years of India's air quality records."
        actions={<Pills label="Topic" options={TOPICS} value={topic} onChange={(t) => setParams({ t }, { replace: true })} />} />
      {topic === 'Hidden risk' && <HiddenRiskStory />}
      {topic === 'Lockdown' && <LockdownStory />}
      {topic === 'Diwali' && <DiwaliStory />}
    </>
  )
}

/** The headline figure of each story: one big number with its context. */
function Headline({ icon, kicker, value, children, foot }: { icon: ReactNode; kicker: string; value: ReactNode; children: ReactNode; foot?: ReactNode }) {
  return (
    <Card className="relative overflow-hidden lg:col-span-2">
      <div aria-hidden className="pointer-events-none absolute -top-24 -right-20 h-56 w-56 rounded-full bg-accent/10 blur-3xl" />
      <div className="relative">
        <p className="flex items-center gap-2 text-[13px] text-muted">
          <span className="flex h-7 w-7 items-center justify-center rounded-md border border-accent/25 bg-accent/10 text-accent [&>svg]:h-4 [&>svg]:w-4" aria-hidden>{icon}</span>
          {kicker}
        </p>
        <p className="mt-5 font-display text-5xl font-semibold tracking-tight text-fg tabular-nums">{value}</p>
        <p className="mt-2 text-[15px] leading-relaxed text-muted">{children}</p>
        {foot && <div className="mt-6 border-t border-line pt-4">{foot}</div>}
      </div>
    </Card>
  )
}

/* ------------------------------------------------------------------ hidden risk */

const comboLabel = (combo: string) => combo.split('+').map((p) => (p === 'PM' ? 'PM' : pollutantLabel(p))).join(' + ')

function HiddenRiskStory() {
  const overall = useHiddenRisk()
  const matrix = useHiddenRiskMatrix()
  return (
    <div className="space-y-5">
      <div className="grid gap-5 lg:grid-cols-5">
        <QueryView query={overall}>
          {(o) => (
            <Headline icon={<Layers />} kicker={matrix.data ? `Across ${matrix.data.cities.length} cities` : 'Across India'} value={`${Math.round(o.stats.pct_of_ok_days ?? 0)}%`}
              foot={<>
                <p className="text-xs text-subtle">Most common pairs</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {o.top_combinations.slice(0, 3).map((c) => (
                    <span key={c.near_combo} className="rounded-md border border-line bg-raised px-2 py-1 text-xs text-fg">
                      {comboLabel(c.near_combo)} <span className="text-subtle">· {Math.round(c.pct_of_hidden_days)}%</span>
                    </span>
                  ))}
                </div>
              </>}>
              of "Satisfactory" or "Moderate" days were hidden-risk days.
            </Headline>
          )}
        </QueryView>
        <Card className="lg:col-span-3" title="The AQI only shows the worst pollutant">
          <ol className="space-y-4">
            {[
              ['One number', 'India\'s AQI checks each pollutant, then reports only the highest one.'],
              ['Several near the limit', 'So a day can be called "Moderate" while two or three pollutants are close to their limits together.'],
              ['Hidden-risk day', 'An "okay" label, but 2+ pollutant groups at 80% or more of their limit. PM2.5 and PM10 count as one group.'],
            ].map(([title, text], i) => (
              <li key={i} className="flex gap-4">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-line-strong font-display text-xs font-semibold text-fg">{i + 1}</span>
                <div>
                  <p className="text-sm font-medium text-fg">{title}</p>
                  <p className="mt-0.5 text-sm leading-relaxed text-muted">{text}</p>
                </div>
              </li>
            ))}
          </ol>
        </Card>
      </div>
      <Card title="Which cities hide the most risk?" subtitle="Share of each city's okay days that were hidden-risk days. Select a city for details.">
        <QueryView query={matrix} isEmpty={(m) => m.cells.length === 0}>
          {(m) => <CityRanking matrix={m} />}
        </QueryView>
      </Card>
    </div>
  )
}

const SEASONS = ['All year', 'Winter', 'Pre-monsoon', 'Monsoon', 'Post-monsoon'] as const
type SeasonChoice = (typeof SEASONS)[number]

function CityRanking({ matrix }: { matrix: HiddenRiskMatrix }) {
  const [season, setSeason] = useState<SeasonChoice>('All year')
  const [open, setOpen] = useState<string>()
  const rows = matrix.cities.map((city) => {
    const cells = matrix.cells.filter((c) => c.city === city && c.pct_of_ok_days != null && (season === 'All year' || c.season === (season as Season)))
    const n = cells.reduce((a, c) => a + c.n_ok_days, 0)
    // "All year" = seasons combined, weighted by how many okay days each season had.
    const pct = n ? cells.reduce((a, c) => a + (c.pct_of_ok_days ?? 0) * c.n_ok_days, 0) / n : null
    return { city, pct, n }
  }).filter((r): r is { city: string; pct: number; n: number } => r.pct != null).sort((a, b) => b.pct - a.pct)
  const max = Math.max(...rows.map((r) => r.pct), 1)
  return (
    <>
      <Pills label="Season" options={SEASONS} value={season} onChange={setSeason} />
      <ul className="mt-5 divide-y divide-line">
        {rows.map((r, i) => (
          <li key={r.city}>
            <button onClick={() => setOpen(open === r.city ? undefined : r.city)} aria-expanded={open === r.city}
              className="group grid w-full grid-cols-[1.5rem_7.5rem_1fr_3.5rem_1rem] items-center gap-3 rounded-md px-1 py-2.5 text-left text-[13px] transition-colors hover:bg-raised/50 sm:grid-cols-[1.5rem_11rem_1fr_4rem_1rem]">
              <span className="tabular-nums text-subtle">{i + 1}</span>
              <span className="truncate font-medium text-fg">{cityLabel(r.city)}</span>
              <span className="h-1.5 rounded-full bg-raised">
                <span className="block h-full rounded-full bg-gradient-to-r from-accent-2/70 to-accent" style={{ width: `${(r.pct / max) * 100}%` }} />
              </span>
              <span className="text-right font-medium tabular-nums text-fg">
                {Math.round(r.pct)}%{r.n < 100 && <span className="text-subtle" title="Fewer than 100 okay days: small sample">*</span>}
              </span>
              <ChevronDown className={`h-4 w-4 text-subtle transition-transform group-hover:text-muted ${open === r.city ? 'rotate-180' : ''}`} aria-hidden />
            </button>
            {open === r.city && <CityCombos city={r.city} />}
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-subtle">* fewer than 100 okay days, so treat with caution.</p>
    </>
  )
}

function CityCombos({ city }: { city: string }) {
  const q = useHiddenRisk(city)
  if (q.isPending) return <Loading />
  if (!q.data?.top_combinations.length) return <p className="pb-3 pl-10 text-[13px] text-subtle">No hidden-risk days recorded.</p>
  return (
    <div className="animate-fade-up mb-3 ml-9 flex flex-wrap items-center gap-1.5 rounded-lg border border-line bg-raised/40 p-3">
      <span className="mr-1 text-xs text-subtle">Usually high together</span>
      {q.data.top_combinations.slice(0, 4).map((c) => (
        <span key={c.near_combo} className="rounded-md border border-line bg-surface px-2 py-0.5 text-xs text-fg">
          {comboLabel(c.near_combo)} <span className="text-subtle">· {c.n_days} days</span>
        </span>
      ))}
    </div>
  )
}

/* ------------------------------------------------------------------ lockdown */

type LockdownRow = { pollutant: string; median_raw_change_pct: number | null; median_adjusted_change_pct: number | null; n_cities: number }

function LockdownStory() {
  const q = useLockdown()
  return (
    <QueryView query={q}>
      {(p) => {
        const rows = (p.data as { summary: LockdownRow[] }).summary.filter((r) => r.median_raw_change_pct != null)
        const pm = rows.find((r) => r.pollutant === 'PM2.5')
        const scale = Math.max(...rows.flatMap((r) => [Math.abs(r.median_raw_change_pct ?? 0), Math.abs(r.median_adjusted_change_pct ?? 0)]), 1)
        return (
          <div className="grid gap-5 lg:grid-cols-5">
            {pm && (
              <Headline icon={<TrendingDown />} kicker="COVID-19 lockdown · 25 Mar – 31 May 2020" value={`−${Math.round(Math.abs(pm.median_raw_change_pct ?? 0))}%`}
                foot={<p className="text-sm leading-relaxed text-muted">
                  But early 2020 was <span className="text-fg">already cleaner</span> before the lockdown began. Allowing for that,
                  the lockdown's own effect is closer to <span className="font-medium text-accent">−{Math.round(Math.abs(pm.median_adjusted_change_pct ?? 0))}%</span>.
                </p>}>
                PM2.5 compared with the same weeks in 2018–19.
              </Headline>
            )}
            <Card className="lg:col-span-3" title="Change for each pollutant" subtitle="Typical city"
              actions={<div className="flex items-center gap-3 text-[11px] text-subtle">
                <span className="flex items-center gap-1.5"><span className="h-1.5 w-3 rounded-full bg-accent/35" />Raw</span>
                <span className="flex items-center gap-1.5"><span className="h-1.5 w-3 rounded-full bg-accent" />Adjusted</span>
              </div>}>
              <ul className="space-y-4">
                {rows.map((r) => (
                  <li key={r.pollutant}>
                    <div className="flex justify-between text-[13px]">
                      <span className="font-medium text-fg">{pollutantLabel(r.pollutant)}</span>
                      <span className="tabular-nums text-subtle">{signed(r.median_raw_change_pct)} raw · <span className="font-medium text-fg">{signed(r.median_adjusted_change_pct)}</span> adjusted</span>
                    </div>
                    <DivergingBar value={r.median_raw_change_pct} scale={scale} light />
                    <DivergingBar value={r.median_adjusted_change_pct} scale={scale} />
                  </li>
                ))}
              </ul>
              <p className="mt-5 border-t border-line pt-4 text-[13px] text-subtle">Ozone often rises when traffic falls: there is less exhaust gas to break it down. Weather isn't controlled for.</p>
            </Card>
          </div>
        )
      }}
    </QueryView>
  )
}

const signed = (v: number | null) => (v == null ? '–' : `${v > 0 ? '+' : ''}${Math.round(v)}%`)

/** A bar growing left (decrease, emerald) or right (increase, rose) from a centre line. */
function DivergingBar({ value, scale, light = false }: { value: number | null; scale: number; light?: boolean }) {
  const v = value ?? 0
  const w = (Math.abs(v) / scale) * 50
  const color = v < 0 ? (light ? 'rgb(52 211 153 / .35)' : '#34d399') : (light ? 'rgb(251 113 133 / .35)' : '#fb7185')
  return (
    <div className="relative mt-1.5 h-1.5">
      <span aria-hidden className="absolute -inset-y-1 left-1/2 w-px bg-line-strong" />
      <span className="absolute inset-y-0 rounded-full" style={{ backgroundColor: color, width: `${w}%`, left: v < 0 ? `${50 - w}%` : '50%' }} />
    </div>
  )
}

/* ------------------------------------------------------------------ diwali */

type DiwaliRow = { pollutant: string; median_ratio_day_after: number | null }
type CurvePoint = { pollutant: string; offset: number; median_relative: number }
const DIWALI_LINES: Record<string, string> = { 'PM2.5': '#34d399', PM10: '#2dd4bf', SO2: '#a78bfa' }

function DiwaliStory() {
  const q = useDiwali()
  return (
    <QueryView query={q}>
      {(p) => {
        const data = p.data as { summary: DiwaliRow[]; curve: CurvePoint[] }
        const pm = data.summary.find((r) => r.pollutant === 'PM2.5')
        const byOffset = new Map<number, Record<string, number>>()
        data.curve.filter((c) => c.pollutant in DIWALI_LINES && Math.abs(c.offset) <= 10).forEach((c) => {
          const row = byOffset.get(c.offset) ?? { offset: c.offset }
          row[c.pollutant] = c.median_relative
          byOffset.set(c.offset, row)
        })
        const curve = [...byOffset.values()].sort((a, b) => a.offset - b.offset)
        return (
          <div className="grid gap-5 lg:grid-cols-5">
            <Headline icon={<Flame />} kicker="Diwali · 2015–2019" value={pm?.median_ratio_day_after != null ? `${pm.median_ratio_day_after.toFixed(1)}×` : '–'}
              foot={<p className="text-sm leading-relaxed text-muted">
                It's a <span className="text-fg">one-night spike</span> from fireworks, not a week-long rise. Days with no festival don't show anything like it.
              </p>}>
              the usual PM2.5 on the day after Diwali, in a typical city.
            </Headline>
            <Card className="lg:col-span-3" title="Around Diwali night" subtitle="1× = a normal day for that city"
              actions={<div className="flex flex-wrap justify-end gap-3 text-[11px] text-subtle">
                {Object.entries(DIWALI_LINES).map(([k, color]) => (
                  <span key={k} className="flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: color }} />{pollutantLabel(k)}</span>
                ))}
              </div>}>
              <div className="h-72" role="img" aria-label="Line chart of pollution around Diwali compared with normal">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={curve} margin={{ top: 8, right: 8, left: -14, bottom: 0 }}>
                    <ReferenceArea x1={-0.5} x2={1.5} fill={CHART.accent} fillOpacity={0.06} />
                    <CartesianGrid stroke={CHART.grid} vertical={false} />
                    <ReferenceLine y={1} stroke="#2a3754" strokeDasharray="4 4" />
                    <XAxis dataKey="offset" type="number" domain={[-10, 10]} ticks={[-10, -5, 0, 5, 10]} tick={CHART.axis} dy={6}
                      tickLine={false} axisLine={false} tickFormatter={(d: number) => (d === 0 ? 'Diwali' : `${d > 0 ? '+' : ''}${d}d`)} />
                    <YAxis tick={CHART.axis} tickLine={false} axisLine={false} domain={['auto', 'auto']} tickFormatter={(v: number) => `${v}×`} />
                    <Tooltip {...CHART.tooltip}
                      formatter={(v, n) => [`${Number(v).toFixed(2)}×`, pollutantLabel(String(n))]}
                      labelFormatter={(d) => (Number(d) === 0 ? 'Diwali' : `${Number(d) > 0 ? Number(d) + ' days after' : -Number(d) + ' days before'}`)} />
                    {Object.entries(DIWALI_LINES).map(([k, color]) => (
                      <Line key={k} dataKey={k} stroke={color} strokeWidth={1.8} dot={false} isAnimationActive={false}
                        activeDot={{ r: 4, fill: color, stroke: '#070c17', strokeWidth: 2 }} />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </Card>
          </div>
        )
      }}
    </QueryView>
  )
}
