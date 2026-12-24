import { useHealth } from '../api/hooks'
import { Card, CategoryBadge, PageHeader } from '../components/ui'
import { CATEGORIES } from '../lib/aqi'

export function About() {
  const health = useHealth()
  return (
    <>
      <PageHeader eyebrow="About" title="Method & data" intro="How the AQI is calculated, how the data was prepared, and what this project can and cannot tell you." />
      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="How India's AQI works">
          <ol className="list-decimal space-y-2 pl-5 text-sm leading-relaxed marker:text-subtle text-muted">
            <li>Each pollutant is averaged: 24 hours for PM2.5, PM10, NO₂, SO₂, NH₃ and lead; the highest 8-hour average for CO and O₃.</li>
            <li>Each average becomes a <strong className="font-medium text-fg">sub-index</strong> by a straight line between CPCB's breakpoints. 100 means the pollutant is exactly at its national standard.</li>
            <li>The <strong className="font-medium text-fg">AQI is the highest sub-index</strong>; that pollutant is the "dominant" one.</li>
            <li>It is only valid with at least 3 pollutants, including PM2.5 or PM10.</li>
          </ol>
          <p className="mt-3 text-sm text-subtle">
            Example (CPCB's own): PM2.5 = 85 µg/m³ lies in the 61–90 band, which maps to 101–200.
            Sub-index = (200 − 101) ÷ (90 − 61) × (85 − 61) + 101 = 182.9 → AQI 183, Moderate.
          </p>
        </Card>

        <Card title="AQI categories (CPCB)">
          <ul className="divide-y divide-line">
            {CATEGORIES.map((c) => (
              <li key={c.name} className="flex gap-3 py-2.5 text-[13px] first:pt-0 last:pb-0">
                <span className="w-32 shrink-0"><CategoryBadge category={c.name} size="sm" /></span>
                <span className="w-16 shrink-0 tabular-nums text-subtle">{c.min}–{c.max}</span>
                <span className="text-muted">{c.advice}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-subtle">Health statements: CPCB National AQI report, Table 3.12.</p>
        </Card>

        <Card title="Method">
          <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed marker:text-subtle text-muted">
            <li>Historical data was audited and cleaned (impossible values such as copied sensor columns and stuck sensors removed; short gaps filled).</li>
            <li>The AQI was recomputed with the CPCB method from cleaned <strong className="font-medium text-fg">hourly</strong> data, so CO and O₃ use real 8-hour averages.</li>
            <li><strong className="font-medium text-fg">Pollutant alert:</strong> shown when the AQI is Moderate or better but any pollutant is over its national limit, with a gentler notice from 80% of it. The safety steps are our own general guidance.</li>
            <li><strong className="font-medium text-fg">Pollution map:</strong> each dot is a CPCB station with its own 24-hour AQI. The colour between stations is estimated from the nearby ones, closer stations counting more, and fades out 4–9 km from the nearest. Stations not reporting PM2.5 are left out of the colours, because their AQI can look too low.</li>
            <li><strong className="font-medium text-fg">Hidden-risk day:</strong> category Satisfactory or Moderate, but 2+ pollutant groups at ≥ 80% of their standard (PM2.5 and PM10 counted once).</li>
            <li>Forecasts were tested with time-based validation against the rule "tomorrow = today", which no model beat.</li>
            <li>Live AQI comes from CPCB's own station data (data.gov.in): each station's 24-hour AQI, averaged over the city. If that is unavailable, it is recomputed from the latest readings of WAQI (US EPA index values converted back to concentrations with the tables WAQI uses) or OpenAQ.</li>
            <li>The coming days start from CPCB's reading and move it by half of the change Open-Meteo's forecast expects, because that model tends to swing too much. CO, O₃ and NH₃ are kept at their current level. The likely range is how much these cities' AQI usually changed over as many days in 2015–2020. If CPCB's reading is unavailable, WAQI's own forecast is shown instead.</li>
          </ul>
        </Card>

        <Card title="Limitations">
          <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed marker:text-subtle text-muted">
            <li><strong className="font-medium text-fg">Not a health model</strong> and not medical advice. No health outcome data was used.</li>
            <li>The hidden-risk threshold (80%) and any composite score weights are assumptions; results are reported as ranges.</li>
            <li>City values average monitoring stations; personal exposure can differ a lot.</li>
            <li>Historical data ends in July 2020 and includes the COVID-19 lockdown.</li>
            <li>The live AQI is a 24-hour city average, so the air right now, or in one area, can be better or worse. When a backup source is used, it is one station's latest reading instead; the page says which.</li>
            <li>Map colours between stations are rough: in a one-hour test on Delhi they were no more accurate than the city average. Trust the station readings. Some cities have few stations, or none reporting.</li>
            <li>The coming-days numbers are estimates, and their accuracy has not been measured yet.</li>
            <li>Event comparisons (lockdown, Diwali) do not control for weather.</li>
          </ul>
        </Card>

        <Card title="Data and credits" className="lg:col-span-2">
          <ul className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed marker:text-subtle text-muted">
            <li>Historical data: "Air Quality Data in India (2015–2020)" on Kaggle (CC0), compiled from the Central Pollution Control Board (CPCB).</li>
            <li>AQI method, breakpoints and health statements: CPCB National Air Quality Index report (2014) and CPCB AQI calculator.</li>
            <li>Live data: CPCB via data.gov.in (Government Open Data License - India); World Air Quality Index Project (waqi.info) and its originating monitoring agencies; OpenAQ (openaq.org).</li>
            <li>Forecast: <a href="https://open-meteo.com/" target="_blank" rel="noreferrer" className="text-fg underline underline-offset-2">Open-Meteo.com</a> (CC BY 4.0), adjusted by this project; generated using Copernicus Atmosphere Monitoring Service (CAMS) information.</li>
            <li>Map: © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" className="text-fg underline underline-offset-2">OpenStreetMap</a> contributors, drawn with Leaflet.</li>
            <li>US EPA AQI breakpoints for converting WAQI values: the older versions WAQI uses (aqicn.org/calculator).</li>
          </ul>
          {health.data && (
            <p className="mt-3 text-sm text-subtle">
              Server: API v{health.data.version}, {health.data.cities} cities, data up to {health.data.data_last_date};
              forecast model {health.data.model.name as string} v{health.data.model.version as string}.
            </p>
          )}
          {health.error && <p className="mt-3 text-sm text-subtle">Server status unavailable right now.</p>}
        </Card>
      </div>
    </>
  )
}
