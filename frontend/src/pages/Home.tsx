import { Link } from 'react-router'
import { ApiError } from '../api/client'
import { useLive } from '../api/hooks'
import { CategoryBadge, Loading, PageHeader } from '../components/ui'
import { categoryOf, cityLabel, pollutantLabel, timeAgo } from '../lib/aqi'

/** Bengaluru first, as requested; then other large cities in the dataset. */
const MAJOR_CITIES = ['Bengaluru', 'Delhi', 'Mumbai', 'Chennai', 'Kolkata', 'Hyderabad']

function liveErrorText(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 503) return 'Live data is not switched on for this server yet.'
    if (error.status === 429) return 'Too many requests. Please wait a minute and refresh.'
    if (error.status === 502) return 'The live data providers did not respond. Try again later.'
  }
  return error instanceof Error ? error.message : 'Could not load live data.'
}

function LiveCard({ city }: { city: string }) {
  const live = useLive(city)
  const cat = live.data?.cpcb.aqi != null ? categoryOf(live.data.cpcb.aqi) : undefined
  return (
    <article className="flex flex-col rounded-xl border border-slate-200 bg-white p-4 shadow-sm" aria-busy={live.isPending}>
      <h2 className="text-lg font-semibold text-slate-900">{cityLabel(city)}</h2>
      {live.isPending && <Loading label="Fetching live readings…" />}
      {live.error && (
        <div className="mt-3 text-sm text-slate-700">
          <p>{liveErrorText(live.error)}</p>
          <button onClick={() => live.refetch()} className="mt-2 text-sky-700 underline">Retry</button>
        </div>
      )}
      {live.data && (
        <>
          <div className="mt-3 flex items-end gap-3">
            <span className="text-5xl font-bold tabular-nums text-slate-900">
              {live.data.cpcb.aqi ?? '–'}
            </span>
            <div className="pb-1">
              <CategoryBadge category={live.data.cpcb.category} />
            </div>
          </div>
          {live.data.cpcb.valid ? (
            <p className="mt-2 text-sm text-slate-700">
              Driven by <strong>{pollutantLabel(live.data.cpcb.dominant ?? '')}</strong>
              {cat && <span className="block text-slate-600">{cat.advice}.</span>}
            </p>
          ) : (
            <p className="mt-2 text-sm text-slate-700">Not enough pollutants reported for a valid AQI ({live.data.cpcb.reason}).</p>
          )}
          {live.data.cpcb.hidden_risk.flag && (
            <p className="mt-2 rounded-md bg-amber-50 px-2 py-1 text-sm text-amber-900">
              ⚠ Hidden risk: {live.data.cpcb.hidden_risk.groups_near_limit.join(' + ')} are all near or above their limits.
            </p>
          )}
          <dl className="mt-auto pt-3 text-xs text-slate-500">
            <div>
              <dt className="inline">Last updated: </dt>
              <dd className="inline">
                {timeAgo(live.data.measured_at)}
                {live.data.measured_at && ` (${new Date(live.data.measured_at).toLocaleString()})`}
              </dd>
            </div>
            <div>
              <dt className="inline">Source: </dt>
              <dd className="inline">{live.data.provider === 'waqi' ? 'WAQI' : 'OpenAQ'}: {live.data.stations.join(', ')}</dd>
            </div>
          </dl>
        </>
      )}
    </article>
  )
}

export function Home() {
  return (
    <>
      <PageHeader
        title="Live air quality"
        intro={<>Current readings for major Indian cities, with the AQI recomputed by the official CPCB method.</>}
      />
      <div role="note" className="mb-6 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
        <strong>Live data is provisional.</strong> It uses the latest readings, while the official CPCB AQI averages
        over 24 hours (8 hours for CO and O₃). WAQI values are converted back from the US EPA scale, so they are
        estimates. Use the official CPCB bulletin for decisions.
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {MAJOR_CITIES.map((c) => <LiveCard key={c} city={c} />)}
      </div>
      <p className="mt-6 text-sm text-slate-600">
        Want history instead? Open the <Link className="text-sky-700 underline" to="/explore">City Explorer</Link>.
      </p>
    </>
  )
}
