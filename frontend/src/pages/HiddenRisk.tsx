import { useState } from 'react'
import { useHiddenRisk, useHiddenRiskMatrix } from '../api/hooks'
import type { HiddenRiskMatrix } from '../api/types'
import { Card, PageHeader, QueryView } from '../components/ui'
import { cityLabel } from '../lib/aqi'

/** One-hue scale (light = few hidden-risk days, dark = many). Numbers are always printed too. */
function cellColor(pct: number | null): { bg: string; fg: string } {
  if (pct == null) return { bg: '#f5f7f8', fg: '#94a3b8' }
  const steps = ['#effcf9', '#c9f5ec', '#94eadb', '#57d7c5', '#12a092', '#0d6661', '#114441']
  const i = Math.min(steps.length - 1, Math.floor(pct / 10))
  return { bg: steps[i], fg: i >= 4 ? '#ffffff' : '#0f172a' }
}

export function HiddenRisk() {
  const overall = useHiddenRisk()
  const matrix = useHiddenRiskMatrix()
  const [city, setCity] = useState<string | undefined>()

  return (
    <>
      <PageHeader eyebrow="Analysis" title="Hidden risk" />
      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="What is a hidden-risk day?" className="lg:col-span-2">
          <div className="space-y-3 text-slate-700">
            <p>
              India's AQI looks at each pollutant separately and reports only the <strong>worst one</strong>. If
              PM2.5 is a bit high, the day might be called "Moderate", even when ozone or carbon monoxide is
              <em> also</em> close to its own safe limit at the same time.
            </p>
            <p>
              We call it a <strong>hidden-risk day</strong> when the official category is <strong>Satisfactory or
              Moderate</strong>, but <strong>two or more pollutants</strong> are at <strong>80% or more of their
              national standard</strong>. PM2.5 and PM10 count as one (they are the same kind of particle pollution).
            </p>
            <p className="text-sm text-slate-600">
              This is not a health model and not a criticism of the AQI's maths: CPCB uses the maximum on purpose.
              It shows information the single number leaves out. The exact percentage depends on the 80% threshold.
            </p>
          </div>
        </Card>
        <QueryView query={overall}>
          {(o) => (
            <Card title="Across all cities">
              <p className="font-display text-5xl font-extrabold text-slate-900">{o.stats.pct_of_ok_days}%</p>
              <p className="mt-1 text-slate-700">of Satisfactory/Moderate days were hidden-risk days
                ({o.stats.n_hidden.toLocaleString()} of {o.stats.n_ok_days.toLocaleString()}).</p>
              <p className="mt-3 text-sm text-slate-600">Most common pairs: {o.top_combinations.slice(0, 3)
                .map((c) => `${c.near_combo} (${c.pct_of_hidden_days}%)`).join(', ')}.</p>
            </Card>
          )}
        </QueryView>
      </div>

      <Card className="mt-6" title="By city and season"
        subtitle="% of Satisfactory/Moderate days that were hidden-risk days. * = fewer than 100 such days (small sample). Select a city for details.">
        <QueryView query={matrix} isEmpty={(m) => m.cells.length === 0}>
          {(m) => <Heatmap matrix={m} selected={city} onSelect={setCity} />}
        </QueryView>
      </Card>
      {city && <CityDetail city={city} />}
    </>
  )
}

function Heatmap({ matrix, selected, onSelect }: { matrix: HiddenRiskMatrix; selected?: string; onSelect: (c: string) => void }) {
  const lookup = new Map(matrix.cells.map((c) => [`${c.city}|${c.season}`, c]))
  // Sort cities by their average across seasons, highest first.
  const avg = (city: string) => {
    const v = matrix.seasons.map((s) => lookup.get(`${city}|${s}`)?.pct_of_ok_days).filter((x): x is number => x != null)
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : -1
  }
  const cities = [...matrix.cities].sort((a, b) => avg(b) - avg(a))
  return (
    <div className="overflow-x-auto">
      {/* table-fixed: every season column gets the same width, so cells are comparable. */}
      <table className="w-full min-w-[520px] table-fixed border-separate border-spacing-1 text-sm">
        <thead>
          <tr>
            <th scope="col" className="w-44 text-left font-medium text-slate-600">City</th>
            {matrix.seasons.map((s) => <th key={s} scope="col" className="font-medium text-slate-600">{s}</th>)}
          </tr>
        </thead>
        <tbody>
          {cities.map((city) => (
            <tr key={city}>
              <th scope="row" className="text-left font-normal">
                <button onClick={() => onSelect(city)}
                  className={`rounded px-1 text-left underline-offset-2 hover:underline ${selected === city ? 'font-semibold text-brand-800' : 'text-slate-800'}`}>
                  {cityLabel(city)}
                </button>
              </th>
              {matrix.seasons.map((s) => {
                const cell = lookup.get(`${city}|${s}`)
                const { bg, fg } = cellColor(cell?.pct_of_ok_days ?? null)
                return (
                  <td key={s} className="h-10 rounded-lg text-center font-medium tabular-nums" style={{ backgroundColor: bg, color: fg }}
                    title={cell ? `${city}, ${s}: ${cell.pct_of_ok_days ?? 'n/a'}% of ${cell.n_ok_days} days` : `${city}, ${s}: no data`}>
                    {cell?.pct_of_ok_days != null ? `${Math.round(cell.pct_of_ok_days)}%${cell.small_sample ? '*' : ''}` : '–'}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function CityDetail({ city }: { city: string }) {
  const q = useHiddenRisk(city)
  return (
    <Card className="mt-6" title={`${cityLabel(city)}: which pollutants are high together?`}>
      <QueryView query={q} isEmpty={(d) => d.top_combinations.length === 0} empty="No hidden-risk days for this city.">
        {(d) => (
          <>
            <p className="text-slate-700"><strong>{d.stats.pct_of_ok_days}%</strong> of {d.stats.n_ok_days} Satisfactory/Moderate days
              {d.stats.small_sample && ' (small sample, treat with caution)'}.</p>
            <ul className="mt-3 space-y-1 text-sm">
              {d.top_combinations.map((c) => (
                <li key={c.near_combo} className="flex justify-between border-b border-slate-100 py-1">
                  <span>{c.near_combo.replaceAll('+', ' + ')}</span>
                  <span className="tabular-nums text-slate-600">{c.n_days} days ({c.pct_of_hidden_days}%)</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </QueryView>
    </Card>
  )
}
