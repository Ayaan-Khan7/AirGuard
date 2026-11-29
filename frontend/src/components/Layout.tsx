import { Suspense } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router'
import { Loading, WakeUpBanner } from './ui'

const LINKS = [
  ['/', 'Overview'], ['/live', 'Live AQI'], ['/explore', 'City Explorer'], ['/hidden-risk', 'Hidden Risk'], ['/events', 'Events'],
  ['/forecast', 'Forecast'], ['/calculator', 'Calculator'], ['/about', 'About'],
] as const

export function Logo({ className = 'h-8 w-8' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <rect width="32" height="32" rx="9" fill="currentColor" />
      <path d="M7 12.5h11.5a3.5 3.5 0 1 0-3.4-4.3M7 17h16.5a3.5 3.5 0 1 1-3.4 4.3M7 21.5h7" fill="none"
        stroke="#c9f5ec" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  )
}

export function Layout() {
  const { pathname } = useLocation()
  return (
    <div className="flex min-h-screen flex-col">
      <WakeUpBanner />
      <header className="sticky top-0 z-30 border-b border-slate-200/70 bg-white/80 backdrop-blur-lg">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-3 md:flex-row md:items-center md:justify-between md:gap-6">
          <Link to="/" className="flex shrink-0 items-center gap-2.5">
            <Logo className="h-8 w-8 text-brand-700" />
            <span className="font-display text-lg font-bold text-ink-900">AQI Insight</span>
          </Link>
          {/* Horizontal scroll on small screens instead of a hamburger menu: simpler and still usable. */}
          <nav aria-label="Main" className="-mx-1 flex gap-1 overflow-x-auto pb-1 md:pb-0">
            {LINKS.map(([to, label]) => (
              <NavLink
                key={to}
                to={to}
                end={to === '/'}
                className={({ isActive }) =>
                  `whitespace-nowrap rounded-full px-3.5 py-1.5 text-sm font-medium transition ${isActive
                    ? 'bg-ink-900 text-white shadow-sm'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'}`}
              >
                {label}
              </NavLink>
            ))}
          </nav>
        </div>
      </header>
      <main className="w-full flex-1">
        {/* The key restarts the entrance animation on each page. */}
        <div key={pathname} className={pathname === '/' ? 'animate-rise' : 'animate-rise mx-auto max-w-6xl px-4 py-8 sm:py-10'}>
          <Suspense fallback={<Loading label="Loading page…" />}>
            <Outlet />
          </Suspense>
        </div>
      </main>
      <footer className="mt-12 bg-ink-900 text-slate-400">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-8 text-sm md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-2.5">
            <Logo className="h-7 w-7 text-brand-600" />
            <span className="font-display font-semibold text-white">AQI Insight</span>
          </div>
          <p className="max-w-xl md:text-right">
            Historical data: CPCB via Kaggle (2015–2020). Live data: WAQI (waqi.info) and OpenAQ. AQI computed with the CPCB National AQI method. Not medical advice.
          </p>
        </div>
      </footer>
    </div>
  )
}
