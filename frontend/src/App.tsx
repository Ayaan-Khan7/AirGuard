import { QueryClientProvider } from '@tanstack/react-query'
import { lazy } from 'react'
import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router'
import { queryClient } from './api/hooks'
import { Layout } from './components/Layout'
import { Empty } from './components/ui'
import { Home } from './pages/Home'

// Each page is downloaded only when first opened. The charting library is large,
// and the Home page doesn't need it, so the first load stays small.
const Cities = lazy(() => import('./pages/Cities').then((m) => ({ default: m.Cities })))
const Insights = lazy(() => import('./pages/Insights').then((m) => ({ default: m.Insights })))
const Calculator = lazy(() => import('./pages/Calculator').then((m) => ({ default: m.Calculator })))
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
            <Route path="cities" element={<Cities />} />
            <Route path="insights" element={<Insights />} />
            <Route path="calculator" element={<Calculator />} />
            <Route path="about" element={<About />} />
            {/* Old addresses from the previous design still work. */}
            <Route path="live" element={<Navigate to="/" replace />} />
            <Route path="explore" element={<Navigate to="/cities" replace />} />
            <Route path="hidden-risk" element={<Navigate to="/insights" replace />} />
            <Route path="events" element={<Navigate to="/insights?t=Lockdown" replace />} />
            <Route path="forecast" element={<Navigate to="/cities" replace />} />
            <Route path="*" element={<Empty>Page not found. <Link className="font-medium text-accent underline" to="/">Go home</Link></Empty>} />
          </Route>
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  )
}
