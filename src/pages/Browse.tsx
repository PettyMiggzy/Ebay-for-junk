import { useEffect, useMemo, useRef, useState } from 'react'
import { IS_NATIVE_APP } from '../lib/launch'
import { REMOTE } from '../lib/api'
import CityPicker from '../components/CityPicker'
import { Link } from 'react-router-dom'
import {ANYWHERE, CATEGORIES, metroById } from '../lib/data'
import { currentPrice, isEarly, useApp } from '../lib/store'
import { money } from '../lib/util'
import { CompactCard, LaunchNote, ListingCard, ListingRow } from '../components/ui'
import Icon from '../components/Icon'
import { useSeo } from '../lib/seo'

const TILES: { cat: string; label: string; photo: string }[] = [
  { cat: 'Furniture', label: 'Furniture', photo: 'couch-curb' },
  { cat: 'Appliances', label: 'Appliances', photo: 'appliances' },
  { cat: 'Mattress', label: 'Mattresses', photo: 'mattress-pile' },
  { cat: 'Yard waste', label: 'Yard waste', photo: 'yard-debris' },
  { cat: 'Construction', label: 'Construction', photo: 'construction-debris' },
  { cat: 'Garage cleanout', label: 'Cleanouts', photo: 'garage-boxes' },
  { cat: 'Commercial', label: 'Commercial', photo: 'shed-cleanout' },
  { cat: 'All', label: 'See all', photo: 'fridge-broken' },
]
const PAGE = 12

export default function Browse() {
  const { state, profile, now, distance, inReach, maxRadius, setMetro, setRadius, saveSearch, removeSearch, toggleSearchAlerts, markVisit } = useApp()
  useSeo('Browse junk removal jobs', 'Browse open junk removal and cleanup jobs near you and bid.', { noindex: true })
  const p = profile!
  const radius = Math.min(p.radius, maxRadius)
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('All')
  const [sort, setSort] = useState('ending')
  const [view, setView] = useState<'list' | 'grid'>(() => {
    try {
      return localStorage.getItem('jj_view') === 'grid' ? 'grid' : 'list'
    } catch {
      return 'list'
    }
  })
  const [panel, setPanel] = useState(false)
  const [watchOnly, setWatchOnly] = useState(false)
  const [newOnly, setNewOnly] = useState(false)
  const [shown, setShown] = useState(PAGE)

  // "new since your last visit": remember the previous visit time, then stamp this one
  const prevVisit = useRef(p.lastVisit)
  // the action functions are re-created every second (the clock), so keep the latest one in a ref and run this once
  const visit = useRef(markVisit)
  visit.current = markVisit
  useEffect(() => {
    const t = setTimeout(() => visit.current(), 6000)
    return () => {
      clearTimeout(t)
      visit.current()
    }
  }, [])
  useEffect(() => {
    setShown(PAGE)
  }, [q, cat, sort, watchOnly, newOnly, radius, p.metroId])

  const open = useMemo(
    () => state.listings.filter((l) => l.status === 'open' && l.endsAt > now && inReach(l)),
    [state.listings, now, inReach],
  )
  const fresh = open.filter((l) => l.createdAt > prevVisit.current).length
  const byCat = (l: (typeof open)[0]) => cat === 'All' || (cat === 'Commercial' ? !!l.commercial : l.category === cat)

  const list = useMemo(() => {
    const term = q.trim().toLowerCase()
    const r = open.filter((l) => byCat(l) && (!term || (l.title + ' ' + l.desc + ' ' + l.category + ' ' + l.city).toLowerCase().includes(term)) && (!watchOnly || p.watching.includes(l.id)) && (!newOnly || l.createdAt > prevVisit.current))
    const by: Record<string, (a: (typeof r)[0], b: (typeof r)[0]) => number> = {
      ending: (a, b) => a.endsAt - b.endsAt,
      new: (a, b) => b.createdAt - a.createdAt,
      low: (a, b) => currentPrice(a) - currentPrice(b),
      near: (a, b) => distance(a) - distance(b),
    }
    return [...r].sort(by[sort])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, q, cat, sort, watchOnly, newOnly, p.watching, distance])

  const browsing = !q && cat === 'All' && !watchOnly && !newOnly
  const publicOpen = open.filter((l) => !isEarly(l, now))
  const justPosted = [...open].sort((a, b) => b.createdAt - a.createdAt).slice(0, 8)
  const endingSoon = [...open].filter((l) => !isEarly(l, now)).sort((a, b) => a.endsAt - b.endsAt).slice(0, 8)
  const metro = metroById(p.metroId)
  const total = publicOpen.reduce((s, l) => s + currentPrice(l), 0)
  const filtersOn = cat !== 'All' || watchOnly || newOnly || !!q
  // a brand-new area has nothing to list: say so plainly and point at the next step, instead of a wall of zeros
  const quiet = browsing && open.length === 0

  const search = () => {
    const parts = [q.trim(), cat !== 'All' ? cat : '', `${metro.city} ${radius}mi`].filter(Boolean)
    saveSearch({ label: parts.join(' · '), q: q.trim(), cat, metroId: p.metroId, radius })
  }
  const apply = (s: (typeof p.searches)[0]) => {
    setQ(s.q); setCat(s.cat); if (!REMOTE || p.guest) setMetro(s.metroId); setRadius(Math.min(s.radius, maxRadius)); setWatchOnly(false); setNewOnly(false)
  }
  const setViewMode = (v: 'list' | 'grid') => {
    setView(v)
    try {
      localStorage.setItem('jj_view', v)
    } catch {
      /* ignore */
    }
  }

  return (
    <div className="browse">
      <h1 className="sr-only">Open junk removal jobs near {metro.city}</h1>
      <form className="sbar" role="search" onSubmit={(e) => e.preventDefault()}>
        <Icon n="search" s={18} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search couches, fridges, cleanouts…" aria-label="Search jobs" />
        {q && <button type="button" className="icon-btn" onClick={() => setQ('')} aria-label="Clear search"><Icon n="x" s={14} /></button>}
        <button type="button" className={`icon-btn ${panel ? 'on' : ''}`} onClick={() => setPanel((v) => !v)} aria-expanded={panel} aria-label="Location and radius"><Icon n="filter" s={18} /></button>
      </form>

      {panel && (
        <div className="fpanel card">
          {REMOTE && !p.guest
            ? <div className="fl dim sm">Showing jobs near your home city, {metro.city}, {metro.region}. <Link to="/account">Change it in Account</Link> (once every 30 days).</div>
            : <CityPicker className="fl" value={p.metroId} onChange={setMetro} label="Location" />}
          <label className="fl">Radius
            <select value={radius} onChange={(e) => setRadius(Number(e.target.value))}>
              {[10, 25, 50, 100, 150, ANYWHERE].map((r) => <option key={r} value={r} disabled={r > maxRadius}>{r === ANYWHERE ? 'Any distance' : `${r} mi`}{r > maxRadius ? ' (Crew)' : ''}</option>)}
            </select>
          </label>
        </div>
      )}

      {p.role === 'hauler' && <LaunchNote />}
      <div className="chips" role="tablist" aria-label="Quick filters">
        {fresh > 0 && <button className={`chip new ${newOnly ? 'on' : ''}`} onClick={() => { setNewOnly((v) => !v); setSort('new') }}>{fresh} new since your last visit</button>}
        <button className={`chip ${watchOnly ? 'on' : ''}`} onClick={() => setWatchOnly((v) => !v)}><Icon n="heart" s={13} /> Watching ({p.watching.length})</button>
        {['All', 'Commercial', ...CATEGORIES.filter((c) => c !== 'Commercial cleanout')].map((c) => <button key={c} role="tab" aria-selected={cat === c} className={`chip ${cat === c ? 'on' : ''}`} onClick={() => setCat(c)}>{c}</button>)}
      </div>

      {p.searches.length > 0 && (
        <div className="chips saved" aria-label="Saved searches">
          <span className="dim xs stencil">SAVED</span>
          {p.searches.map((s) => (
            <span key={s.id} className="chip good sm"><button className="plain" onClick={() => apply(s)}>{s.label}</button>{p.role === 'hauler' && <button className={`plain ${s.alerts ? 'on' : ''}`} aria-pressed={!!s.alerts} onClick={() => toggleSearchAlerts(s.id, !s.alerts)} title="Email me new matches">{s.alerts ? 'Alerts on' : 'Alert me'}</button>}<button className="plain x" onClick={() => removeSearch(s.id)} aria-label={`Remove saved search ${s.label}`}><Icon n="x" s={12} /></button></span>
          ))}
        </div>
      )}

      {quiet && (
        <section className="card empty quiet">
          <h2 className="stencil">No open jobs near {metro.city} yet</h2>
          <p className="dim">Junk Junkies is new in this area. Post the first job and local haulers can start bidding, or look further out.</p>
          <div className="row gap wrap center-row">
            <Link className="btn lg" to="/post">Post your junk · free</Link>
            {radius < maxRadius && <button className="btn ghost lg" onClick={() => setRadius(maxRadius)}>Search {maxRadius === ANYWHERE ? 'any distance' : `${maxRadius} miles out`}</button>}
          </div>
          {(!REMOTE || p.guest) && <CityPicker className="fl" value={p.metroId} onChange={setMetro} label="Somewhere else" />}
          {p.role === 'hauler' && <p className="dim sm">Hauling in this area? <button className="link" onClick={search}><Icon n="bell" s={14} /> Save this search</button> and it is one tap to check back.</p>}
        </section>
      )}

      {browsing && !quiet && (
        <>
          {publicOpen.length > 0 && <section className="hero-stat tight">
            <div className="dim stencil xs"><span className="live" /> LIVE · NEAR {metro.city.toUpperCase()}, {metro.region}</div>
            <div className="huge">{publicOpen.length} <span className="stencil">{publicOpen.length === 1 ? 'job open' : 'jobs open'}</span> · {money(total)} <span className="stencil">up for grabs</span></div>
          </section>}
          <section aria-label="Shop by category">
            <div className="tiles">{TILES.map((t) => (
              <button key={t.cat} className="tile" onClick={() => setCat(t.cat)}>
                <img src={`/photos/t/${t.photo}.jpg`} alt="" loading="lazy" width="80" height="80" /><span>{t.label}</span>
              </button>
            ))}</div>
          </section>
          <section>
            <div className="rail-h"><h2 className="stencil">Just posted</h2><button className="link" onClick={() => { setSort('new'); window.scrollTo({ top: 520, behavior: 'smooth' }) }}>See all new</button></div>
            <div className="rail">{justPosted.map((l) => <CompactCard key={l.id} l={l} />)}</div>
          </section>
          {endingSoon.length > 0 && <section>
            <div className="rail-h"><h2 className="stencil">Ending soon</h2><button className="link" onClick={() => { setSort('ending'); window.scrollTo({ top: 520, behavior: 'smooth' }) }}>See all</button></div>
            <div className="rail">{endingSoon.map((l) => <CompactCard key={l.id} l={l} />)}</div>
          </section>}
        </>
      )}

      {!quiet && <><div className="results-h">
        <div><b className="num big2">{list.length}</b> <span className="dim">result{list.length === 1 ? '' : 's'}{filtersOn ? ' for your filters' : ` near ${metro.city}`}</span></div>
        <div className="row gap">
          <label className="sortl"><span className="sr-only">Sort</span>
            <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort results">
              <option value="ending">Ending soonest</option><option value="new">Newly listed</option><option value="low">Lowest price</option><option value="near">Nearest first</option>
            </select>
          </label>
          <div className="seg2" role="group" aria-label="View">
            <button className={view === 'list' ? 'on' : ''} onClick={() => setViewMode('list')} aria-label="List view" aria-pressed={view === 'list'}><Icon n="list" s={18} /></button>
            <button className={view === 'grid' ? 'on' : ''} onClick={() => setViewMode('grid')} aria-label="Grid view" aria-pressed={view === 'grid'}><Icon n="grid" s={18} /></button>
          </div>
        </div>
      </div>
      <div className="row between wrap save-row">
        <button className="link" onClick={search}><Icon n="bell" s={14} /> Save this search</button>
        {filtersOn && <button className="link" onClick={() => { setQ(''); setCat('All'); setWatchOnly(false); setNewOnly(false) }}>Clear filters</button>}
      </div>

      {list.length === 0 ? (
        <div className="empty card"><h3 className="stencil">No jobs match</h3><p className="dim">Try a bigger radius, another category, or a different city.</p><button className="btn" onClick={() => { setQ(''); setCat('All'); setWatchOnly(false); setNewOnly(false) }}>Clear filters</button></div>
      ) : view === 'list' ? (
        <div className="rows">{list.slice(0, shown).map((l) => <ListingRow key={l.id} l={l} />)}</div>
      ) : (
        <div className="grid">{list.slice(0, shown).map((l) => <ListingCard key={l.id} l={l} />)}</div>
      )}
      {list.length > shown && <button className="btn ghost lg more" onClick={() => setShown((n) => n + PAGE)}>Show {Math.min(PAGE, list.length - shown)} more ({list.length - shown} left)</button>}
      </>}
      {p.tier !== 'crew' && <p className="dim sm"><Icon n="pin" s={14} /> Showing jobs in {metro.region}.{!IS_NATIVE_APP && <> <Link to="/pricing">Crew</Link> works every state and province.</>}</p>}
      {p.tier === 'hauler' && !IS_NATIVE_APP && <p className="dim sm"><Icon n="bolt" s={14} /> Pro sees every new job 15 minutes early and reaches 100 miles. {!IS_NATIVE_APP && <Link to="/pricing">See Pro</Link>}</p>}
    </div>
  )
}
