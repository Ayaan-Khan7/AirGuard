import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useDiwali, useLockdown } from '../api/hooks'
import { Card, PageHeader, QueryView } from '../components/ui'
import { pollutantLabel } from '../lib/aqi'

// Shapes of the event JSON written by analysis/src/eda.py
type LockdownRow = { pollutant: string; median_raw_change_pct: number | null; median_adjusted_change_pct: number | null; n_cities: number }
type DiwaliRow = { pollutant: string; median_ratio: number | null; median_ratio_day_after: number | null; n_city_years: number }
type CurvePoint = { pollutant: string; offset: number; median_relative: number }
type PlaceboRow = { pollutant: string; median_ratio_day_after: number }

const LINE_COLORS: Record<string, string> = { 'PM2.5': '#0d9488', PM10: '#f47230', SO2: '#c27c00', NO2: '#00896e' }

export function Events() {
  return (
    <>
      <PageHeader eyebrow="Case studies" title="Natural experiments"
        intro="Two moments when human activity changed sharply: what happened to the air? Comparisons are against fair baselines, but weather is not controlled, so these are associations, not proof." />
      <div className="space-y-6">
        <Lockdown />
        <Diwali />
      </div>
    </>
  )
}

function Lockdown() {
  const q = useLockdown()
  return (
    <Card title="COVID-19 lockdown (25 Mar – 31 May 2020)" subtitle="Change in mean concentration vs the same dates in 2018–2019 (median across cities)">
      <QueryView query={q}>
        {(p) => {
          const rows = ((p.data as { summary: LockdownRow[] }).summary)
            .map((r) => ({ ...r, name: pollutantLabel(r.pollutant) }))
          return (
            <>
              <div className="h-72" role="img" aria-label="Bar chart of raw and adjusted changes during the lockdown">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={rows} margin={{ top: 10, right: 10, left: 0, bottom: 5 }}>
                    <CartesianGrid stroke="#eef1f4" vertical={false} />
                    <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                    <YAxis unit="%" tick={{ fontSize: 11 }} label={{ value: '% change', angle: -90, position: 'insideLeft', fontSize: 11 }} />
                    <ReferenceLine y={0} stroke="#1f2328" />
                    <Tooltip formatter={(v) => `${v}%`} />
                    <Legend formatter={(v) => <LegendText>{String(v)}</LegendText>} />
                    <Bar dataKey="median_raw_change_pct" name="Raw change" fill="#9ca3af" isAnimationActive={false} />
                    <Bar dataKey="median_adjusted_change_pct" name="Adjusted for pre-lockdown difference" fill="#0d9488" isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <p className="mt-3 text-sm text-slate-700">
                <strong>Why "adjusted"?</strong> 2020 was already cleaner than 2018–19 <em>before</em> the lockdown. The
                adjusted value divides out that pre-existing gap, which roughly halves the raw drop. Ozone rising is
                consistent with less nitric oxide (NO) to destroy it.
              </p>
              <Table headers={['Pollutant', 'Raw', 'Adjusted', 'Cities']}
                rows={rows.map((r) => [r.name, pct(r.median_raw_change_pct), pct(r.median_adjusted_change_pct), String(r.n_cities)])} />
            </>
          )
        }}
      </QueryView>
    </Card>
  )
}

function Diwali() {
  const q = useDiwali()
  return (
    <Card title="Diwali (2015–2019)" subtitle="Daily level ÷ the surrounding two weeks on both sides (median across city-years). 1.0 = normal.">
      <QueryView query={q}>
        {(p) => {
          const data = p.data as { summary: DiwaliRow[]; curve: CurvePoint[]; placebo: PlaceboRow[] }
          const shown = ['PM2.5', 'PM10', 'SO2', 'NO2']
          const byOffset = new Map<number, Record<string, number>>()
          data.curve.filter((c) => shown.includes(c.pollutant)).forEach((c) => {
            const row = byOffset.get(c.offset) ?? { offset: c.offset }
            row[c.pollutant] = c.median_relative
            byOffset.set(c.offset, row)
          })
          const curve = [...byOffset.values()].sort((a, b) => a.offset - b.offset)
          const placeboMax = (pol: string) => Math.max(...data.placebo.filter((r) => r.pollutant === pol).map((r) => r.median_ratio_day_after))
          return (
            <>
              <div className="h-72" role="img" aria-label="Line chart of pollution around Diwali relative to normal">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={curve} margin={{ top: 10, right: 10, left: 0, bottom: 20 }}>
                    <CartesianGrid stroke="#eef1f4" vertical={false} />
                    <ReferenceArea x1={-3} x2={3} fill="#ccfbf1" fillOpacity={0.6} label={{ value: 'Diwali week', fontSize: 11, position: 'insideTop' }} />
                    <ReferenceLine y={1} stroke="#6b7280" strokeDasharray="4 4" />
                    <XAxis dataKey="offset" type="number" domain={[-17, 17]} ticks={[-14, -7, 0, 7, 14]} tick={{ fontSize: 11 }}
                      label={{ value: 'days from Diwali (0 = Diwali)', position: 'insideBottom', offset: -12, fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} domain={['auto', 'auto']} label={{ value: '× normal', angle: -90, position: 'insideLeft', fontSize: 11 }} />
                    <Tooltip formatter={(v, n) => [`${Number(v).toFixed(2)}×`, pollutantLabel(String(n))]} labelFormatter={(d) => `Day ${d}`} />
                    <Legend verticalAlign="top" wrapperStyle={{ paddingBottom: 8 }} formatter={(v) => <LegendText>{pollutantLabel(String(v))}</LegendText>} />
                    {shown.map((s) => <Line key={s} dataKey={s} stroke={LINE_COLORS[s]} strokeWidth={2} dot={false} isAnimationActive={false} />)}
                  </LineChart>
                </ResponsiveContainer>
              </div>
              <p className="mt-3 text-sm text-slate-700">
                The effect is a <strong>one-night spike</strong> from fireworks, not a week-long rise. "Placebo" repeats the
                same calculation on dates with no festival: if Diwali's number is far above the placebo, the effect is real.
                Calendars disagree on the date by one day for 2015–2018, which shifts the day-after figure.
              </p>
              <Table headers={['Pollutant', 'Diwali week', 'Day after', 'Placebo (max)', 'City-years']}
                rows={data.summary.map((r) => [pollutantLabel(r.pollutant), times(r.median_ratio), times(r.median_ratio_day_after),
                  times(placeboMax(r.pollutant)), String(r.n_city_years)])} />
            </>
          )
        }}
      </QueryView>
    </Card>
  )
}

/** Legend text stays in the normal text colour; the coloured marker beside it shows which line is which. */
const LegendText = ({ children }: { children: string }) => <span style={{ color: '#1f2328' }}>{children}</span>

const pct = (v: number | null) => (v == null ? '–' : `${v > 0 ? '+' : ''}${v.toFixed(1)}%`)
const times = (v: number | null) => (v == null || !Number.isFinite(v) ? '–' : `${v.toFixed(2)}×`)

function Table({ headers, rows }: { headers: string[]; rows: string[][] }) {
  return (
    <div className="mt-4 overflow-x-auto">
      <table className="w-full text-sm">
        <thead><tr className="border-b border-slate-200 text-left text-slate-600">{headers.map((h) => <th key={h} scope="col" className="py-1 pr-4 font-medium">{h}</th>)}</tr></thead>
        <tbody>{rows.map((r) => <tr key={r[0]} className="border-b border-slate-100">{r.map((c, i) => <td key={i} className="py-1 pr-4 tabular-nums">{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  )
}
