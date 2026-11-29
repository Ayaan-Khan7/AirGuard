import { QueryClientProvider } from '@tanstack/react-query'
import { lazy } from 'react'
import { BrowserRouter, Link, Route, Routes } from 'react-router'
import { queryClient } from './api/hooks'
import { Layout } from './components/Layout'
import { Empty } from './components/ui'
import { Home } from './pages/Home'

// Each page is downloaded only when first opened. The charting library is large,
// and the Home page doesn't need it, so the first load stays small.
const CityExplorer = lazy(() => import('./pages/CityExplorer').then((m) => ({ default: m.CityExplorer })))
const HiddenRisk = lazy(() => import('./pages/HiddenRisk').then((m) => ({ default: m.HiddenRisk })))
const Events = lazy(() => import('./pages/Events').then((m) => ({ default: m.Events })))
const Forecast = lazy(() => import('./pages/Forecast').then((m) => ({ default: m.Forecast })))
const Calculator = lazy(() => import('./pages/Calculator').then((m) => ({ default: m.Calculator })))
const Live = lazy(() => import('./pages/Live').then((m) => ({ default: m.Live })))
const About = lazy(() => import('./pages/About').then((m) => ({ default: m.About })))

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        {/* The Suspense fallback lives inside Layout (around <Outlet />), so the header
            and navigation stay visible while a page's code downloads. */}
        <Routes>
            <Route element={<Layout />}>
              <Route index element={<Home />} />
              <Route path="live" element={<Live />} />
              <Route path="explore" element={<CityExplorer />} />
              <Route path="hidden-risk" element={<HiddenRisk />} />
              <Route path="events" element={<Events />} />
              <Route path="forecast" element={<Forecast />} />
              <Route path="calculator" element={<Calculator />} />
              <Route path="about" element={<About />} />
              <Route path="*" element={<Empty>Page not found. <Link className="text-brand-700 underline" to="/">Go home</Link></Empty>} />
            </Route>
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  )
}
