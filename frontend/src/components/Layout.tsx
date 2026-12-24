import { Menu, X } from 'lucide-react'
import { Suspense, useEffect, useId, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router'
import { useHealth } from '../api/hooks'
import { providerName } from '../lib/live'
import { Loading, WakeUpBanner } from './ui'

const LINKS = [
  { to: '/', label: 'Now' },
  { to: '/map', label: 'Map' },
  { to: '/cities', label: 'Cities' },
  { to: '/insights', label: 'Insights' },
  { to: '/about', label: 'About' },
]

export function Logo({ className = 'h-8 w-8' }: { className?: string }) {
  // Each logo needs its own gradient id: two logos sharing one id would
  // break if the first were hidden.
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
function Status({ short = false }: { short?: boolean }) {
  const health = useHealth()
  const providers = health.data?.live_providers_enabled ?? []
  const state = health.isPending ? 'checking' : health.error ? 'offline' : providers.length ? 'live' : 'history'
  const dot = { checking: 'bg-subtle', offline: 'bg-rose-400', live: 'bg-accent', history: 'bg-amber-400' }[state]
  const text = {
    checking: 'Connecting…', offline: 'API unreachable',
    live: short ? 'Live data' : `Live data · ${providers.map(providerName).join(', ')}`, history: 'History only',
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
  const [open, setOpen] = useState(false)
  const menuId = useId()
  useEffect(() => {
    if (!open) return
    const close = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('keydown', close)
    return () => document.removeEventListener('keydown', close)
  }, [open])

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-30 border-b border-line bg-canvas/80 backdrop-blur-md">
        <div className="relative mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6">
          <Brand />
          <nav aria-label="Main" className="absolute top-1/2 left-1/2 hidden -translate-x-1/2 -translate-y-1/2 items-center gap-8 md:flex">
            {LINKS.map(({ to, label }) => (
              <NavLink key={to} to={to} end={to === '/'}
                className={({ isActive }) => `py-2 text-sm transition-colors hover:text-fg ${isActive ? 'text-fg' : 'text-muted'}`}>
                {label}
              </NavLink>
            ))}
          </nav>
          <div className="hidden md:block"><Status short /></div>
          <button type="button" onClick={() => setOpen(!open)} aria-label={open ? 'Close menu' : 'Open menu'} aria-expanded={open} aria-controls={menuId}
            className="-mr-2 flex h-11 w-11 items-center justify-center rounded-lg text-fg md:hidden">
            {open ? <X className="h-6 w-6" aria-hidden /> : <Menu className="h-6 w-6" aria-hidden />}
          </button>
        </div>
        {open && (
          <nav id={menuId} aria-label="Main" className="animate-slide-down absolute inset-x-0 top-full border-y border-line bg-canvas px-4 pt-2 pb-5 md:hidden">
            {LINKS.map(({ to, label }) => (
              <NavLink key={to} to={to} end={to === '/'} onClick={() => setOpen(false)}
                className={({ isActive }) => `flex h-12 items-center text-base ${isActive ? 'text-fg' : 'text-muted'}`}>
                {label}
              </NavLink>
            ))}
            <div className="mt-2 border-t border-line pt-4"><Status /></div>
          </nav>
        )}
      </header>

      <WakeUpBanner />

      <main className="flex-1 overflow-x-clip">
        {/* The key replays the entrance animation on each page. */}
        <div key={pathname} className="animate-fade-up mx-auto max-w-6xl px-4 pt-10 pb-16 sm:px-6 sm:pt-14 sm:pb-20">
          <Suspense fallback={<Loading label="Loading page…" />}>
            <Outlet />
          </Suspense>
        </div>
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-6 text-xs text-subtle sm:px-6">
          <Status />
          <p>AQI by the official CPCB method · Not medical advice · <Link to="/about" className="text-muted hover:text-fg">About & method</Link></p>
        </div>
      </footer>
    </div>
  )
}
