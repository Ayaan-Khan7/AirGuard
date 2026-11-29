/**
 * Small shared building blocks: category badge, loading / error / empty states,
 * page header, card, and the "waking up the server" banner.
 */
import { useIsFetching } from '@tanstack/react-query'
import { useEffect, useState, type ReactNode } from 'react'
import { ApiError } from '../api/client'
import { categoryByName, categoryOf } from '../lib/aqi'

/** Category colour + text label together, so colour never carries meaning alone. */
export function CategoryBadge({ category, aqi, size = 'md' }: { category?: string | null; aqi?: number | null; size?: 'sm' | 'md' }) {
  const cat = categoryByName(category) ?? (aqi != null ? categoryOf(aqi) : undefined)
  if (!cat) return <span className="text-sm text-slate-500">No category</span>
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full font-semibold ring-1 ring-black/10 ring-inset ${size === 'sm' ? 'px-2 py-0.5 text-xs' : 'px-3 py-1 text-sm'}`}
      style={{ backgroundColor: cat.bg, color: cat.text }}
    >
      {cat.name}
    </span>
  )
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return (
    <div role="status" className="flex items-center gap-3 py-8 text-sm text-slate-500">
      <span className="h-5 w-5 animate-spin rounded-full border-2 border-slate-200 border-t-brand-600" aria-hidden />
      {label}
    </div>
  )
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const message = error instanceof Error ? error.message : 'Something went wrong.'
  const status = error instanceof ApiError ? error.status : undefined
  return (
    <div role="alert" className="rounded-2xl border border-red-200 bg-red-50/70 p-4 text-red-900">
      <p className="font-semibold">{status === 404 ? 'Not found' : 'Could not load this data'}</p>
      <p className="mt-1 text-sm">{message}</p>
      {onRetry && (
        <button onClick={onRetry} className="mt-3 rounded-full bg-red-700 px-4 py-1.5 text-sm font-medium text-white transition hover:bg-red-800">
          Try again
        </button>
      )}
    </div>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-2xl border border-dashed border-slate-300 bg-white/60 p-8 text-center text-slate-600">{children}</div>
}

/** Renders loading / error / empty for a query, or the children when data is ready. */
export function QueryView<T>({ query, isEmpty, empty, loadingLabel, children }: {
  query: { data?: T; isPending: boolean; error: unknown; refetch: () => unknown }
  isEmpty?: (data: T) => boolean
  empty?: ReactNode
  loadingLabel?: string
  children: (data: T) => ReactNode
}) {
  if (query.isPending) return <Loading label={loadingLabel} />
  if (query.error) return <ErrorState error={query.error} onRetry={() => query.refetch()} />
  if (query.data === undefined || isEmpty?.(query.data)) return <Empty>{empty ?? 'No data available.'}</Empty>
  return <>{children(query.data)}</>
}

export function PageHeader({ title, intro, eyebrow }: { title: string; intro?: ReactNode; eyebrow?: string }) {
  return (
    <header className="mb-8">
      {eyebrow && <p className="mb-2 text-xs font-semibold uppercase tracking-[0.14em] text-brand-700">{eyebrow}</p>}
      <h1 className="text-3xl font-extrabold text-ink-900 sm:text-4xl">{title}</h1>
      {intro && <div className="mt-3 max-w-3xl text-base leading-relaxed text-slate-600 sm:text-lg">{intro}</div>}
    </header>
  )
}

export function Card({ title, subtitle, children, className = '' }: { title?: ReactNode; subtitle?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgb(15_23_42/0.04),0_8px_24px_-12px_rgb(15_23_42/0.08)] sm:p-6 ${className}`}>
      {title && <h2 className="text-lg font-bold text-ink-900">{title}</h2>}
      {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
      <div className={title || subtitle ? 'mt-5' : ''}>{children}</div>
    </section>
  )
}

/** A small number with a label, used for headline figures. */
export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-medium uppercase tracking-wider text-slate-500">{label}</dt>
      <dd className="mt-1 font-display text-3xl font-extrabold tabular-nums text-ink-900">{value}</dd>
      {hint && <dd className="mt-1 text-sm text-slate-500">{hint}</dd>}
    </div>
  )
}

/**
 * The free backend sleeps when idle and needs up to a minute to start. If any
 * request has been running for more than 4 seconds, explain the wait.
 */
export function WakeUpBanner() {
  const fetching = useIsFetching()
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    if (!fetching) return
    const timer = setTimeout(() => setSlow(true), 4000)
    // Cleanup runs when requests finish (or the count changes): reset the timer and banner.
    return () => {
      clearTimeout(timer)
      setSlow(false)
    }
  }, [fetching])
  if (!fetching || !slow) return null
  return (
    <div role="status" className="bg-ink-900 px-4 py-2 text-center text-sm text-slate-200">
      <span className="mr-2 inline-block h-3 w-3 animate-spin rounded-full border-2 border-slate-500 border-t-brand-300 align-middle" aria-hidden />
      Waking up the server… The free server sleeps when idle, so the first request can take up to a minute.
    </div>
  )
}
