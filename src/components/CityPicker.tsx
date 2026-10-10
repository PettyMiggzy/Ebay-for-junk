import { useMemo } from 'react'
import { PLACES, REGIONS, metroById } from '../lib/data'

/** Pick any US state or Canadian province, then a city in it. Used wherever a person chooses where they are. */
export default function CityPicker({ value, onChange, label = 'Your city', className }: { value: string; onChange: (id: string) => void; label?: string; className?: string }) {
  const current = metroById(value)
  const regions = useMemo(() => {
    const seen = new Map<string, 'US' | 'CA'>()
    for (const p of PLACES) if (!seen.has(p.region)) seen.set(p.region, p.country)
    const list = [...seen].map(([code, country]) => ({ code, country, name: REGIONS[code] ?? code }))
    list.sort((a, b) => a.name.localeCompare(b.name))
    return { us: list.filter((r) => r.country === 'US'), ca: list.filter((r) => r.country === 'CA') }
  }, [])
  const cities = useMemo(() => PLACES.filter((p) => p.region === current.region && p.country === current.country).sort((a, b) => a.city.localeCompare(b.city)), [current.region, current.country])
  const pickRegion = (code: string) => {
    const first = PLACES.filter((p) => p.region === code).sort((a, b) => a.city.localeCompare(b.city))[0]
    if (first) onChange(first.id)
  }
  return (
    <div className={className ?? 'stack'}>
      <label>{label}: state or province
        <select value={current.region} onChange={(e) => pickRegion(e.target.value)} aria-label={`${label}: state or province`}>
          <optgroup label="United States">{regions.us.map((r) => <option key={r.code} value={r.code}>{r.name}</option>)}</optgroup>
          <optgroup label="Canada">{regions.ca.map((r) => <option key={r.code} value={r.code}>{r.name}</option>)}</optgroup>
        </select>
      </label>
      <label>{label}: city
        <select value={current.id} onChange={(e) => onChange(e.target.value)} aria-label={`${label}: city`}>
          {cities.map((c) => <option key={c.id} value={c.id}>{c.city}</option>)}
        </select>
      </label>
    </div>
  )
}
