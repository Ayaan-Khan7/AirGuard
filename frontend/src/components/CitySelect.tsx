import { useCities } from '../api/hooks'
import { cityLabel } from '../lib/aqi'

export function CitySelect({ value, onChange, id = 'city' }: { value: string; onChange: (city: string) => void; id?: string }) {
  const cities = useCities()
  return (
    <label htmlFor={id} className="flex flex-col gap-1 text-sm font-medium text-slate-700">
      City
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={cities.isPending || Boolean(cities.error)}
        className="rounded-md border border-slate-300 bg-white px-3 py-2 text-base text-slate-900"
      >
        {cities.isPending && <option>Loading cities…</option>}
        {cities.error && <option>Could not load cities</option>}
        {cities.data?.cities.map((c) => (
          <option key={c.name} value={c.name}>{cityLabel(c.name)}</option>
        ))}
      </select>
    </label>
  )
}
