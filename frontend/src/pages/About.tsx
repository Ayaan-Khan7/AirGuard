import { useHealth } from '../api/hooks'
import { Card, CategoryBadge, PageHeader } from '../components/ui'
import { CATEGORIES } from '../lib/aqi'

export function About() {
  const health = useHealth()
  return (
    <>
      <PageHeader eyebrow="Method" title="About this project" />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="How India's AQI works">
          <ol className="list-decimal space-y-2 pl-5 text-slate-700">
            <li>Each pollutant is averaged: 24 hours for PM2.5, PM10, NO₂, SO₂, NH₃ and lead; the highest 8-hour average for CO and O₃.</li>
            <li>Each average becomes a <strong>sub-index</strong> by a straight line between CPCB's breakpoints. 100 means the pollutant is exactly at its national standard.</li>
            <li>The <strong>AQI is the highest sub-index</strong>; that pollutant is the "dominant" one.</li>
            <li>It is only valid with at least 3 pollutants, including PM2.5 or PM10.</li>
          </ol>
          <p className="mt-3 text-sm text-slate-600">
            Example (CPCB's own): PM2.5 = 85 µg/m³ lies in the 61–90 band, which maps to 101–200.
            Sub-index = (200 − 101) ÷ (90 − 61) × (85 − 61) + 101 = 182.9 → AQI 183, Moderate.
          </p>
        </Card>

        <Card title="AQI categories (CPCB)">
          <ul className="space-y-2">
            {CATEGORIES.map((c) => (
              <li key={c.name} className="flex gap-3 text-sm">
                <span className="w-28 shrink-0"><CategoryBadge category={c.name} size="sm" /></span>
                <span className="w-16 shrink-0 tabular-nums text-slate-600">{c.min}–{c.max}</span>
                <span className="text-slate-700">{c.advice}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-slate-500">Health statements: CPCB National AQI report, Table 3.12.</p>
        </Card>

        <Card title="Method">
          <ul className="list-disc space-y-2 pl-5 text-slate-700">
            <li>Historical data was audited and cleaned (impossible values such as copied sensor columns and stuck sensors removed; short gaps filled).</li>
            <li>The AQI was recomputed with the CPCB method from cleaned <strong>hourly</strong> data, so CO and O₃ use real 8-hour averages.</li>
            <li><strong>Hidden-risk day:</strong> category Satisfactory or Moderate, but 2+ pollutant groups at ≥ 80% of their standard (PM2.5 and PM10 counted once).</li>
            <li>Forecasts were tested with time-based validation against the rule "tomorrow = today", which no model beat.</li>
            <li>Live AQI is recomputed from the latest readings of WAQI (US EPA values converted back to concentrations) or OpenAQ.</li>
          </ul>
        </Card>

        <Card title="Limitations">
          <ul className="list-disc space-y-2 pl-5 text-slate-700">
            <li><strong>Not a health model</strong> and not medical advice. No health outcome data was used.</li>
            <li>The hidden-risk threshold (80%) and any composite score weights are assumptions; results are reported as ranges.</li>
            <li>City values average monitoring stations; personal exposure can differ a lot.</li>
            <li>Historical data ends in July 2020 and includes the COVID-19 lockdown.</li>
            <li>Live values are provisional: latest readings, not official 24-hour averages.</li>
            <li>Event comparisons (lockdown, Diwali) do not control for weather.</li>
          </ul>
        </Card>

        <Card title="Data and credits" className="lg:col-span-2">
          <ul className="list-disc space-y-1 pl-5 text-slate-700">
            <li>Historical data: "Air Quality Data in India (2015–2020)" on Kaggle (CC0), compiled from the Central Pollution Control Board (CPCB).</li>
            <li>AQI method, breakpoints and health statements: CPCB National Air Quality Index report (2014) and CPCB AQI calculator.</li>
            <li>Live data: World Air Quality Index Project (waqi.info) and its originating monitoring agencies; OpenAQ (openaq.org).</li>
            <li>US EPA AQI breakpoints for converting WAQI values: 40 CFR Part 58, Appendix G.</li>
          </ul>
          {health.data && (
            <p className="mt-3 text-sm text-slate-500">
              Server: API v{health.data.version}, {health.data.cities} cities, data up to {health.data.data_last_date};
              forecast model {health.data.model.name as string} v{health.data.model.version as string}.
            </p>
          )}
          {health.error && <p className="mt-3 text-sm text-slate-500">Server status unavailable right now.</p>}
        </Card>
      </div>
    </>
  )
}
