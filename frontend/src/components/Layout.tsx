import { Building, Calculator, Gauge, Info, Lightbulb, type LucideIcon } from 'lucide-react'
import { Suspense, useId } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router'
import { useHealth } from '../api/hooks'
import { Loading, WakeUpBanner } from './ui'

const LINKS: { to: string; label: string; icon: LucideIcon }[] = [
  { to: '/', label: 'Now', icon: Gauge },
  { to: '/cities', label: 'Cities', icon: Building },
  { to: '/insights', label: 'Insights', icon: Lightbulb },
  { to: '/calculator', label: 'Calculator', icon: Calculator },
]

export function Logo({ className = 'h-8 w-8' }: { className?: string }) {
  // Each logo needs its own gradient id: the sidebar copy is hidden on phones, and a
  // gradient inside a hidden element would leave the visible logo blank.
  const id = useId()
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#34d399" />
          <stop offset="1" stopColor="#0d9488" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="8" fill={`url(#${id})`} />
      <path d="M7 12.5h11.5a3.5 3.5 0 1 0-3.4-4.3M7 17h16a3.5 3.5 0 1 1-3.4 4.3M7 21.5h7" fill="none"
        stroke="#04140d" strokeWidth="2.3" strokeLinecap="round" />
    </svg>
  )
}

const Brand = () => (
  <Link to="/" className="flex items-center gap-2.5">
    <Logo />
    <span className="font-display text-[17px] font-semibold tracking-tight text-fg">AirGuard</span>
  </Link>
)

/** "Live data on / off", from the API's health check. */
function Status() {
  const health = useHealth()
  const providers = health.data?.live_providers_enabled ?? []
  const state = health.isPending ? 'checking' : health.error ? 'offline' : providers.length ? 'live' : 'history'
  const dot = { checking: 'bg-subtle', offline: 'bg-rose-400', live: 'bg-accent', history: 'bg-amber-400' }[state]
  const text = {
    checking: 'Connecting…', offline: 'API unreachable',
    live: `Live data · ${providers.map((p) => (p === 'waqi' ? 'WAQI' : 'OpenAQ')).join(', ')}`, history: 'History only',
  }[state]
  return (
    <div className="flex items-center gap-2 text-xs text-muted">
      <span className="relative flex h-2 w-2">
        {state === 'live' && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-accent opacity-40" />}
        <span className={`relative inline-flex h-2 w-2 rounded-full ${dot}`} />
      </span>
      {text}
    </div>
  )
}

export function Layout() {
  const { pathname } = useLocation()
  return (
    <div className="min-h-screen lg:pl-60">
      {/* Desktop: fixed sidebar. */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-line bg-[#080e1b]/95 px-3 py-5 lg:flex">
        <div className="px-2.5"><Brand /></div>
        <nav aria-label="Main" className="mt-8 flex flex-col gap-0.5">
          <p className="mb-2 px-2.5 text-[11px] font-medium tracking-wider text-subtle uppercase">Dashboard</p>
          {LINKS.map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={to} end={to === '/'}
              className={({ isActive }) => `group relative flex h-9 items-center gap-3 rounded-lg px-2.5 text-sm font-medium transition-colors ${isActive
                ? 'bg-raised text-fg' : 'text-muted hover:bg-raised/60 hover:text-fg'}`}>
              {({ isActive }) => (
                <>
                  {isActive && <span className="absolute top-2 bottom-2 left-0 w-0.5 rounded-full bg-accent" aria-hidden />}
                  <Icon className={`h-4 w-4 ${isActive ? 'text-accent' : 'text-subtle group-hover:text-muted'}`} aria-hidden />
                  {label}
                </>
              )}
            </NavLink>
          ))}
        </nav>
        <div className="mt-auto space-y-4">
          <NavLink to="/about"
            className={({ isActive }) => `flex h-9 items-center gap-3 rounded-lg px-2.5 text-sm font-medium transition-colors ${isActive ? 'bg-raised text-fg' : 'text-muted hover:bg-raised/60 hover:text-fg'}`}>
            <Info className="h-4 w-4 text-subtle" aria-hidden /> About & method
          </NavLink>
          <div className="rounded-lg border border-line bg-surface p-3">
            <Status />
            <p className="mt-2 text-[11px] leading-relaxed text-subtle">CPCB data 2015–2020 · AQI by the official CPCB method · Not medical advice</p>
          </div>
        </div>
      </aside>

      {/* Tablet and phone: top bar. Tablet shows the tabs here; phones use the bottom bar. */}
      <header className="sticky top-0 z-30 border-b border-line bg-canvas/85 backdrop-blur-lg lg:hidden">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4">
          <Brand />
          <nav aria-label="Main" className="hidden items-center gap-1 sm:flex">
            {LINKS.map(({ to, label, icon: Icon }) => (
              <NavLink key={to} to={to} end={to === '/'}
                className={({ isActive }) => `flex h-8 items-center gap-2 rounded-md px-3 text-[13px] font-medium transition-colors ${isActive ? 'bg-raised text-fg' : 'text-muted hover:text-fg'}`}>
                <Icon className="h-4 w-4" aria-hidden />{label}
              </NavLink>
            ))}
          </nav>
          <Link to="/about" aria-label="About & method" className="flex h-8 w-8 items-center justify-center rounded-md text-muted hover:bg-raised hover:text-fg sm:hidden">
            <Info className="h-4 w-4" aria-hidden />
          </Link>
        </div>
      </header>

      <WakeUpBanner />

      <main>
        {/* The key replays the entrance animation on each page. */}
        <div key={pathname} className="animate-fade-up mx-auto max-w-6xl px-4 pt-6 pb-28 sm:px-6 sm:pt-8 sm:pb-12 lg:px-10 lg:pt-10">
          <Suspense fallback={<Loading label="Loading page…" />}>
            <Outlet />
          </Suspense>
        </div>
      </main>

      <footer className="hidden border-t border-line sm:block lg:hidden">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-6 py-5 text-xs text-subtle">
          <Status />
          <p>CPCB data 2015–2020 · WAQI and OpenAQ · Not medical advice · <Link to="/about" className="text-muted hover:text-fg">About & method</Link></p>
        </div>
      </footer>

      {/* Phones: bottom tab bar within thumb reach. */}
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-[#080e1b]/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-lg sm:hidden">
        <div className="grid grid-cols-4">
          {LINKS.map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={to} end={to === '/'}
              className={({ isActive }) => `flex flex-col items-center gap-1 py-2.5 text-[11px] font-medium transition-colors ${isActive ? 'text-accent' : 'text-subtle'}`}>
              <Icon className="h-5 w-5" aria-hidden />{label}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  )
}
