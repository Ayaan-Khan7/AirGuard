import { CATEGORIES, categoryOf } from '../lib/aqi'

/**
 * A three-quarter AQI dial: six CPCB-coloured bands (0-500), the current band
 * lit and the rest dimmed, a marker at the value, and the number in the middle.
 */
export function Gauge({ aqi, size = 240, caption = 'AQI' }: { aqi: number | null; size?: number; caption?: string }) {
  const r = 80
  const cx = 100
  const cy = 100
  const sweep = 270                     // degrees covered by the dial
  const start = 135                     // starts bottom-left, ends bottom-right
  const angle = (v: number) => ((start + (Math.min(Math.max(v, 0), 500) / 500) * sweep) * Math.PI) / 180
  const point = (v: number) => [cx + r * Math.cos(angle(v)), cy + r * Math.sin(angle(v))]
  const arc = (from: number, to: number) => {
    const [x1, y1] = point(from)
    const [x2, y2] = point(to)
    const large = ((to - from) / 500) * sweep > 180 ? 1 : 0
    return `M ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2}`
  }
  const cat = aqi != null ? categoryOf(aqi) : undefined
  const [mx, my] = aqi != null ? point(aqi) : [0, 0]
  return (
    <svg viewBox="0 0 200 186" width={size} height={(size * 186) / 200} role="img" className="max-w-full"
      aria-label={aqi != null ? `AQI ${aqi}, ${cat?.name}` : 'No AQI'}>
      {/* Track */}
      <path d={arc(0, 500)} stroke="#16213a" strokeWidth={12} fill="none" strokeLinecap="round" />
      {CATEGORIES.map((c, i) => (
        <path key={c.name} d={arc(i === 0 ? 0 : c.min - 0.5, c.max - 1.5)} stroke={c.bg} strokeWidth={12} fill="none"
          opacity={!cat ? 0.5 : cat.name === c.name ? 1 : 0.22} />
      ))}
      {aqi != null && <circle cx={mx} cy={my} r={8} fill="#070c17" stroke="#e8eef7" strokeWidth={3} />}
      <text x={cx} y={cy + 8} textAnchor="middle" fill="#e8eef7" fontSize="46" fontWeight="600"
        style={{ fontFamily: 'var(--font-display)', fontVariantNumeric: 'tabular-nums', letterSpacing: '-0.02em' }}>
        {aqi ?? '–'}
      </text>
      <text x={cx} y={cy + 30} textAnchor="middle" fill="#66758f" fontSize="11" fontWeight="500" letterSpacing="0.12em">{caption}</text>
    </svg>
  )
}
