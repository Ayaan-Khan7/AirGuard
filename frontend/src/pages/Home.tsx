import { ArrowRight, CalendarDays, Clock, CloudOff, Footprints, HeartPulse, House, MapPin, RefreshCw, Shield, ShieldPlus, TriangleExclamationPoint, Wind } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { useHiddenRisk, useLive, useLiveForecast } from '../api/hooks'
import type { LiveResponse } from '../api/types'
import { Gauge } from '../components/Gauge'
import { Button, Card, CategoryBadge, Loading, Pills, Skeleton } from '../components/ui'
import { categoryOf, cityLabel, groupLabel, joinList, percentOfLimit, pollutantLabel, timeAgo, todayInIndia, type Category } from '../lib/aqi'
import { CPCB_URL, LIVE_CITIES, adviceFor, liveErrorText, providerName, readingScope, type LiveCity } from '../lib/live'
import { pollutantAlert, type PollutantAlert } from '../lib/alert'
import { LEVEL_STYLE, SAFETY, type SafetyAdvice } from '../lib/safety'

const STORAGE_KEY = 'airguard.city'

function savedCity(): LiveCity {
  try {
    const c = localStorage.getItem(STORAGE_KEY)
    return (LIVE_CITIES as readonly string[]).includes(c ?? '') ? (c as LiveCity) : 'Delhi'
  } catch {
    return 'Delhi'
  }
}

export function Home() {
  const [city, setCity] = useState<LiveCity>(savedCity)
  const choose = (c: LiveCity) => {
    setCity(c)
    try { localStorage.setItem(STORAGE_KEY, c) } catch { /* private mode: just don't remember */ }
  }
  const live = useLive(city).data
  const category = adviceFor(live)?.category
  return (
    <>
      <section className="relative z-10 flex flex-col items-center text-center">
        <RiskPill />
        <h1 className="text-fade mt-7 text-[2.5rem] leading-[1.12] font-medium tracking-[-0.05em] sm:text-6xl">
          How's the air <br />in {cityLabel(city)}?
        </h1>
        <p className="mt-4 max-w-xl text-sm leading-relaxed text-muted sm:text-base">
          {live?.cpcb.aqi != null && <strong className="font-medium text-fg">The AQI is {live.cpcb.aqi}, {live.cpcb.category}. </strong>}
          Live air quality for six Indian cities, with plain advice for today and an estimate for the days ahead.
        </p>
        <div className="mt-7 max-w-full"><Pills label="City" options={LIVE_CITIES} value={city} onChange={choose} /></div>
      </section>

      <div className="relative mt-10">
        {/* Light behind the dashboard, in the colour of the city's current AQI category. */}
        <div aria-hidden className="pointer-events-none absolute -top-28 left-1/2 h-72 w-[85%] -translate-x-1/2 rounded-[100%] opacity-30 blur-[90px] transition-colors duration-700"
          style={{ backgroundColor: category?.bg ?? '#71757d' }} />
        <div className="relative grid grid-cols-[minmax(0,1fr)] gap-3 sm:rounded-2xl sm:border sm:border-line-strong/70 sm:bg-canvas/70 sm:p-3 lg:grid-cols-3">
          <NowCard city={city} />
          <ComingDays city={city} />
        </div>
      </div>

      <section className="mt-14" aria-labelledby="other-cities">
        <h2 id="other-cities" className="mb-5 text-xl font-medium">Other cities</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {LIVE_CITIES.filter((c) => c !== city).map((c) => <CityTile key={c} city={c} onSelect={() => { choose(c); window.scrollTo({ top: 0 }) }} />)}
        </div>
      </section>
    </>
  )
}

/** The project's main finding, linking to the page that explains it. */
function RiskPill() {
  const pct = useHiddenRisk().data?.stats.pct_of_ok_days
  return (
    <Link to="/insights" className="group inline-flex max-w-full items-center gap-2 rounded-full border border-line-strong bg-raised/60 px-4 py-2 text-xs text-muted transition-colors hover:text-fg">
      <span>{pct != null ? `${Math.round(pct)}% of` : 'Many'} "okay" air days hide a second risk</span>
      <span className="inline-flex shrink-0 items-center gap-1 text-fg">See why <ArrowRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5" aria-hidden /></span>
    </Link>
  )
}

/** The main panel for the chosen city: dial, what it means, and each pollutant against its limit. */
function NowCard({ city }: { city: LiveCity }) {
  const live = useLive(city)
  if (live.isPending) {
    return (
      <Card className="lg:col-span-3">
        <div className="grid gap-8 md:grid-cols-[auto_1fr] md:items-center">
          <Skeleton className="mx-auto h-56 w-56 rounded-full" />
          <div className="space-y-3"><Skeleton className="h-7 w-3/4" /><Skeleton className="h-4 w-1/2" /><Skeleton className="h-24 w-full" /></div>
        </div>
        <span className="sr-only"><Loading label={`Getting the latest readings for ${cityLabel(city)}…`} /></span>
      </Card>
    )
  }
  if (live.error || !live.data) {
    return (
      <Card className="lg:col-span-3">
        <div className="flex flex-col items-center py-10 text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-xl border border-line bg-raised"><CloudOff className="h-5 w-5 text-muted" aria-hidden /></span>
          <p className="mt-4 max-w-md text-fg">{liveErrorText(live.error)}</p>
          <p className="mt-1 text-sm text-subtle">Try again, or pick another city.</p>
          <Button variant="secondary" size="sm" className="mt-5" icon={<RefreshCw />} onClick={() => live.refetch()}>Try again</Button>
        </div>
      </Card>
    )
  }
  const d = live.data
  const cpcb = d.cpcb
  const cat = cpcb.aqi != null ? categoryOf(cpcb.aqi) : undefined
  const advice = adviceFor(d)
  const alert = advice && pollutantAlert(cpcb, advice.category)
  return (
    <>
      {alert && <AlertCard alert={alert} hiddenRisk={cpcb.hidden_risk} />}
      <section aria-label={`Live air quality in ${cityLabel(city)}`}
        className="relative flex items-center overflow-hidden rounded-xl border border-line bg-surface/80 p-5 sm:p-6 lg:col-span-2">
        {/* A faint wash of the category colour: the only colour on the card besides the dial. */}
        <div aria-hidden className="pointer-events-none absolute -top-32 -left-24 h-80 w-80 rounded-full opacity-[.13] blur-3xl" style={{ backgroundColor: cat?.bg }} />
        <div className="relative grid w-full grid-cols-[minmax(0,1fr)] gap-6 md:grid-cols-[auto_minmax(0,1fr)] md:items-center md:gap-10">
          <div className="flex flex-col items-center">
            <Gauge aqi={cpcb.aqi ?? null} />
            <div className="-mt-3"><CategoryBadge category={cpcb.category} /></div>
            <p className="mt-3 max-w-56 text-center text-xs leading-relaxed text-subtle">
              {readingScope(d)}{' '}
              <a href={CPCB_URL} target="_blank" rel="noreferrer" className="text-fg underline underline-offset-2">{d.basis === 'city_24h' ? 'CPCB dashboard' : "See CPCB's"}</a>
            </p>
          </div>
          <div>
            {cpcb.valid && cat ? (
              <>
                <p className="font-display text-xl leading-snug font-semibold text-fg sm:text-[22px]">{cat.tip}</p>
                <p className="mt-2 flex items-center gap-2 text-sm text-muted">
                  <Wind className="h-4 w-4 text-subtle" aria-hidden />
                  Mostly from <strong className="font-medium text-fg">{pollutantLabel(cpcb.dominant ?? '')}</strong>
                </p>
                {d.basis === 'city_24h' && (
                  <Link to={`/map?city=${encodeURIComponent(city)}`} className="mt-3 inline-flex items-center gap-1.5 text-[13px] font-medium text-fg hover:text-muted">
                    See the pollution map <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                  </Link>
                )}
                <details className="group mt-3 text-[13px] text-subtle">
                  <summary className="cursor-pointer list-none font-medium text-fg hover:text-muted">
                    <span className="group-open:hidden">Show official CPCB health note</span>
                    <span className="hidden group-open:inline">Hide official CPCB health note</span>
                  </summary>
                  <p className="mt-1.5 leading-relaxed">{cat.advice}.</p>
                </details>
              </>
            ) : (
              <>
                <p className="text-fg">The station reported too few pollutants for an official AQI ({cpcb.reason}).</p>
                {advice && (
                  <p className="mt-2 text-sm text-muted">
                    What it did report already puts the air there, right now, at <strong className="font-medium text-fg">{advice.category.name}</strong> or worse.
                  </p>
                )}
              </>
            )}
            <dl className="mt-5 flex flex-wrap gap-x-5 gap-y-1.5 border-t border-line pt-4 text-xs text-subtle">
              <div className="flex items-center gap-1.5"><Clock className="h-3.5 w-3.5" aria-hidden /><dt className="sr-only">Updated</dt><dd>Updated {timeAgo(d.measured_at)}</dd></div>
              <div className="flex min-w-0 items-center gap-1.5"><MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden /><dt className="sr-only">Station</dt><dd className="truncate" title={d.stations.join(', ')}>{d.stations.length > 3 ? `${d.stations.length} stations` : d.stations.join(', ')}</dd></div>
              <div><dt className="sr-only">Source</dt><dd>{providerName(d.provider)} · provisional</dd></div>
            </dl>
          </div>
        </div>
      </section>
      <PollutantBars data={d} />
      {advice && <SafetyCard category={advice.category} partial={advice.partial} basis={d.basis} advice={alert?.advice} />}
    </>
  )
}

/** Shown first when the AQI says going out is fine but a pollutant is over, or close to, its own limit. */
function AlertCard({ alert, hiddenRisk }: { alert: PollutantAlert; hiddenRisk: LiveResponse['cpcb']['hidden_risk'] }) {
  const over = alert.level === 'over'
  return (
    <section aria-label="Pollutant alert"
      className={`rounded-xl border p-5 sm:p-6 lg:col-span-3 ${over ? 'border-amber-400/40 bg-amber-400/[.09]' : 'border-amber-400/20 bg-amber-400/[.04]'}`}>
      <div className="flex gap-3.5">
        <TriangleExclamationPoint className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" aria-hidden />
        <div className="min-w-0 flex-1">
          <h2 className="text-base leading-snug font-semibold text-amber-100 sm:text-lg">{alert.title}</h2>
          <ul className="mt-3 flex flex-wrap gap-2 text-xs">
            {alert.high.map((h) => (
              <li key={h.pollutant} className="rounded-md border border-amber-400/25 px-2 py-1 text-amber-100">
                {h.label}{h.percent != null && <span className="tabular-nums"> at {h.percent}% of the limit</span>}
              </li>
            ))}
          </ul>
          {hiddenRisk.flag && (
            <p className="mt-3 text-sm text-muted">
              <strong className="font-medium text-amber-200">Hidden risk:</strong> {joinList(hiddenRisk.groups_near_limit.map(groupLabel))} are
              high at the same time, which the single AQI number doesn't show. <Link to="/insights" className="font-medium text-fg underline decoration-line-strong underline-offset-2 hover:decoration-fg">What does this mean?</Link>
            </p>
          )}
          <p className="mt-4 text-[13px] font-medium text-fg">To stay safe</p>
          <ul className="mt-1.5 grid list-disc gap-x-10 gap-y-1.5 pl-4 text-[13px] leading-relaxed text-muted marker:text-amber-300 lg:grid-cols-2">
            {alert.measures.map((m) => <li key={m}>{m}</li>)}
          </ul>
        </div>
      </div>
    </section>
  )
}

/** Each pollutant as a bar (its CPCB sub-index); the tick in the middle is its national safe limit (sub-index 100). */
function PollutantBars({ data }: { data: LiveResponse }) {
  const subs = [...data.cpcb.sub_indices].sort((a, b) => b.sub_index - a.sub_index)
  return (
    <Card title="Pollutants" subtitle="Each one compared with its safe limit">
      {!subs.length ? <p className="text-sm text-subtle">No pollutant readings.</p> : (
        <ul className="grid gap-x-10 gap-y-4 sm:grid-cols-2 xl:grid-cols-1">
          {subs.map((s) => {
            const c = categoryOf(s.sub_index_rounded)
            const pct = percentOfLimit(s.pollutant, s.concentration)
            return (
              <li key={s.pollutant}>
                <div className="flex items-baseline justify-between text-[13px]">
                  <span className="font-medium text-fg">{pollutantLabel(s.pollutant)}</span>
                  <span className={`tabular-nums ${s.sub_index >= 100 ? 'text-fg' : 'text-subtle'}`}>{pct != null ? `${pct}% of limit` : `index ${s.sub_index_rounded}`}</span>
                </div>
                <div className="relative mt-2 h-1.5 rounded-full bg-raised">
                  <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${Math.min(100, s.sub_index / 2)}%`, backgroundColor: c.bg }} />
                  <span aria-hidden className="absolute -top-1 left-1/2 h-3.5 w-px bg-muted/60" />
                </div>
              </li>
            )
          })}
        </ul>
      )}
      <p className="mt-5 flex items-center gap-2 text-[11px] text-subtle"><span className="h-3 w-px bg-muted/60" aria-hidden /> = national limit</p>
    </Card>
  )
}

/** A go-out verdict as a small coloured label. */
function Verdict({ category, size = 'md' }: { category: Category; size?: 'sm' | 'md' }) {
  const advice = SAFETY[category.name]
  const style = LEVEL_STYLE[advice.level]
  return (
    <span className={`inline-flex items-center rounded-md border font-medium ${size === 'sm' ? 'px-1.5 py-0.5 text-[11px] leading-snug' : 'px-2.5 py-1 text-[13px] whitespace-nowrap'}`}
      style={{ color: style.text, backgroundColor: style.bg, borderColor: style.border }}>
      {advice.verdict}
    </span>
  )
}

/** What to do today: going out, masks, at home, and people who are more sensitive. */
function SafetyCard({ category, partial, basis, advice }: { category: Category; partial: boolean; basis: LiveResponse['basis']; advice?: SafetyAdvice }) {
  const a = advice ?? SAFETY[category.name]
  const items = [
    { icon: Footprints, title: 'Going out', text: a.outdoors },
    { icon: Shield, title: 'Mask', text: a.mask },
    { icon: House, title: 'At home', text: a.home },
    { icon: HeartPulse, title: 'Sensitive groups', text: a.sensitive },
  ]
  return (
    <Card className="lg:col-span-3" title={<span className="flex items-center gap-2"><ShieldPlus className="h-4 w-4 text-fg" aria-hidden />Safety today</span>}
      subtitle={basis === 'city_24h' ? 'Based on the city\'s average over the last 24 hours' : 'Based on the latest reading, which can change within hours'} actions={<Verdict category={category} />}>
      <ul className="grid gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-2 xl:grid-cols-4">
        {items.map(({ icon: Icon, title, text }) => (
          <li key={title} className="flex gap-3 bg-surface p-4">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-line bg-raised text-muted"><Icon className="h-4 w-4" aria-hidden /></span>
            <div>
              <p className="text-[13px] font-medium text-fg">{title}</p>
              <p className="mt-0.5 text-[13px] leading-relaxed text-muted">{text}</p>
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-xs text-subtle">
        {partial && <span className="text-amber-200/90">Based on the few pollutants reported, so the air may be worse than this. </span>}
        General guidance based on CPCB's health statements, not medical advice.
      </p>
    </Card>
  )
}

/** Today and the next few days: CPCB's reading moved by Open-Meteo's forecast, or WAQI's own forecast as a backup. */
function ComingDays({ city }: { city: LiveCity }) {
  const f = useLiveForecast(city)
  const now = adviceFor(useLive(city).data)?.category
  const today = todayInIndia()
  const todayAqi = f.data?.days.find((d) => d.date === today)?.aqi
  const forecastNow = todayAqi != null ? categoryOf(todayAqi) : undefined
  return (
    <Card className="lg:col-span-3" title={<span className="flex items-center gap-2"><CalendarDays className="h-4 w-4 text-fg" aria-hidden />Coming days</span>}
      actions={f.data && <p className="hidden text-xs text-subtle sm:block">{f.data.provider === 'waqi' ? 'Forecast by WAQI · estimated on the CPCB scale' : "Estimate · from CPCB's readings and Open-Meteo's forecast"}</p>}>
      {f.isPending ? <Loading label="Loading the forecast…" />
        : f.error || !f.data?.days.length ? <p className="text-sm text-subtle">The forecast for {cityLabel(city)} isn't available right now.</p>
          : (
            <>
              {now && forecastNow && now.min > forecastNow.min && (
                <p className="mb-4 text-[13px] text-amber-200/90">
                  The current AQI ({now.name}) is worse than today's forecast ({forecastNow.name}). Today's advice follows the
                  current AQI; the coming days may also turn out worse than forecast.
                </p>
              )}
              {now && forecastNow && now.min < forecastNow.min && (
                <p className="mb-4 text-[13px] text-muted">
                  The current AQI ({now.name}) is better than the forecast for today as a whole ({forecastNow.name}), so it may get worse.
                </p>
              )}
              <ForecastStrip days={f.data.days} today={today} now={now} rangeIsLikely={f.data.provider !== 'waqi'} />
            </>
          )}
    </Card>
  )
}

/** `now` is the live category: today's advice uses it when it is worse than the forecast, so the page never gives two answers. */
function ForecastStrip({ days, today, now, rangeIsLikely }: { days: NonNullable<ReturnType<typeof useLiveForecast>['data']>['days']; today: string; now?: Category; rangeIsLikely: boolean }) {
  const label = (d: string) => {
    const diff = Math.round((Date.parse(d) - Date.parse(today)) / 86_400_000)
    if (diff === 0) return 'Today'
    if (diff === 1) return 'Tomorrow'
    return new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'long' })
  }
  const max = Math.max(...days.map((d) => d.aqi_high ?? d.aqi), 100)
  return (
    <ol className={`no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 sm:grid sm:grid-cols-3 ${days.length > 5 ? 'lg:grid-cols-6' : 'lg:grid-cols-5'}`}>
      {days.map((d) => {
        const cat = categoryOf(d.aqi)
        const adviceCat = d.date === today && now && now.min > cat.min ? now : cat
        return (
          <li key={d.date} className="w-36 shrink-0 rounded-lg border border-line bg-raised/40 p-3.5 transition-colors hover:border-line-strong sm:w-auto">
            <p className="text-xs font-medium text-muted">{label(d.date)}</p>
            <p className="mt-1.5 font-display text-2xl font-semibold tabular-nums text-fg">{d.aqi}</p>
            <div className="mt-1.5"><CategoryBadge category={d.category} size="sm" /></div>
            <div className="mt-2"><Verdict category={adviceCat} size="sm" /></div>
            {/* The day's range as a small bar on a shared scale. */}
            <div className="relative mt-3 h-1 rounded-full bg-line" aria-hidden>
              <span className="absolute inset-y-0 rounded-full" style={{
                left: `${((d.aqi_low ?? d.aqi) / max) * 100}%`,
                width: `${Math.max(2, (((d.aqi_high ?? d.aqi) - (d.aqi_low ?? d.aqi)) / max) * 100)}%`,
                backgroundColor: cat.bg,
              }} />
            </div>
            {d.aqi_low != null && d.aqi_high != null && d.aqi_low !== d.aqi_high && (
              <p className="mt-1.5 text-[11px] tabular-nums text-subtle">{rangeIsLikely ? `Likely ${d.aqi_low}–${d.aqi_high}` : `${d.aqi_low}–${d.aqi_high} during the day`}</p>
            )}
          </li>
        )
      })}
    </ol>
  )
}

function CityTile({ city, onSelect }: { city: LiveCity; onSelect: () => void }) {
  const live = useLive(city)
  const aqi = live.data?.cpcb.aqi
  const cat = aqi != null ? categoryOf(aqi) : undefined
  return (
    <button onClick={onSelect}
      className="group relative overflow-hidden rounded-xl border border-line bg-surface/80 p-4 text-left transition hover:-translate-y-px hover:border-line-strong hover:bg-raised/50">
      {cat && <span aria-hidden className="absolute inset-x-0 top-0 h-0.5" style={{ backgroundColor: cat.bg }} />}
      <div className="flex items-center justify-between">
        <p className="truncate text-[13px] font-medium text-muted group-hover:text-fg">{cityLabel(city)}</p>
        <ArrowRight className="h-3.5 w-3.5 text-subtle opacity-0 transition group-hover:translate-x-0.5 group-hover:opacity-100" aria-hidden />
      </div>
      {live.isPending && <Skeleton className="mt-3 h-8 w-16" />}
      {live.error && <p className="mt-3 text-[13px] text-subtle">No reading now</p>}
      {live.data && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span className="font-display text-2xl font-semibold tabular-nums text-fg">{aqi ?? '–'}</span>
          <CategoryBadge category={live.data.cpcb.category} size="sm" />
        </div>
      )}
    </button>
  )
}
