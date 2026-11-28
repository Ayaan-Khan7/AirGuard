import { Suspense } from 'react'
import { NavLink, Outlet } from 'react-router'
import { Loading, WakeUpBanner } from './ui'

const LINKS = [
  ['/', 'Live'], ['/explore', 'City Explorer'], ['/hidden-risk', 'Hidden Risk'], ['/events', 'Events'],
  ['/forecast', 'Forecast'], ['/calculator', 'AQI Calculator'], ['/about', 'About'],
] as const

export function Layout() {
  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <WakeUpBanner />
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto max-w-6xl px-4 py-3">
          <NavLink to="/" className="text-lg font-bold text-slate-900">
            AQI Insight <span className="font-normal text-slate-500">· when the index hides the risk</span>
          </NavLink>
          {/* Horizontal scroll on small screens instead of a hamburger menu: simpler and still usable. */}
          <nav aria-label="Main" className="-mx-1 mt-2 flex gap-1 overflow-x-auto pb-1">
            {LINKS.map(([to, label]) => (
              <NavLink
                key={to}
                to={to}
                end={to === '/'}
                className={({ isActive }) =>
                  `whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium ${isActive ? 'bg-sky-700 text-white' : 'text-slate-700 hover:bg-slate-100'}`}
              >
                {label}
              </NavLink>
            ))}
          </nav>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6">
        <Suspense fallback={<Loading label="Loading page…" />}>
          <Outlet />
        </Suspense>
      </main>
      <footer className="border-t border-slate-200 bg-white px-4 py-4 text-center text-xs text-slate-500">
        Historical data: CPCB via Kaggle (2015–2020). Live data: World Air Quality Index Project (waqi.info) and OpenAQ.
        AQI computed with the CPCB National AQI method. Not medical advice.
      </footer>
    </div>
  )
}
