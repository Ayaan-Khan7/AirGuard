import { CloudOff, LocateFixed, MapPin, RefreshCw, TriangleExclamationPoint } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { useStations } from '../api/hooks'
import { StationMap } from '../components/StationMap'
import { Button, Card, CategoryBadge, Loading, PageHeader, SearchSelect } from '../components/ui'
import { pollutantAlert } from '../lib/alert'
import { CATEGORIES, categoryOf, cityLabel, percentOfLimit, pollutantLabel, timeAgo } from '../lib/aqi'
import { ALL_CITIES, cityNear, citySearchNames, cityWithState } from '../lib/cities'
import { cpcbHasNoStations, liveErrorText } from '../lib/live'
import { SAFETY } from '../lib/safety'
import { FAR_KM, OUTSIDE_KM, formatKm, hasPlace, lacksPm25, nearestStation, stationName, type Point, type Station } from '../lib/stations'
import { SURFACE_GRADIENT } from '../lib/surface'

const NONE: Station[] = []

/** How a station was chosen: directly, or as the nearest one to a place. */
interface Choice { name: string; from?: { place: Point; km: number; mine: boolean } }

/** Where the browser says the visitor is, and how exact that is. */
interface Me { place: Point; accuracyKm: number; at: number }
/** Above this, the browser is guessing (often from the internet connection), so say so. */
const VAGUE_KM = 2

const Notice = ({ text }: { text: string }) => (
  <p role="status" className={text ? 'mb-3 rounded-lg border border-amber-400/25 bg-amber-400/[.07] px-4 py-3 text-sm text-amber-100' : 'sr-only'}>{text}</p>
)

export function MapPage() {
  const [params, setParams] = useSearchParams()
  const asked = params.get('city')?.toLowerCase()
  const city = ALL_CITIES.find((c) => c.toLowerCase() === asked) ?? 'Delhi'
  const [me, setMe] = useState<Me | null>(null)
  const [message, setMessage] = useState('')
  const [locating, setLocating] = useState(false)

  const open = (c: string) => setParams({ city: c }, { replace: true })
  /** Opens the map of the visitor's own city, whichever city is showing now. */
  const locate = () => {
    if (!navigator.geolocation) { setMessage("This browser can't share its location. Choose your city instead."); return }
    setLocating(true)
    setMessage('')
    navigator.geolocation.getCurrentPosition(
      ({ coords: { latitude, longitude, accuracy } }) => {
        setLocating(false)
        const place = { latitude, longitude }
        const near = cityNear(place)
        if (near.outside > OUTSIDE_KM) {
          setMe(null)
          setMessage(`Your browser places you about ${formatKm(near.km)} from ${cityLabel(near.city)}, the closest city on this map. That is too far to say anything about your air.`)
          return
        }
        setMe({ place, accuracyKm: (accuracy ?? 0) / 1000, at: Date.now() })
        open(near.city)
      },
      (e) => {
        setLocating(false)
        setMessage(e.code === 1 ? 'Location is blocked for this site. Allow it in your browser, or choose your city instead.' : "Couldn't find your location. Choose your city instead.")
      },
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 60_000 })
  }
  return (
    <>
      <PageHeader eyebrow="Live map" title={`${cityLabel(city)} pollution map`}
        intro="A city's AQI is an average. See how pollution varies across the city, and find the monitoring station nearest to you."
        actions={(
          <div className="flex w-full flex-wrap gap-2 sm:w-auto sm:flex-nowrap">
            <SearchSelect label="City" placeholder="Search a city or state…" options={ALL_CITIES} value={city} render={cityWithState} otherNames={citySearchNames}
              onChange={(c) => { setMe(null); setMessage(''); open(c) }} />
            <Button variant="secondary" className="shrink-0 whitespace-nowrap" icon={<LocateFixed />} onClick={locate} disabled={locating}>{locating ? 'Locating…' : 'Near me'}</Button>
          </div>
        )} />
      <Notice text={message} />
      {/* The key starts afresh for each city and each "Near me": no station or message carried over. */}
      <CityMap key={`${city} ${me?.at}`} city={city} me={me} />
    </>
  )
}

function CityMap({ city, me }: { city: string; me: Me | null }) {
  const q = useStations(city)
  const stations = q.data?.stations ?? NONE
  const placed = useMemo(() => stations.filter(hasPlace), [stations])
  const ranked = useMemo(() => [...stations].sort((a, b) => b.aqi - a.aqi), [stations])
  // The range quoted for the city: a station without PM2.5 must not be called the cleanest.
  const complete = ranked.filter((s) => !lacksPm25(s))
  const [highest, lowest] = [complete[0], complete[complete.length - 1]]
  const names = useMemo(() => stations.map((s) => s.name).sort(), [stations])
  const [chosen, setChosen] = useState<Choice | null>(null)
  const [message, setMessage] = useState('')
  // Until the visitor picks something else, "Near me" shows the station nearest to them.
  const mine = useMemo<Choice | null>(() => {
    const best = me && nearestStation(placed, me.place)
    return best ? { name: best.station.name, from: { place: me.place, km: best.km, mine: true } } : null
  }, [me, placed])
  const choice = chosen ?? mine
  const short = (name: string) => stationName(name, city)

  const select = (name: string) => { setMessage(''); setChosen({ name }) }
  const pick = (place: Point) => {
    const best = nearestStation(placed, place)
    if (!best) return
    if (best.km > OUTSIDE_KM) {
      setMessage(`That place is ${formatKm(best.km)} from the nearest ${cityLabel(city)} station, so this map can't tell you about the air there.`)
      return
    }
    setMessage('')
    setChosen({ name: best.station.name, from: { place, km: best.km, mine: false } })
  }
  const station = stations.find((s) => s.name === choice?.name)

  // On phones the details sit below the map, so bring them into view.
  const details = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!choice || !window.matchMedia?.('(max-width: 1023px)').matches) return
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    details.current?.scrollIntoView({ block: 'nearest', behavior: still ? 'auto' : 'smooth' })
  }, [choice])

  return (
    <>
      {q.isPending ? <Card><Loading label={`Getting ${cityLabel(city)}'s stations…`} /></Card>
        : !q.data ? (
          <Card>
            <div className="flex flex-col items-center py-10 text-center">
              <span className="flex h-12 w-12 items-center justify-center rounded-xl border border-line bg-raised"><CloudOff className="h-5 w-5 text-muted" aria-hidden /></span>
              <p className="mt-4 max-w-md text-fg">{cpcbHasNoStations(q.error)
                ? `CPCB has no usable station readings for ${cityLabel(city)} right now, so there is no map to show. Try another city.` : liveErrorText(q.error)}</p>
              <Button variant="secondary" size="sm" className="mt-5" icon={<RefreshCw />} onClick={() => q.refetch()}>Try again</Button>
            </div>
          </Card>
        ) : (
          <>
            <Notice text={message} />
            {complete.length < 3 && (
              <p className="mb-3 text-sm text-muted">
                {complete.length === 0
                  ? "No colours for now: PM2.5 isn't being measured here, and without it the map could look cleaner than the air is."
                  : `Only ${complete.length === 1 ? 'one station here measures' : 'two stations here measure'} PM2.5, so the colours show little about differences within the city.`}
              </p>
            )}
            <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-3">
              <div className="lg:col-span-2">
                <div className="relative z-20 mb-3">
                  <SearchSelect label="Station" placeholder="Search stations…" options={names} value={choice?.name ?? ''} onChange={select}
                    render={(n) => (n ? short(n) : 'Find a station')} />
                </div>
                <div className="isolate overflow-hidden rounded-xl border border-line bg-surface p-2">
                  <StationMap stations={placed} city={city} selected={choice?.name ?? null} place={choice?.from?.place ?? null} onSelect={select} onPick={pick} />
                </div>
                {/* The same 0-500 scale as the layer; each category's name sits under its own colour. */}
                <div className="mt-3">
                  <div aria-hidden className="h-2.5 rounded-full" style={{ background: SURFACE_GRADIENT }} />
                  <ul aria-label="AQI colours" className="mt-1.5 flex text-[10px] leading-tight text-muted sm:text-xs">
                    {CATEGORIES.map((c) => (
                      <li key={c.name} className="text-center" style={{ width: `${(c.max - c.min + 1) / 5}%` }}>
                        <span className="hidden sm:inline">{c.name}<br /></span><span className="tabular-nums text-subtle">{c.min}–{c.max}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <p className="mt-3 text-xs leading-relaxed text-subtle">
                  <strong className="font-medium text-muted">Colours between stations are estimates.</strong> The AQI is measured only at the white dots (zoom in to
                  see the numbers); in between it is worked out from nearby stations and can be well off, so check the nearest station
                  before you decide. No colour means no station is close. “Near me” runs in your browser, and your location is not sent
                  to AirGuard. The background map is loaded from OpenStreetMap.
                </p>
              </div>

              <div className="flex flex-col gap-4">
                {station
                  ? <div ref={details} className="scroll-my-20"><StationPanel station={station} choice={choice!} vagueKm={choice!.from?.mine && me && me.accuracyKm > VAGUE_KM ? me.accuracyKm : null} city={city} cityAqi={q.data.city_aqi} /></div>
                  : (
                    <Card title={`${cityLabel(city)} now`} subtitle={`Updated ${timeAgo(q.data.measured_at)}`}>
                      <p className="flex flex-wrap items-center gap-2"><span className="font-display text-4xl font-semibold tabular-nums text-fg">{q.data.city_aqi}</span><CategoryBadge category={categoryOf(q.data.city_aqi).name} /></p>
                      <p className="mt-3 text-sm leading-relaxed text-muted">
                        {stations.length === 1 ? <>Measured at one station, {short(stations[0].name)}.</> : <>That is the average of {stations.length} stations.</>}{' '}
                        {complete.length > 1 && <>Those that measure PM2.5 range from <strong className="font-medium text-fg">{lowest.aqi}</strong> in {short(lowest.name)} to{' '}
                          <strong className="font-medium text-fg">{highest.aqi}</strong> in {short(highest.name)}.</>}
                      </p>
                      <p className="mt-3 text-sm text-subtle">Select a station, or tap anywhere on the map to find the nearest one.</p>
                    </Card>
                  )}
                <Card title="All stations" subtitle="Highest AQI first">
                  <ul className="-mx-2 max-h-72 overflow-y-auto">
                    {ranked.map((s) => {
                      const c = categoryOf(s.aqi)
                      return (
                        <li key={s.name}>
                          <button type="button" onClick={() => select(s.name)} aria-pressed={s.name === choice?.name}
                            className={`flex w-full items-center gap-3 rounded-md px-2 py-2 text-left text-[13px] hover:bg-raised ${s.name === choice?.name ? 'bg-raised text-fg' : 'text-muted'}`}>
                            <span className="h-2.5 w-2.5 shrink-0 rounded-full border border-white/30" style={{ backgroundColor: c.bg }} aria-hidden />
                            <span className="min-w-0 flex-1 truncate">{short(s.name)}{lacksPm25(s) && <span className="text-subtle"> · no PM2.5</span>}</span>
                            <span className="sr-only">{c.name}</span>
                            <span className="font-medium tabular-nums text-fg">{s.aqi}</span>
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                </Card>
              </div>
            </div>
          </>
        )}
    </>
  )
}

function StationPanel({ station, choice, vagueKm, city, cityAqi }: { station: Station; choice: Choice; vagueKm: number | null; city: string; cityAqi: number }) {
  const category = categoryOf(station.aqi)
  const alert = pollutantAlert(station, category)
  const advice = alert?.advice ?? SAFETY[category.name]
  const diff = station.aqi - cityAqi
  const subs = [...station.sub_indices].sort((a, b) => b.sub_index - a.sub_index)
  return (
    <section aria-label="Selected station" aria-live="polite" className="rounded-xl border border-line bg-surface p-5 sm:p-6">
      {choice.from && (
        <p className="mb-3 flex items-start gap-2 text-[13px] text-muted">
          <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          <span>Nearest station, {formatKm(choice.from.km)} from {choice.from.mine ? 'you' : 'the place you tapped'}.
            {choice.from.km > FAR_KM && <span className="text-amber-200/90"> That is far enough for the air to be quite different.</span>}
            {vagueKm && <span className="text-amber-200/90"> Your browser only knows your location to within about {formatKm(vagueKm)}. If this looks wrong, tap your area on the map.</span>}</span>
        </p>
      )}
      <h2 className="text-lg leading-snug font-semibold">{stationName(station.name, city)}</h2>
      <p className="mt-2 flex flex-wrap items-center gap-2"><span className="font-display text-4xl font-semibold tabular-nums text-fg">{station.aqi}</span><CategoryBadge category={category.name} /></p>
      <p className="mt-2 text-[13px] text-muted">
        {diff === 0 ? 'Same as the city average' : `${Math.abs(diff)} ${diff > 0 ? 'above' : 'below'} the city average`} · mostly {pollutantLabel(station.dominant)}
      </p>
      {lacksPm25(station) && (
        <p className="mt-3 text-[13px] leading-relaxed text-amber-200/90">
          This station isn't reporting PM2.5 now, which is often the worst pollutant. The air here may be worse than this number.
        </p>
      )}
      <div className={`mt-4 rounded-lg border p-3.5 text-[13px] leading-relaxed ${alert ? 'border-amber-400/30 bg-amber-400/[.07]' : 'border-line bg-raised/50'}`}>
        <p className={`flex gap-2 font-medium ${alert ? 'text-amber-100' : 'text-fg'}`}>
          {alert && <TriangleExclamationPoint className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" aria-hidden />}{alert?.title ?? advice.verdict}
        </p>
        <ul className="mt-2 list-disc space-y-1 pl-4 text-muted">
          {(alert?.measures ?? [advice.outdoors, advice.mask, advice.home]).map((m) => <li key={m}>{m}</li>)}
        </ul>
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-x-5 gap-y-1.5 text-[13px]">
        {subs.map((s) => (
          <div key={s.pollutant} className="flex justify-between">
            <dt className="text-muted">{pollutantLabel(s.pollutant)}</dt>
            <dd className={`tabular-nums ${s.sub_index_rounded > 100 ? 'font-medium text-fg' : 'text-subtle'}`}>{percentOfLimit(s.pollutant, s.concentration) ?? '–'}%</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-xs text-subtle">Share of each pollutant's safe limit. 24-hour averages (CO and O₃: 8-hour). Updated {timeAgo(station.measured_at)}. General guidance, not medical advice.</p>
    </section>
  )
}
