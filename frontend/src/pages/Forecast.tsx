import { useState } from 'react'
import { Bar, BarChart, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useForecast } from '../api/hooks'
import { CitySelect } from '../components/CitySelect'
import { Card, CategoryBadge, PageHeader, QueryView } from '../components/ui'
import { cityLabel } from '../lib/aqi'

/** Readable names for model features. */
const FEATURE_LABELS: Record<string, string> = {
  aqi_lag1: "Today's AQI", aqi_lag2: "Yesterday's AQI", aqi_lag3: 'AQI 2 days ago', aqi_lag7: 'AQI a week earlier',
  aqi_roll3: '3-day average AQI', aqi_roll7: '7-day average AQI', aqi_roll14: '14-day average AQI',
  pm25_lag1: "Today's PM2.5", pm10_lag1: "Today's PM10", no2_lag1: "Today's NO₂", so2_lag1: "Today's SO₂",
  co_lag1: "Today's CO", o3_lag1: "Today's O₃", city: 'City', dow: 'Day of week', month: 'Month',
}

/** Feature values arrive as raw floats (e.g. 43.333333333333336); show at most 1 decimal. */
function formatValue(v: unknown): string {
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : v.toFixed(1)
  return v == null ? 'missing' : String(v)
}

export function Forecast() {
  const [city, setCity] = useState('Bengaluru')
  const [date, setDate] = useState('')
  const q = useForecast(city, date || undefined)

  return (
    <>
      <PageHeader title="Next-day forecast"
        intro={<>Tomorrow's AQI from today's data. <strong>Honest result:</strong> in testing, no model beat the simple
          rule "tomorrow = today", so that rule is the main forecast. The model's number is shown for comparison.</>} />
      <Card className="mb-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <CitySelect value={city} onChange={setCity} />
          <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
            Forecast made on (optional)
            <input type="date" value={date} min="2015-01-07" max="2020-07-01" onChange={(e) => setDate(e.target.value)}
              className="rounded-md border border-slate-300 px-3 py-2 text-base" />
            <span className="font-normal text-slate-500">Empty = the latest day in the dataset (data ends July 2020).</span>
          </label>
        </div>
      </Card>

      <QueryView query={q} loadingLabel="Running the forecast…">
        {(f) => {
          const drivers = f.model.top_drivers.map((d) => ({ ...d, label: FEATURE_LABELS[d.feature] ?? d.feature }))
          return (
            <div className="grid gap-6 lg:grid-cols-3">
              <Card title={`${cityLabel(f.city)} on ${f.target_date}`} subtitle={`Forecast made at the end of ${f.origin_date}`}>
                <p className="text-sm text-slate-600">Main forecast ({f.forecast.method})</p>
                <div className="mt-1 flex items-end gap-3">
                  <span className="text-5xl font-bold tabular-nums">{f.forecast.aqi}</span>
                  <span className="pb-1"><CategoryBadge category={f.forecast.category} /></span>
                </div>
                <p className="mt-4 text-sm text-slate-600">Model ({f.model.algorithm})</p>
                <p className="flex items-center gap-2"><span className="text-2xl font-semibold tabular-nums">{f.model.aqi}</span>
                  <CategoryBadge category={f.model.category} size="sm" /></p>
                {f.actual && (
                  <>
                    <p className="mt-4 text-sm text-slate-600">What actually happened</p>
                    <p className="flex items-center gap-2"><span className="text-2xl font-semibold tabular-nums">{f.actual.aqi}</span>
                      <CategoryBadge category={f.actual.category} size="sm" /></p>
                  </>
                )}
              </Card>
              <Card className="lg:col-span-2" title="What moved the model's forecast"
                subtitle="SHAP values: how many AQI points each input added to or removed from today's AQI.">
                <div className="h-64" role="img" aria-label="Bar chart of the top forecast drivers">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={drivers} layout="vertical" margin={{ left: 10, right: 20 }}>
                      <XAxis type="number" tick={{ fontSize: 11 }} label={{ value: 'AQI points', position: 'insideBottom', offset: -2, fontSize: 11 }} />
                      <YAxis type="category" dataKey="label" width={150} tick={{ fontSize: 12 }} />
                      <ReferenceLine x={0} stroke="#1f2328" />
                      <Tooltip formatter={(v) => [`${Number(v) > 0 ? '+' : ''}${v} AQI points`, 'Effect']} />
                      <Bar dataKey="shap" isAnimationActive={false}>
                        {drivers.map((d) => <Cell key={d.feature} fill={d.shap > 0 ? '#c62828' : '#1757ac'} />)}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <ul className="mt-2 text-sm text-slate-700">
                  {drivers.map((d) => (
                    <li key={d.feature}>{d.label} = {formatValue(d.value)}: {d.effect} by {Math.abs(d.shap).toFixed(1)} points</li>
                  ))}
                </ul>
              </Card>
              <p className="text-sm text-slate-600 lg:col-span-3">{f.note}</p>
            </div>
          )
        }}
      </QueryView>
    </>
  )
}
