/**
 * Shared building blocks of the AirGuard design system: category badge,
 * loading / error / empty states, page header, card, button, segmented control,
 * searchable select, and the "waking up the server" banner.
 */
import { useIsFetching } from '@tanstack/react-query'
import { Check, ChevronDown, CloudOff, RefreshCw, Search } from 'lucide-react'
import {
  useEffect, useId, useMemo, useRef, useState,
  type ButtonHTMLAttributes, type CSSProperties, type KeyboardEvent, type ReactNode,
} from 'react'
import { ApiError } from '../api/client'
import { categoryByName, categoryOf } from '../lib/aqi'

/**
 * Category label with its official CPCB colour as a dot. The text carries the
 * meaning; the colour supports it (readable on dark, and for colour-blind users).
 */
export function CategoryBadge({ category, aqi, size = 'md' }: { category?: string | null; aqi?: number | null; size?: 'sm' | 'md' }) {
  const cat = categoryByName(category) ?? (aqi != null ? categoryOf(aqi) : undefined)
  if (!cat) return <span className="text-sm text-subtle">No category</span>
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border font-medium whitespace-nowrap text-fg ${size === 'sm' ? 'px-2 py-0.5 text-xs' : 'px-2.5 py-1 text-[13px]'}`}
      style={{ borderColor: `${cat.bg}55`, backgroundColor: `${cat.bg}1f` }}
    >
      <span className={`rounded-full ${size === 'sm' ? 'h-1.5 w-1.5' : 'h-2 w-2'}`} style={{ backgroundColor: cat.bg }} aria-hidden />
      {cat.name}
    </span>
  )
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return (
    <div role="status" className="flex items-center gap-3 py-8 text-sm text-subtle">
      <span className="h-4 w-4 animate-spin rounded-full border-2 border-line-strong border-t-white" aria-hidden />
      {label}
    </div>
  )
}

/** A placeholder block shown while content loads. */
export function Skeleton({ className = '' }: { className?: string }) {
  return <span aria-hidden className={`block animate-pulse rounded-md bg-raised ${className}`} />
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const message = error instanceof Error ? error.message : 'Something went wrong.'
  const status = error instanceof ApiError ? error.status : undefined
  return (
    <div role="alert" className="flex gap-3 rounded-xl border border-rose-500/25 bg-rose-500/[.06] p-4">
      <CloudOff className="mt-0.5 h-5 w-5 shrink-0 text-rose-300" aria-hidden />
      <div className="text-sm">
        <p className="font-medium text-fg">{status === 404 ? 'Not found' : 'Could not load this data'}</p>
        <p className="mt-0.5 text-muted">{message}</p>
        {onRetry && <Button variant="secondary" size="sm" className="mt-3" onClick={onRetry} icon={<RefreshCw />}>Try again</Button>}
      </div>
    </div>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-xl border border-dashed border-line p-8 text-center text-sm text-muted">{children}</div>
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

export function PageHeader({ title, intro, eyebrow, actions }: { title: string; intro?: ReactNode; eyebrow?: string; actions?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-col gap-4 sm:mb-8 md:flex-row md:items-end md:justify-between">
      <div>
        {eyebrow && <p className="mb-2 text-xs font-medium tracking-wide text-subtle uppercase">{eyebrow}</p>}
        <h1 className="text-fade text-3xl leading-tight font-medium tracking-[-0.04em] sm:text-5xl">{title}</h1>
        {intro && <div className="mt-1.5 max-w-2xl text-[15px] leading-relaxed text-muted">{intro}</div>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  )
}

export function Card({ title, subtitle, children, className = '', style, actions, padded = true }: {
  title?: ReactNode; subtitle?: ReactNode; children: ReactNode; className?: string; style?: CSSProperties; actions?: ReactNode; padded?: boolean
}) {
  return (
    <section style={style}
      className={`rounded-xl border border-line bg-surface/80 ${padded ? 'p-5 sm:p-6' : ''} ${className}`}>
      {(title || actions) && (
        <div className="flex items-start justify-between gap-4">
          <div>
            {title && <h2 className="text-[15px] font-semibold">{title}</h2>}
            {subtitle && <p className="mt-0.5 text-[13px] text-subtle">{subtitle}</p>}
          </div>
          {actions}
        </div>
      )}
      <div className={title || actions ? 'mt-5' : ''}>{children}</div>
    </section>
  )
}

/** A labelled figure for headline numbers. */
export function Stat({ label, value, hint, icon }: { label: string; value: ReactNode; hint?: ReactNode; icon?: ReactNode }) {
  return (
    <div>
      <dt className="flex items-center gap-1.5 text-[13px] text-subtle">
        {icon && <span className="text-muted [&>svg]:h-3.5 [&>svg]:w-3.5" aria-hidden>{icon}</span>}{label}
      </dt>
      <dd className="mt-1.5 font-display text-2xl font-semibold tabular-nums text-fg">{value}</dd>
      {hint && <dd className="mt-1 text-[13px] text-subtle">{hint}</dd>}
    </div>
  )
}

export function Button({ children, variant = 'primary', size = 'md', icon, className = '', ...rest }: {
  children: ReactNode; variant?: 'primary' | 'secondary' | 'ghost'; size?: 'sm' | 'md'; icon?: ReactNode
} & ButtonHTMLAttributes<HTMLButtonElement>) {
  const styles = {
    primary: 'bg-bright hover:brightness-90',
    secondary: 'border border-line bg-raised text-fg hover:border-line-strong hover:bg-[#202124]',
    ghost: 'text-muted hover:bg-raised hover:text-fg',
  }[variant]
  return (
    <button type="button" {...rest}
      className={`inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-colors disabled:opacity-50 ${size === 'sm' ? 'h-8 px-3 text-[13px]' : 'h-10 px-4 text-sm'} ${styles} ${className}`}>
      {icon && <span className="[&>svg]:h-4 [&>svg]:w-4" aria-hidden>{icon}</span>}
      {children}
    </button>
  )
}

/**
 * Segmented control: one option chosen from a few. Scrolls sideways on small
 * screens instead of wrapping.
 */
export function Pills<T extends string>({ options, value, onChange, label, render }: {
  options: readonly T[]; value: T; onChange: (v: T) => void; label: string; render?: (v: T) => ReactNode
}) {
  return (
    <div role="radiogroup" aria-label={label}
      className="no-scrollbar inline-flex max-w-full gap-0.5 overflow-x-auto rounded-xl border border-line bg-surface p-1">
      {options.map((o) => {
        const active = o === value
        return (
          <button key={o} type="button" role="radio" aria-checked={active} onClick={() => onChange(o)}
            className={`h-9 shrink-0 rounded-lg px-3.5 text-[13px] font-medium whitespace-nowrap transition-colors ${active
              ? 'bg-bright'
              : 'text-muted hover:text-fg'}`}>
            {render ? render(o) : o}
          </button>
        )
      })}
    </div>
  )
}

/**
 * Searchable dropdown (combobox): type to filter, arrow keys to move, Enter to
 * choose, Escape to close.
 */
export function SearchSelect({ value, options, onChange, label, render = (o) => o, otherNames, disabled, placeholder = 'Search…' }: {
  value: string; options: string[]; onChange: (v: string) => void; label: string
  /** Further words that find an option, such as a city's older names. Define it outside the component. */
  otherNames?: (o: string) => string[]
  render?: (o: string) => string; disabled?: boolean; placeholder?: string
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const root = useRef<HTMLDivElement>(null)
  const listId = useId()
  const filtered = useMemo(
    () => {
      const q = query.trim().toLowerCase()
      return options.filter((o) => [render(o), ...(otherNames?.(o) ?? [])].some((name) => name.toLowerCase().includes(q)))
    },
    [options, query, render, otherNames])

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])

  const choose = (o: string) => { onChange(o); setOpen(false); setQuery('') }
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => Math.min(i + 1, filtered.length - 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)) }
    else if (e.key === 'Enter' && filtered[active]) { e.preventDefault(); choose(filtered[active]) }
    else if (e.key === 'Escape') setOpen(false)
  }

  return (
    <div ref={root} className="relative w-full sm:w-64">
      <button type="button" disabled={disabled} aria-haspopup="listbox" aria-expanded={open} aria-label={`${label}: ${render(value)}`}
        onClick={() => { setOpen(!open); setActive(Math.max(0, options.indexOf(value))) }}
        className="flex h-10 w-full items-center justify-between gap-2 rounded-lg border border-line bg-raised px-3 text-sm font-medium text-fg transition-colors hover:border-line-strong disabled:opacity-50">
        <span className="truncate">{render(value)}</span>
        <ChevronDown className={`h-4 w-4 text-subtle transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />
      </button>
      {open && (
        <div className="animate-fade-up absolute z-40 mt-1.5 w-full overflow-hidden rounded-lg border border-line-strong bg-[#111113] shadow-[0_20px_40px_-12px_rgb(0_0_0/.7)]">
          <div className="flex items-center gap-2 border-b border-line px-3">
            <Search className="h-4 w-4 text-subtle" aria-hidden />
            <input autoFocus type="text" value={query} placeholder={placeholder} aria-label={`Search ${label.toLowerCase()}`}
              aria-controls={listId} onKeyDown={onKey} onChange={(e) => { setQuery(e.target.value); setActive(0) }}
              className="!h-10 w-full !border-0 !bg-transparent !px-0 !ring-0" />
          </div>
          <ul id={listId} role="listbox" aria-label={label} className="max-h-72 overflow-y-auto p-1">
            {filtered.length === 0 && <li className="px-3 py-2 text-sm text-subtle">No matches</li>}
            {filtered.map((o, i) => (
              <li key={o} role="option" aria-selected={o === value} onMouseEnter={() => setActive(i)} onClick={() => choose(o)}
                className={`flex cursor-pointer items-center justify-between rounded-md px-3 py-2 text-sm ${i === active ? 'bg-raised text-fg' : 'text-muted'}`}>
                {render(o)}
                {o === value && <Check className="h-4 w-4 text-fg" aria-hidden />}
              </li>
            ))}
          </ul>
        </div>
      )}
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
    <div role="status" className="flex items-center justify-center gap-2 border-b border-line bg-raised px-4 py-2 text-[13px] text-fg">
      <span className="h-3 w-3 animate-spin rounded-full border-2 border-line-strong border-t-white" aria-hidden />
      Waking up the server. It sleeps when idle, so this can take up to a minute.
    </div>
  )
}
