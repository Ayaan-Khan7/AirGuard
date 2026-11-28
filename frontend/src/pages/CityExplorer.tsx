import { useSearchParams } from 'react-router'
import { Bar, BarChart, CartesianGrid, LabelList, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useCities, useSummary, useTimeseries } from '../api/hooks'
import type { Pollutant } from '../api/types'
import { CitySelect } from '../components/CitySelect'
import { Card, CategoryBadge, ErrorState, Loading, PageHeader, QueryView } from '../components/ui'
import { CATEGORIES, MONTHS, POLLUTANT_INFO, cityLabel, pollutantLabel } from '../lib/aqi'

const SERIES: Pollutant[] = ['aqi', 'PM2.5', 'PM10', 'NO2', 'SO2', 'CO_8h', 'O3_8h', 'NH3']

export function CityExplorer() {
  const [params, setParams] = useSearchParams()
  const city = params.get('city') ?? 'Bengaluru'
  const selected = (params.get('p')?.split(',').filter((p): p is Pollutant => SERIES.includes(p as Pollutant))) ?? ['aqi', 'PM2.5']
  const from = params.get('from') ?? undefined
  const to = params.get('to') ?? undefined
  const cities = useCities()
  const range = cities.data?.cities.find((c) => c.name === city)

  // Keep choices in the URL, so a view can be bookmarked or shared.
  const update = (changes: Record<string, string | undefined>) => {
    const next = new URLSearchParams(params)
    Object.entries(changes).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)))
    setParams(next, { replace: true })
  }
  const toggle = (p: Pollutant) => {
    const next = selected.includes(p) ? selected.filter((x) => x !== p) : [...selected, p]
    update({ p: next.join(',') || undefined })
  }

  return (
    <>
      <PageHeader title="City Explorer" intro="Daily history (2015–2020) of the AQI and each pollutant, and which pollutant usually sets the AQI." />
      <Card className="mb-6">
        <div className="grid gap-4 sm:grid-cols-3">
          <CitySelect value={city} onChange={(c) => update({ city: c, from: undefined, to: undefined })} />
          <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
            From
            <input type="date" value={from ?? ''} min={range?.first_date} max={to ?? range?.last_date}
              onChange={(e) => update({ from: e.target.value || undefined })}
              className="rounded-md border border-slate-300 px-3 py-2 text-base" />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
            To
            <input type="date" value={to ?? ''} min={from ?? range?.first_date} max={range?.last_date}
              onChange={(e) => update({ to: e.target.value || undefined })}
              className="rounded-md border border-slate-300 px-3 py-2 text-base" />
          </label>
        </div>
        <fieldset className="mt-4">
          <legend className="text-sm font-medium text-slate-700">Show</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {SERIES.map((p) => (
              <label key={p} className={`cursor-pointer rounded-full border px-3 py-1 text-sm ${selected.includes(p) ? 'border-sky-700 bg-sky-700 text-white' : 'border-slate-300 bg-white text-slate-700'}`}>
                <input type="checkbox" className="sr-only" checked={selected.includes(p)} onChange={() => toggle(p)} />
                {pollutantLabel(p)}
              </label>
            ))}
          </div>
        </fieldset>
      </Card>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Series city={city} pollutants={selected} from={from} to={to} />
        </div>
        <div className="space-y-6">
          <Summary city={city} />
        </div>
      </div>
    </>
  )
}

/** One small chart per pollutant: each has its own unit and y-axis (never two scales on one chart). */
function Series({ city, pollutants, from, to }: { city: string; pollutants: Pollutant[]; from?: string; to?: string }) {
  const queries = useTimeseries(city, pollutants, from, to)
  if (!pollutants.length) return <Card><p className="text-slate-600">Select at least one series above.</p></Card>
  return (
    <>
      {queries.map((q, i) => {
        const p = pollutants[i]
        const info = POLLUTANT_INFO[p]
        return (
          <Card key={p} title={`${info.label} in ${cityLabel(city)}`} subtitle={`${info.averaging}, ${info.unit}`}>
            {q.isPending && <Loading />}
            {q.error && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
            {q.data && (q.data.points.every((pt) => pt.value === null) ? (
              <p className="py-6 text-center text-slate-600">{info.label} was not measured in {cityLabel(city)} in this period.</p>
            ) : (
              <div className="h-56" role="img" aria-label={`Line chart of daily ${info.label} for ${city}`}>
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={q.data.points} margin={{ top: 5, right: 10, bottom: 5, left: 5 }}>
                    <CartesianGrid stroke="#eceef1" vertical={false} />
                    <XAxis dataKey="date" tick={{ fontSize: 11 }} minTickGap={40} />
                    <YAxis tick={{ fontSize: 11 }} width={44}
                      label={{ value: info.unit, angle: -90, position: 'insideLeft', fontSize: 11 }} />
                    <Tooltip formatter={(v) => [`${v} ${info.unit}`, info.label]} />
                    <Line type="monotone" dataKey="value" stroke="#257de0" strokeWidth={1.5} dot={false} connectNulls={false} isAnimationActive={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            ))}
          </Card>
        )
      })}
    </>
  )
}

function Summary({ city }: { city: string }) {
  const summary = useSummary(city)
  return (
    <QueryView query={summary}>
      {(s) => {
        const dominant = Object.entries(s.dominant_share_pct)
          .map(([name, pct]) => ({ name: pollutantLabel(name), pct }))
          .sort((a, b) => b.pct - a.pct)
        return (
          <>
            <Card title="At a glance" subtitle={`${s.first_date} to ${s.last_date}, ${s.n_valid_aqi_days} days with a valid AQI`}>
              <dl className="grid grid-cols-2 gap-3 text-sm">
                <div><dt className="text-slate-500">Median AQI</dt><dd className="text-2xl font-bold">{s.median_aqi ?? '–'}</dd>
                  {s.median_aqi != null && <CategoryBadge aqi={s.median_aqi} size="sm" />}</div>
                <div><dt className="text-slate-500">Worst month (median)</dt>
                  <dd className="text-2xl font-bold">{s.worst_month ? MONTHS[s.worst_month.month - 1] : '–'}</dd>
                  {s.worst_month && <span className="text-slate-600">AQI {s.worst_month.median_aqi}</span>}</div>
                <div className="col-span-2"><dt className="text-slate-500">Hidden-risk days</dt>
                  <dd>{s.hidden_risk
                    ? <><strong>{s.hidden_risk.pct_of_ok_days}%</strong> of Satisfactory/Moderate days{s.hidden_risk.small_sample && ' (small sample)'}</>
                    : 'Not enough complete days'}</dd></div>
              </dl>
            </Card>
            <Card title="Days in each category">
              <ul className="space-y-1.5">
                {CATEGORIES.map((c) => (
                  <li key={c.name} className="flex items-center gap-2 text-sm">
                    <span className="w-24 shrink-0"><CategoryBadge category={c.name} size="sm" /></span>
                    <span className="h-3 rounded" style={{ width: `${s.category_share_pct[c.name] ?? 0}%`, backgroundColor: c.bg, outline: '1px solid rgb(0 0 0 / .1)' }} />
                    <span className="tabular-nums text-slate-700">{(s.category_share_pct[c.name] ?? 0).toFixed(1)}%</span>
                  </li>
                ))}
              </ul>
            </Card>
            <Card title="Dominant pollutant" subtitle="Which pollutant set the AQI (% of valid days)">
              <div className="h-56" role="img" aria-label="Bar chart of dominant pollutant shares">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={dominant} layout="vertical" margin={{ left: 10, right: 40 }}>
                    <XAxis type="number" domain={[0, 100]} unit="%" tick={{ fontSize: 11 }} />
                    <YAxis type="category" dataKey="name" width={60} tick={{ fontSize: 12 }} />
                    <Tooltip formatter={(v) => [`${v}%`, 'Share of days']} />
                    <Bar dataKey="pct" fill="#257de0" radius={[0, 4, 4, 0]} isAnimationActive={false}>
                      <LabelList dataKey="pct" position="right" formatter={(v) => `${v}%`} fontSize={11} />
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
          </>
        )
      }}
    </QueryView>
  )
}
