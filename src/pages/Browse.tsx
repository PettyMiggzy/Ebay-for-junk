import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { CATEGORIES, METROS, TIERS, metroById } from '../lib/data'
import { currentPrice, isEarly, useApp } from '../lib/store'
import { money } from '../lib/util'
import { ListingCard, Stripe } from '../components/ui'
import Icon from '../components/Icon'
import { useSeo } from '../lib/seo'

export default function Browse() {
  const { state, profile, now, distance, maxRadius, setMetro, setRadius } = useApp()
  const [cat, setCat] = useState('All')
  const [sort, setSort] = useState('ending')
  const [q, setQ] = useState('')
  useSeo('Browse junk removal jobs', 'Browse open junk removal and cleanup jobs near you and bid.', { noindex: true })
  const radius = Math.min(profile!.radius, maxRadius)

  const inRange = useMemo(
    () => state.listings.filter((l) => l.status === 'open' && l.endsAt > now && distance(l) <= radius),
    [state.listings, now, distance, radius],
  )
  const list = useMemo(() => {
    let r = inRange.filter((l) => (cat === 'All' || (cat === 'Commercial' ? !!l.commercial : l.category === cat)) && (!q || (l.title + l.desc + l.category).toLowerCase().includes(q.toLowerCase())))
    const by: Record<string, (a: typeof r[0], b: typeof r[0]) => number> = {
      ending: (a, b) => a.endsAt - b.endsAt,
      low: (a, b) => currentPrice(a) - currentPrice(b),
      new: (a, b) => b.createdAt - a.createdAt,
      near: (a, b) => distance(a) - distance(b),
    }
    r = [...r].sort(by[sort])
    return r
  }, [inRange, cat, q, sort, distance])

  const publicJobs = inRange.filter((l) => !isEarly(l, now))
  const total = publicJobs.reduce((s, l) => s + currentPrice(l), 0)
  const metro = metroById(profile!.metroId)
  const radii = [10, 25, 50, 100, 150].filter((r) => r <= 150)

  return (
    <div>
      <h1 className="sr-only">Open junk removal jobs near {metroById(profile!.metroId).city}</h1>
      <section className="hero-stat">
        <div className="dim stencil xs">NEAR {metro.city.toUpperCase()}, {metro.region}</div>
        <div className="huge">{publicJobs.length} <span className="stencil">jobs open</span> · {money(total)} <span className="stencil">up for grabs</span></div>
        {profile!.tier === 'free' && profile!.role === 'hauler' && (
          <Link to="/pricing" className="btn lg">Start hauling · $9.99/mo</Link>
        )}
      </section>
      <Stripe />
      <div className="filters">
        <label className="fl">Location
          <select value={profile!.metroId} onChange={(e) => setMetro(e.target.value)}>
            <optgroup label="United States">{METROS.filter((m) => m.country === 'US').map((m) => <option key={m.id} value={m.id}>{m.city}, {m.region}</option>)}</optgroup>
            <optgroup label="Canada">{METROS.filter((m) => m.country === 'CA').map((m) => <option key={m.id} value={m.id}>{m.city}, {m.region}</option>)}</optgroup>
          </select>
        </label>
        <label className="fl">Radius
          <select value={radius} onChange={(e) => setRadius(Number(e.target.value))}>
            {radii.map((r) => <option key={r} value={r} disabled={r > maxRadius}>{r} mi{r > maxRadius ? ' (upgrade)' : ''}</option>)}
          </select>
        </label>
        <label className="fl">Sort
          <select value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="ending">Ending soon</option><option value="low">Lowest bid</option><option value="new">Newest</option><option value="near">Nearest</option>
          </select>
        </label>
        <label className="fl grow">Search
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="couch, fridge, garage…" />
        </label>
      </div>
      <div className="chips" role="tablist" aria-label="Categories">
        {['All', 'Commercial', ...CATEGORIES.filter((c) => c !== 'Commercial cleanout')].map((c) => <button key={c} role="tab" aria-selected={cat === c} className={`chip ${cat === c ? 'on' : ''}`} onClick={() => setCat(c)}>{c}</button>)}
      </div>
      {profile!.role === 'hauler' && profile!.tier !== 'free' && maxRadius === TIERS[profile!.tier].radius && profile!.tier === 'hauler' && (
        <p className="dim sm"><Icon n="bolt" s={14} /> Hauler range is {TIERS.hauler.radius} mi. <Link to="/pricing">Pro reaches {TIERS.pro.radius} mi and sees jobs 15 minutes early.</Link></p>
      )}
      {list.length === 0 ? (
        <div className="empty card"><h3 className="stencil">No jobs match</h3><p className="dim">Try a bigger radius, another category, or a different city.</p></div>
      ) : (
        <div className="grid">{list.map((l) => <ListingCard key={l.id} l={l} />)}</div>
      )}
    </div>
  )
}
