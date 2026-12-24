import { CalendarDays, Gauge as GaugeIcon, TriangleExclamationPoint } from 'lucide-react'
import type { ReactNode } from 'react'
import { useSearchParams } from 'react-router'
import { Area, AreaChart, CartesianGrid, ReferenceArea, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useCities, useSummary, useTimeseries } from '../api/hooks'
import type { Pollutant } from '../api/types'
import { Card, CategoryBadge, ErrorState, Loading, PageHeader, Pills, QueryView, SearchSelect, Skeleton } from '../components/ui'
import { CATEGORIES, MONTHS, POLLUTANT_INFO, categoryOf, cityLabel, pollutantLabel } from '../lib/aqi'
import { CHART } from '../lib/chart'
import { citySearchNames } from '../lib/cities'

const MEASURES = ['aqi', 'PM2.5', 'PM10', 'NO2', 'O3_8h', 'CO_8h'] as const satisfies readonly Pollutant[]
type Measure = (typeof MEASURES)[number]
const MEASURE_LABEL: Record<Measure, string> = { aqi: 'AQI', 'PM2.5': 'PM2.5', PM10: 'PM10', NO2: 'NO₂', O3_8h: 'O₃', CO_8h: 'CO' }
const YEARS = ['All', '2015', '2016', '2017', '2018', '2019', '2020'] as const
type Year = (typeof YEARS)[number]

export function Cities() {
  const [params, setParams] = useSearchParams()
  const city = params.get('city') ?? 'Delhi'
  const measure = (MEASURES as readonly string[]).includes(params.get('m') ?? '') ? (params.get('m') as Measure) : 'aqi'
  const year = (YEARS as readonly string[]).includes(params.get('y') ?? '') ? (params.get('y') as Year) : '2019'
  const cities = useCities()

  // Choices live in the URL, so a view can be bookmarked or shared.
  const update = (changes: Record<string, string>) => {
    const next = new URLSearchParams(params)
    Object.entries(changes).forEach(([k, v]) => next.set(k, v))
    setParams(next, { replace: true })
  }

  return (
    <>
      <PageHeader eyebrow="History · 2015–2020" title="Explore a city" intro="How clean or polluted a city's air was, day by day."
        actions={<SearchSelect label="City" value={city} options={cities.data?.cities.map((c) => c.name) ?? [city]}
          onChange={(c) => update({ city: c })} render={cityLabel} otherNames={citySearchNames} disabled={!cities.data} placeholder="Search 26 cities…" />} />

      <Summary city={city} />

      <Card className="mt-5" padded={false}>
        <div className="flex flex-col gap-3 border-b border-line p-4 sm:px-6 xl:flex-row xl:items-center xl:justify-between">
          <Pills label="What to show" options={MEASURES} value={measure} onChange={(m) => update({ m })} render={(m) => MEASURE_LABEL[m]} />
          <Pills label="Year" options={YEARS} value={year} onChange={(y) => update({ y })} render={(y) => (y === 'All' ? 'All years' : y)} />
        </div>
        <div className="p-4 sm:p-6"><Chart city={city} measure={measure} year={year} /></div>
      </Card>
    </>
  )
}

function Chart({ city, measure, year }: { city: string; measure: Measure; year: Year }) {
  const range = year === 'All' ? {} : { from: `${year}-01-01`, to: `${year}-12-31` }
  const [q] = useTimeseries(city, [measure], range.from, range.to)
  const info = POLLUTANT_INFO[measure]
  const label = MEASURE_LABEL[measure]
  if (q.isPending) return <div className="h-80"><Loading /></div>
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  const points = q.data?.points ?? []
  const values = points.map((p) => p.value).filter((v): v is number => v != null)
  if (!values.length) {
    return <p className="flex h-80 items-center justify-center text-center text-sm text-subtle">{label} wasn't measured in {cityLabel(city)}{year !== 'All' && ` in ${year}`}.</p>
  }
  const avg = values.reduce((a, b) => a + b, 0) / values.length
  const isAqi = measure === 'aqi'
  const top = Math.max(...values)
  return (
    <>
      <div className="mb-4 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="text-[13px] text-subtle">Average {label}{year !== 'All' && ` in ${year}`}</span>
        <span className="font-display text-xl font-semibold tabular-nums text-fg">{isAqi ? Math.round(avg) : avg.toFixed(1)}</span>
        {isAqi ? <CategoryBadge aqi={Math.round(avg)} size="sm" /> : <span className="text-[13px] text-subtle">{info.unit}</span>}
      </div>
      <div className="h-80" role="img" aria-label={`Area chart of daily ${label} in ${city}`}>
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={points} margin={{ top: 4, right: 4, bottom: 0, left: -12 }}>
            <defs>
              <linearGradient id="area-fill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={CHART.accent} stopOpacity={0.28} />
                <stop offset="100%" stopColor={CHART.accent} stopOpacity={0} />
              </linearGradient>
            </defs>
            {/* For the AQI, faint category bands show what each level means. */}
            {isAqi && CATEGORIES.filter((c) => c.min <= top).map((c) => (
              <ReferenceArea key={c.name} y1={c.min} y2={c.max + 1} fill={c.bg} fillOpacity={0.05} stroke="none" ifOverflow="hidden" />
            ))}
            <CartesianGrid stroke={CHART.grid} vertical={false} />
            <XAxis dataKey="date" tick={CHART.axis} minTickGap={50} tickLine={false} axisLine={false} dy={6}
              tickFormatter={(d: string) => (year === 'All' ? d.slice(0, 4) : MONTHS[Number(d.slice(5, 7)) - 1])} />
            <YAxis tick={CHART.axis} width={44} tickLine={false} axisLine={false} />
            <Tooltip {...CHART.tooltip}
              labelFormatter={(d) => new Date(String(d)).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
              formatter={(v) => [isAqi ? `${v} · ${categoryOf(Number(v)).name}` : `${v} ${info.unit}`, label]} />
            <Area type="monotone" dataKey="value" stroke={CHART.accent} strokeWidth={year === 'All' ? 1.2 : 1.6}
              fill="url(#area-fill)" dot={false} activeDot={{ r: 4, fill: CHART.accent, stroke: '#000000', strokeWidth: 2 }} isAnimationActive={false} />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      {!isAqi && <p className="mt-3 text-xs text-subtle">{label}: {info.averaging}, {info.unit}.</p>}
    </>
  )
}

function Summary({ city }: { city: string }) {
  const summary = useSummary(city)
  if (summary.isPending) {
    return <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-32 rounded-xl" />)}</div>
  }
  return (
    <QueryView query={summary}>
      {(s) => {
        const dominant = Object.entries(s.dominant_share_pct).sort((a, b) => b[1] - a[1]).slice(0, 3)
        return (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard icon={<GaugeIcon />} label="Typical AQI" hint="All years, 2015–2020">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="font-display text-[28px] font-semibold tabular-nums text-fg">{s.median_aqi != null ? Math.round(s.median_aqi) : '–'}</span>
                {s.median_aqi != null && <CategoryBadge aqi={s.median_aqi} size="sm" />}
              </div>
            </StatCard>
            <StatCard icon={<CalendarDays />} label="Worst month" hint={s.worst_month ? `Typical AQI ${s.worst_month.median_aqi}` : undefined}>
              <span className="font-display text-[28px] font-semibold text-fg">{s.worst_month ? MONTHS[s.worst_month.month - 1] : '–'}</span>
            </StatCard>
            <StatCard icon={<TriangleExclamationPoint />} label="Hidden-risk days" hint={`of its "okay" days`}>
              <span className="font-display text-[28px] font-semibold tabular-nums text-fg">
                {s.hidden_risk?.pct_of_ok_days != null ? `${Math.round(s.hidden_risk.pct_of_ok_days)}%` : '–'}
              </span>
            </StatCard>
            <StatCard label="Main pollutant" hint="Which one usually set the AQI">
              <ol className="space-y-1">
                {dominant.map(([name, pct], i) => (
                  <li key={name} className="flex items-center justify-between text-[13px]">
                    <span className={i === 0 ? 'font-medium text-fg' : 'text-muted'}>{pollutantLabel(name)}</span>
                    <span className="tabular-nums text-subtle">{Math.round(pct)}%</span>
                  </li>
                ))}
              </ol>
            </StatCard>
            <Card className="sm:col-span-2 lg:col-span-4" title="How often each level" subtitle={`Share of days with a valid AQI in ${cityLabel(city)}, 2015–2020`}>
              <div className="flex h-2.5 gap-0.5 overflow-hidden rounded-full">
                {CATEGORIES.map((c) => {
                  const pct = s.category_share_pct[c.name] ?? 0
                  return pct > 0 ? <span key={c.name} title={`${c.name}: ${pct.toFixed(1)}%`} style={{ width: `${pct}%`, backgroundColor: c.bg }} /> : null
                })}
              </div>
              <ul className="mt-4 grid grid-cols-2 gap-x-8 gap-y-2 text-[13px] sm:grid-cols-3">
                {CATEGORIES.map((c) => (
                  <li key={c.name} className="flex items-center gap-2">
                    <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: c.bg }} aria-hidden />
                    <span className="whitespace-nowrap text-muted">{c.name}</span>
                    <span className="ml-auto tabular-nums font-medium text-fg">{Math.round(s.category_share_pct[c.name] ?? 0)}%</span>
                  </li>
                ))}
              </ul>
            </Card>
          </div>
        )
      }}
    </QueryView>
  )
}

function StatCard({ label, hint, icon, children }: { label: string; hint?: string; icon?: ReactNode; children: ReactNode }) {
  return (
    <Card>
      <p className="flex items-center gap-2 text-[13px] text-subtle">
        {icon && <span className="text-fg [&>svg]:h-4 [&>svg]:w-4" aria-hidden>{icon}</span>}{label}
      </p>
      <div className="mt-3">{children}</div>
      {hint && <p className="mt-1.5 text-xs text-subtle">{hint}</p>}
    </Card>
  )
}
