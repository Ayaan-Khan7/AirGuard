import { Link } from 'react-router'
import { ApiError } from '../api/client'
import { useLive } from '../api/hooks'
import { CategoryBadge, Loading, PageHeader } from '../components/ui'
import { categoryOf, cityLabel, pollutantLabel, timeAgo } from '../lib/aqi'

/** Bengaluru first; then other large cities in the dataset. */
const MAJOR_CITIES = ['Bengaluru', 'Delhi', 'Mumbai', 'Chennai', 'Kolkata', 'Hyderabad']

/**
 * Hours since the station's last reading, when EVERY provider failed only because
 * its data was too old. The backend's 502 detail lists errors such as
 * "waqi: data is 77.3 h old". Returns null for any other kind of failure.
 */
function staleHours(detail: unknown): number | null {
  if (!detail || typeof detail !== 'object' || !('errors' in detail) || !Array.isArray(detail.errors)) return null
  const hours = detail.errors.map((e) => /data is ([\d.]+) h old/.exec(String(e))?.[1])
  if (!hours.length || hours.some((h) => h === undefined)) return null
  return Math.min(...hours.map(Number))
}

function liveErrorText(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 503) return 'Live data is not switched on for this server yet.'
    if (error.status === 429) return 'Too many requests. Please wait a minute and refresh.'
    if (error.status === 502) {
      const hours = staleHours(error.detail)
      if (hours !== null) {
        const age = hours < 48 ? `${Math.round(hours)} hours` : `${Math.round(hours / 24)} days`
        return `No current reading: this city's monitoring station last reported about ${age} ago.`
      }
      return 'The live data providers did not respond. Try again later.'
    }
  }
  return error instanceof Error ? error.message : 'Could not load live data.'
}

function LiveCard({ city }: { city: string }) {
  const live = useLive(city)
  const cpcb = live.data?.cpcb
  const cat = cpcb?.aqi != null ? categoryOf(cpcb.aqi) : undefined
  return (
    <article
      aria-busy={live.isPending}
      className="flex flex-col rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgb(15_23_42/0.04),0_8px_24px_-12px_rgb(15_23_42/0.08)] sm:p-6"
    >
      <h2 className="text-lg font-bold text-ink-900">{cityLabel(city)}</h2>
      {live.isPending && <Loading label="Fetching live readings…" />}
      {live.error && (
        <div className="mt-4 text-sm text-slate-600">
          <p>{liveErrorText(live.error)}</p>
          <button onClick={() => live.refetch()}
            className="mt-3 rounded-full border border-slate-300 px-4 py-1.5 font-medium text-slate-700 transition hover:bg-slate-100">
            Try again
          </button>
        </div>
      )}
      {live.data && cpcb && (
        <>
          <div className="mt-4 flex items-end gap-3">
            <span className="font-display text-5xl font-extrabold tabular-nums text-ink-900">{cpcb.aqi ?? '–'}</span>
            <span className="pb-1"><CategoryBadge category={cpcb.category} /></span>
          </div>
          {cpcb.valid ? (
            <p className="mt-3 text-sm text-slate-700">
              Driven by <strong>{pollutantLabel(cpcb.dominant ?? '')}</strong>
              {cat && <span className="mt-1 block text-slate-500">{cat.advice}.</span>}
            </p>
          ) : (
            <p className="mt-3 text-sm text-slate-700">Not enough pollutants reported for a valid AQI ({cpcb.reason}).</p>
          )}
          {cpcb.hidden_risk.flag && (
            <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200 ring-inset">
              ⚠ Hidden risk: {cpcb.hidden_risk.groups_near_limit.join(' + ')} are all near or above their limits.
            </p>
          )}
          <dl className="mt-auto space-y-0.5 pt-4 text-xs text-slate-500">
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

export function Live() {
  return (
    <>
      <PageHeader eyebrow="Right now" title="Live air quality"
        intro={<>Current readings for major Indian cities, with the AQI recomputed by the official CPCB method.</>} />
      <div role="note" className="mb-6 rounded-2xl border border-amber-200 bg-amber-50/70 p-4 text-sm text-amber-950">
        <strong>Live data is provisional.</strong> It uses the latest readings, while the official CPCB AQI averages
        over 24 hours (8 hours for CO and O₃). WAQI values are converted back from the US EPA scale, so they are
        estimates. Use the official CPCB bulletin for decisions.
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {MAJOR_CITIES.map((c) => <LiveCard key={c} city={c} />)}
      </div>
      <p className="mt-6 text-sm text-slate-600">
        Want history instead? Open the <Link className="font-medium text-brand-700 underline" to="/explore">City Explorer</Link>.
      </p>
    </>
  )
}
