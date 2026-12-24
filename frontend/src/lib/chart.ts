/** One look for every Recharts chart on the dark theme. */
export const CHART = {
  accent: '#34d399',
  accent2: '#2dd4bf',
  grid: '#1f2023',
  axis: { fontSize: 11, fill: '#7f858f' },
  tooltip: {
    contentStyle: {
      background: '#111113', border: '1px solid #3a3c41', borderRadius: 8,
      boxShadow: '0 16px 32px -12px rgb(0 0 0 / .7)', fontSize: 12, padding: '8px 10px',
    },
    labelStyle: { color: '#a3a8b1', marginBottom: 4 },
    itemStyle: { color: '#fafafa', padding: 0 },
    cursor: { stroke: '#3a3c41', strokeWidth: 1 },
  },
} as const
