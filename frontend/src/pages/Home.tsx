import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { useHealth, useHiddenRisk } from '../api/hooks'
import { CATEGORIES } from '../lib/aqi'

const FEATURES: { to: string; title: string; text: string; icon: ReactNode; wide?: boolean }[] = [
  {
    to: '/live', title: 'Live AQI', wide: true,
    text: 'Current readings for six major cities, with the AQI recomputed by the official CPCB method.',
    icon: <path d="M3 12h4l3-8 4 16 3-8h4" />,
  },
  {
    to: '/explore', title: 'City Explorer',
    text: 'Five years of daily AQI and pollutant history for 26 cities, and which pollutant usually sets the index.',
    icon: <path d="M4 19V5m0 14h16M8 15l3-4 3 2 5-6" />,
  },
  {
    to: '/hidden-risk', title: 'Hidden Risk',
    text: 'Days that looked "Satisfactory" or "Moderate" while two or more pollutants were near their limits.',
    icon: <path d="M12 3 3 19h18L12 3Zm0 6v4m0 3h.01" />,
  },
  {
    to: '/events', title: 'Natural Experiments',
    text: 'What happened to the air during the 2020 COVID-19 lockdown and on Diwali nights.',
    icon: <path d="M12 3v3m0 12v3M3 12h3m12 0h3M6 6l2 2m8 8 2 2M6 18l2-2m8-8 2-2M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z" />,
  },
  {
    to: '/forecast', title: 'Next-day Forecast',
    text: "Tomorrow's AQI from today's data, compared honestly with the simple rule \"tomorrow = today\".",
    icon: <path d="M4 17a4 4 0 0 1 1-7.9A6 6 0 0 1 16.7 8 4.5 4.5 0 0 1 19 16.6M8 20l2-3m4 3 2-3" />,
  },
  {
    to: '/calculator', title: 'AQI Calculator',
    text: 'Enter pollutant concentrations and get the official CPCB AQI, sub-indices and a hidden-risk check.',
    icon: <path d="M7 3h10a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm1 4h8M8 12h.01M12 12h.01M16 12h.01M8 16h.01M12 16h.01M16 16h.01" />,
  },
  {
    to: '/about', title: 'Method & Data',
    text: 'How the CPCB AQI works, how the data was cleaned, and the limits of this analysis.',
    icon: <path d="M12 8h.01M11 12h1v5h1M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z" />,
  },
]

export function Home() {
  return (
    <>
      <Hero />
      <div className="mx-auto max-w-6xl px-4">
        <Stats />
        <section className="mt-16">
          <h2 className="text-2xl font-extrabold text-ink-900 sm:text-3xl">Explore the data</h2>
          <p className="mt-2 max-w-2xl text-slate-600">Live readings, plus six ways into five years of India's air quality records.</p>
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((f) => (
              <Link key={f.to} to={f.to}
                className={`group relative rounded-2xl border border-slate-200/80 bg-white p-6 shadow-[0_1px_2px_rgb(15_23_42/0.04)] transition hover:-translate-y-0.5 hover:border-brand-300 hover:shadow-[0_12px_32px_-12px_rgb(13_102_97/0.25)] ${f.wide ? 'sm:col-span-2 lg:col-span-3' : ''}`}>
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-50 text-brand-700 ring-1 ring-brand-100 transition group-hover:bg-brand-700 group-hover:text-white">
                  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{f.icon}</svg>
                </span>
                <h3 className="mt-4 text-lg font-bold text-ink-900">{f.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{f.text}</p>
                <span className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-brand-700">
                  Open <span aria-hidden className="transition group-hover:translate-x-0.5">→</span>
                </span>
              </Link>
            ))}
          </div>
        </section>
        <Scale />
      </div>
    </>
  )
}

function Hero() {
  return (
    <section className="relative overflow-hidden bg-ink-900 text-white">
      {/* Soft glow shapes behind the hero text. */}
      <div aria-hidden className="pointer-events-none absolute -top-40 -right-32 h-[28rem] w-[28rem] rounded-full bg-brand-500/25 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute -bottom-48 -left-24 h-[24rem] w-[24rem] rounded-full bg-sky-500/15 blur-3xl" />
      <div className="relative mx-auto grid max-w-6xl gap-12 px-4 py-16 sm:py-24 lg:grid-cols-[1.15fr_1fr] lg:items-center">
        <div>
          <p className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs font-medium text-brand-200">
            <span className="h-1.5 w-1.5 rounded-full bg-brand-300" /> 26 Indian cities · 2015–2020 · CPCB method
          </p>
          <h1 className="mt-6 text-4xl font-extrabold leading-[1.08] sm:text-5xl lg:text-6xl">
            When the air quality index <span className="bg-gradient-to-r from-brand-300 to-sky-300 bg-clip-text text-transparent">hides the risk</span>
          </h1>
          <p className="mt-6 max-w-xl text-lg leading-relaxed text-slate-300">
            India's AQI reports only the single worst pollutant. On many "Moderate" days, several pollutants are close
            to their limits at once. This project measures how often that happens, and where.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link to="/hidden-risk" className="rounded-full bg-brand-400 px-5 py-2.5 font-semibold text-ink-950 shadow-lg shadow-brand-500/20 transition hover:bg-brand-300">
              See the hidden risk
            </Link>
            <Link to="/explore" className="rounded-full border border-white/15 bg-white/5 px-5 py-2.5 font-semibold text-white transition hover:bg-white/10">
              Explore a city
            </Link>
          </div>
        </div>
        <ExampleCard />
      </div>
    </section>
  )
}

/**
 * An illustrative day, computed with the CPCB breakpoints:
 * PM2.5 85 µg/m³ → 183, O₃ 90 µg/m³ → 90, NO₂ 70 µg/m³ → 87, CO 1.4 mg/m³ → 67.
 * O₃ and NO₂ are at 90% and 88% of their standards, so with PM this is a hidden-risk day.
 */
function ExampleCard() {
  const bars = [
    { name: 'PM2.5', sub: 183 },
    { name: 'O₃', sub: 90 },
    { name: 'NO₂', sub: 87 },
    { name: 'CO', sub: 67 },
  ]
  return (
    <div className="rounded-3xl border border-white/10 bg-white/[0.06] p-6 shadow-2xl backdrop-blur sm:p-7">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-slate-400">Illustrative day</p>
          <p className="mt-2 font-display text-6xl font-extrabold tabular-nums">183</p>
        </div>
        <span className="mt-1 rounded-full px-3 py-1 text-sm font-semibold text-black" style={{ backgroundColor: '#FFF301' }}>Moderate</span>
      </div>
      <p className="mt-2 text-sm text-slate-400">The AQI is the highest sub-index: here, PM2.5.</p>
      <ul className="mt-6 space-y-3">
        {bars.map((b) => (
          <li key={b.name} className="text-sm">
            <div className="flex justify-between text-slate-300">
              <span>{b.name}</span><span className="tabular-nums text-slate-400">sub-index {b.sub}</span>
            </div>
            <div className="relative mt-1.5 h-2 rounded-full bg-white/10">
              <div className={`h-full rounded-full ${b.sub >= 80 ? 'bg-gradient-to-r from-amber-300 to-orange-400' : 'bg-gradient-to-r from-brand-400 to-sky-400'}`}
                style={{ width: `${(b.sub / 200) * 100}%` }} />
              {/* Sub-index 100 = the national standard. */}
              <span aria-hidden className="absolute top-[-3px] left-1/2 h-3.5 w-px bg-white/60" />
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-right text-xs text-slate-500">│ = national standard (sub-index 100)</p>
      <p className="mt-6 rounded-xl border border-amber-300/20 bg-amber-300/10 px-3.5 py-2.5 text-sm text-amber-100">
        The label says Moderate, but O₃ and NO₂ are also near their limits. That's a <strong>hidden-risk</strong> day.
      </p>
    </div>
  )
}

function Stats() {
  const health = useHealth()
  const risk = useHiddenRisk()
  const h = health.data
  const r = risk.data?.stats
  const dash = <span className="text-slate-300">—</span>
  return (
    <section aria-label="Key figures" className="relative z-10 -mt-10 rounded-2xl border border-slate-200/80 bg-white p-6 shadow-[0_20px_40px_-20px_rgb(15_23_42/0.25)] sm:p-8">
      <dl className="grid grid-cols-2 gap-6 lg:grid-cols-4">
        <div>
          <dt className="text-xs font-medium uppercase tracking-wider text-slate-500">Cities</dt>
          <dd className="mt-1 font-display text-3xl font-extrabold tabular-nums text-ink-900">{h ? h.cities : dash}</dd>
        </div>
        <div>
          <dt className="text-xs font-medium uppercase tracking-wider text-slate-500">City-days of data</dt>
          <dd className="mt-1 font-display text-3xl font-extrabold tabular-nums text-ink-900">{h ? h.data_rows.toLocaleString() : dash}</dd>
        </div>
        <div>
          <dt className="text-xs font-medium uppercase tracking-wider text-slate-500">Hidden-risk days</dt>
          <dd className="mt-1 font-display text-3xl font-extrabold tabular-nums text-brand-700">{r ? `${r.pct_of_ok_days}%` : dash}</dd>
          <dd className="mt-1 text-xs text-slate-500">of Satisfactory/Moderate days</dd>
        </div>
        <div>
          <dt className="text-xs font-medium uppercase tracking-wider text-slate-500">Data up to</dt>
          <dd className="mt-1 font-display text-3xl font-extrabold tabular-nums text-ink-900">
            {h ? new Date(h.data_last_date).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }) : dash}
          </dd>
        </div>
      </dl>
      {(health.error || risk.error) && (
        <p className="mt-4 text-sm text-slate-500">
          Some figures could not load right now.{' '}
          <button className="font-medium text-brand-700 underline" onClick={() => { void health.refetch(); void risk.refetch() }}>Retry</button>
        </p>
      )}
    </section>
  )
}

function Scale() {
  return (
    <section className="mt-16">
      <h2 className="text-2xl font-extrabold text-ink-900 sm:text-3xl">The CPCB AQI scale</h2>
      <p className="mt-2 max-w-2xl text-slate-600">Six categories, from Good to Severe, with CPCB's official colours.</p>
      <div className="mt-8 grid overflow-hidden rounded-2xl border border-slate-200/80 bg-white sm:grid-cols-3 lg:grid-cols-6">
        {CATEGORIES.map((c) => (
          <div key={c.name} className="border-slate-100 p-5 not-last:border-b sm:not-last:border-r lg:border-b-0">
            <div className="h-1.5 w-10 rounded-full ring-1 ring-black/10" style={{ backgroundColor: c.bg }} />
            <p className="mt-3 font-display font-bold text-ink-900">{c.name}</p>
            <p className="text-sm tabular-nums text-slate-500">{c.min}–{c.max}</p>
          </div>
        ))}
      </div>
    </section>
  )
}
