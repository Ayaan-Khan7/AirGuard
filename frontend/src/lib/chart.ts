/** One look for every Recharts chart on the dark theme. */
export const CHART = {
  accent: '#34d399',
  accent2: '#2dd4bf',
  grid: '#1a2439',
  axis: { fontSize: 11, fill: '#66758f' },
  tooltip: {
    contentStyle: {
      background: '#0f182b', border: '1px solid #2a3754', borderRadius: 8,
      boxShadow: '0 16px 32px -12px rgb(0 0 0 / .7)', fontSize: 12, padding: '8px 10px',
    },
    labelStyle: { color: '#9aa8bf', marginBottom: 4 },
    itemStyle: { color: '#e8eef7', padding: 0 },
    cursor: { stroke: '#2a3754', strokeWidth: 1 },
  },
} as const
