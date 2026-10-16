import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { effectiveTier, ANYWHERE, DUMPSTER_YARDS, METROS, REGIONS, TIERS, metroById, tierRank } from '../lib/data'
import type { Listing } from '../lib/types'
import { buildDirectory } from '../lib/directory'
import { HaulerCard } from './Haulers'
import { isEarly, lowBid, earlyLeft, useApp } from '../lib/store'
import { dayOf, hauleStats, leaderboard, scheduledFor } from '../lib/stats'
import { ago, dur, money } from '../lib/util'
import { Countdown, LaunchNote, Locked, Ring, Stripe, TierBadge } from '../components/ui'
import { lazy, Suspense } from 'react'
const MapView = lazy(() => import('../components/MapView'))
import Icon from '../components/Icon'
import { market, REMOTE, uploadPhoto } from '../lib/api'
import { dumpFromServer, dumpToServer, leadFromServer } from '../lib/dumpMap'
import { shrink } from '../lib/image'
import type { DumpsterPage, Lead } from '../lib/types'
import { BILLING_OPEN, BILLING_PROVIDER, IS_NATIVE_APP, LAUNCH_FREE } from '../lib/launch'
import SquareCard from '../components/SquareCard'
import { Modal } from '../components/ui'
import { CustomerDashboard, NewNearYou, PickupSchedule } from './dashParts'
import { Stars } from '../components/ui'
import FuelCard from '../components/FuelCard'

function DumpsterDash() {
  const { state, profile, now, saveDumpster, toast, refresh } = useApp()
  const blank: DumpsterPage = { id: 'me', company: profile!.company || profile!.name, tagline: '', about: '', phone: profile!.phone || '', website: '', metros: [profile!.metroId], sizes: [], delivery: 0, extraDay: 0, published: false, discountPct: 0 }
  const [d, setD] = useState(profile!.dumpster ?? blank)
  const [serverLeads, setServerLeads] = useState<Lead[]>([])
  const [ready, setReady] = useState(!REMOTE)
  const [payOpen, setPayOpen] = useState(false)
  // connected mode: the page and its quote requests live on the server
  useEffect(() => {
    if (!REMOTE) return
    let live = true
    market.myDumpster().then((r) => {
      if (!live) return
      if (r.company) setD(dumpFromServer(r.company))
      setServerLeads(r.leads.map((l) => leadFromServer(l, r.company?.id ?? 'me')))
      setReady(true)
    }).catch(() => { if (live) setReady(true) })
    return () => { live = false }
  }, [])
  const save = () => {
    if (!REMOTE) return saveDumpster(d)
    market.saveMyDumpster(dumpToServer(d)).then((r) => { if (r.company) setD(dumpFromServer(r.company)); toast(d.published ? 'Saved. Your page is live.' : 'Saved as a draft', 'ok') }).catch((ex) => toast((ex as Error).message, 'warn'))
  }
  const pickPhoto = async (file: File | undefined) => {
    if (!file) return
    try {
      const data = await shrink(file)
      setD((x) => ({ ...x, photo: data }))                       // show it at once
      if (REMOTE) { const url = await uploadPhoto(data); setD((x) => ({ ...x, photo: url })) }
    } catch (ex) { toast((ex as Error).message || 'That photo could not be used. Try another.', 'warn') }
  }
  const leads = REMOTE ? serverLeads : state.leads.filter((l) => l.dumpsterId === 'me')
  if (!ready) return <div className="card empty"><p className="dim">Loading…</p></div>
  const setSize = (yd: number, on: boolean, patch: Partial<{ price: number; days: number; tons: number }> = {}) =>
    setD((x) => ({ ...x, sizes: on ? (x.sizes.some((s) => s.yd === yd) ? x.sizes.map((s) => (s.yd === yd ? { ...s, ...patch } : s)) : [...x.sizes, { yd, price: 300 + yd * 8, days: 7, tons: 2, ...patch }].sort((a, b) => a.yd - b.yd)) : x.sizes.filter((s) => s.yd !== yd) }))
  const flip = (m: string) => setD((x) => ({ ...x, metros: x.metros.includes(m) ? x.metros.filter((y) => y !== m) : [...x.metros, m] }))
  return (
    <div className="dash">
      <div className="row between wrap"><div><h1 className="stencil title">{d.company}</h1><div className="dim">Dumpster partner page</div></div><Link className="btn ghost" to={REMOTE ? `/dumpsters/${profile!.id}` : '/dumpsters/me'}>Preview my page</Link></div>
      <div className="card"><b className="stencil">Partner listing{LAUNCH_FREE ? ' · free while we launch' : ''}</b><p className="dim sm">Your own page on Junk Junkies with your service areas, sizes, prices and quote requests. Give Junk Junkies customers 10% off and your phone number shows on your page. Without the discount your page shows no phone number, and {IS_NATIVE_APP ? 'a partner fee may apply later, with notice by email.' : 'once paid plans start (with notice, by email) the partner fee is $99.99/mo.'}</p></div>
      <section className="stats">
        <div className="card"><div className="dim xs stencil">STATUS</div><div className="huge num">{!d.published ? 'DRAFT' : REMOTE && !LAUNCH_FREE && !d.discountOk && !profile?.subscription ? 'NOT SHOWN' : 'LIVE'}</div>{d.published && REMOTE && !LAUNCH_FREE && !d.discountOk && !profile?.subscription && <div className="dim xs">Customers cannot see your page yet. Offer Junk Junkies customers 10% off to show it{BILLING_OPEN && !IS_NATIVE_APP ? ', or pay the partner fee' : ''}.</div>}</div>
        <div className="card"><div className="dim xs stencil">QUOTE REQUESTS</div><div className="huge num">{leads.length}</div></div>
        <div className="card"><div className="dim xs stencil">CITIES</div><div className="huge num">{d.metros.length}</div></div>
        <div className="card"><div className="dim xs stencil">SIZES</div><div className="huge num">{d.sizes.length}</div></div>
      </section>
      <section>
        <h3 className="stencil">Quote requests</h3>
        {leads.length === 0 ? <div className="card empty"><p className="dim">No requests yet. Publish your page and customers can contact you.</p></div> : (
          <div className="stack">{leads.map((l) => (
            <div key={l.id} className="card"><div className="row between wrap"><b>{l.name}</b><span className="dim sm">{ago(now - l.at)}</span></div>
              <div className="dim sm">{l.phone && <a href={`tel:${l.phone.replace(/[^\d+]/g, '')}`}>{l.phone}</a>}{l.email && <>{l.phone ? ' · ' : ''}<a href={`mailto:${l.email}`}>{l.email}</a></>} · {metroById(l.metroId).city} · {l.size} yard{l.start ? ` · needed by ${l.start}` : ''}</div>{l.message && <p>{l.message}</p>}</div>
          ))}</div>
        )}
      </section>
      <section className="card form">
        <h3 className="stencil">Edit your page</h3>
        <div className="stack">
          <div className="stencil xs">COMPANY PHOTO</div>
          {d.photo && <img className="dimg" src={d.photo} alt="Your company photo" />}
          <input type="file" accept="image/jpeg,image/png,image/webp" aria-label="Choose a company photo" onChange={(e) => { void pickPhoto(e.target.files?.[0]); e.target.value = '' }} />
          {REMOTE && (
            <div className="stack">
              <div className="stencil xs">MORE PHOTOS ({(d.gallery ?? []).length}/3)</div>
              <div className="wphotos">{(d.gallery ?? []).map((u) => <span key={u} className="wph"><img src={u} alt="Company photo" width="96" height="96" /><button type="button" className="icon-btn" aria-label="Remove photo" onClick={() => setD((x) => ({ ...x, gallery: (x.gallery ?? []).filter((y) => y !== u) }))}>×</button></span>)}</div>
              {(d.gallery ?? []).length < 3 && <label className="btn ghost">Add a photo<input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={async (e) => {
                const f = e.target.files?.[0]; e.target.value = ''
                if (!f) return
                try { const url = await uploadPhoto(await shrink(f)); setD((x) => ({ ...x, gallery: [...(x.gallery ?? []), url].slice(0, 3) })) } catch (ex) { toast((ex as Error).message || 'That photo could not be used. Try another.', 'warn') }
              }} /></label>}
              <p className="dim xs">Extra photos of your trucks and dumpsters. A paid partner plan perk{LAUNCH_FREE ? ' (free while we launch)' : ''}. Save your page to publish changes.</p>
            </div>
          )}
          <p className="dim xs">Shown on your card in the dumpster list and at the top of your page. A truck or dumpster photo works best. {d.photo && <button type="button" className="link" onClick={() => setD({ ...d, photo: undefined })}>Remove photo</button>}</p>
        </div>
        <label>Company name<input value={d.company} maxLength={60} onChange={(e) => setD({ ...d, company: e.target.value })} /></label>
        <label>One-line pitch<input value={d.tagline} maxLength={80} onChange={(e) => setD({ ...d, tagline: e.target.value })} placeholder="e.g. Same-day delivery across the metro" /></label>
        <label>About<textarea rows={4} maxLength={500} value={d.about} onChange={(e) => setD({ ...d, about: e.target.value })} /></label>
        <div className="two"><label>Phone<input inputMode="tel" value={d.phone} onChange={(e) => setD({ ...d, phone: e.target.value })} /></label><label>Website<input value={d.website} onChange={(e) => setD({ ...d, website: e.target.value })} /></label></div>
        <div><div className="stencil xs">CITIES YOU SERVE</div><div className="row wrap gap">{METROS.map((m) => <button type="button" key={m.id} className={`chip ${d.metros.includes(m.id) ? 'on' : ''}`} aria-pressed={d.metros.includes(m.id)} onClick={() => flip(m.id)}>{m.city}</button>)}</div></div>
        <div>
          <div className="stencil xs">SIZES AND PRICES</div>
          {DUMPSTER_YARDS.map((yd) => {
            const s = d.sizes.find((x) => x.yd === yd)
            return (
              <div key={yd} className="szrow">
                <label className="agree"><input type="checkbox" checked={!!s} onChange={(e) => setSize(yd, e.target.checked)} /> <b>{yd} yard</b></label>
                {s && <>
                  <label>Price $<input inputMode="numeric" value={s.price} onChange={(e) => setSize(yd, true, { price: Number(e.target.value.replace(/\D/g, '')) })} /></label>
                  <label>Days<input inputMode="numeric" value={s.days} onChange={(e) => setSize(yd, true, { days: Number(e.target.value.replace(/\D/g, '')) })} /></label>
                  <label>Tons<input inputMode="numeric" value={s.tons} onChange={(e) => setSize(yd, true, { tons: Number(e.target.value.replace(/\D/g, '')) })} /></label>
                </>}
              </div>
            )
          })}
        </div>
        <div className="two"><label>Delivery fee $ (0 = included)<input inputMode="numeric" value={d.delivery} onChange={(e) => setD({ ...d, delivery: Number(e.target.value.replace(/\D/g, '')) })} /></label><label>Extra day $<input inputMode="numeric" value={d.extraDay} onChange={(e) => setD({ ...d, extraDay: Number(e.target.value.replace(/\D/g, '')) })} /></label></div>
        <div className="card form">
          <b className="stencil">Junk Junkies customer discount</b>
          <p className="dim sm">Give Junk Junkies customers a discount and your phone number shows on your page, your page shows a green "% off" badge, and you are listed first. Customers are told to say they found you here and ask for it. The minimum is 10%. Without a discount your page shows no phone number, and {IS_NATIVE_APP ? 'a partner fee may apply later, announced with notice.' : 'once paid plans start (announced with notice) the partner fee is $99.99/mo.'}</p>
          <label>Discount for Junk Junkies customers<select value={d.discountPct ?? 0} onChange={(e) => setD({ ...d, discountPct: Number(e.target.value) })}>
            <option value={0}>No discount</option>
            {[10, 15, 20, 25, 30, 40, 50].map((n) => <option key={n} value={n}>{n}% off</option>)}
          </select></label>
          {REMOTE && profile!.subscription && !IS_NATIVE_APP && (BILLING_PROVIDER === 'stripe'
            ? <button type="button" className="btn ghost" onClick={() => market.portal().then((r) => { window.location.href = r.url }).catch((e) => toast((e as Error).message, 'warn'))}>Manage or cancel your partner subscription</button>
            : <button type="button" className="btn ghost" onClick={() => market.cancelPlan().then(() => toast('Cancelled. Your listing runs to the end of this month.', 'ok')).catch((e) => toast((e as Error).message, 'warn'))}>Cancel partner subscription</button>)}
          {REMOTE && !profile!.subscription && BILLING_OPEN && !LAUNCH_FREE && <button type="button" className="btn ghost" onClick={() => (BILLING_PROVIDER === 'stripe' ? market.checkout('partner').then((r) => { window.location.href = r.url }).catch((e) => toast((e as Error).message, 'warn')) : setPayOpen(true))}>Or pay the $99.99/mo partner fee</button>}
        </div>
        <label className="agree"><input type="checkbox" checked={d.published} onChange={(e) => setD({ ...d, published: e.target.checked })} /> <span>Publish my page so customers can find it</span></label>
        <button className="btn lg" onClick={save}>Save page</button>
      </section>
      <Modal open={payOpen} onClose={() => setPayOpen(false)} title="Partner listing">
        <p className="big num">$99.99<span className="dim sm">/mo</span></p>
        <p className="dim sm">Charged monthly. Cancel any time and the listing runs to the end of the month you paid for.</p>
        <SquareCard amount={99.99} name={profile!.name} email={profile!.email} label="Subscribe · $99.99/mo" onToken={async (token) => { await market.subscribe('partner', token); setPayOpen(false); toast('You are subscribed.', 'ok'); void refresh() }} />
      </Modal>
    </div>
  )
}

function BusinessDash() {
  const { state, profile, now } = useApp()
  const mine = state.listings.filter((l) => l.ownerId === profile!.id)
  const region = metroById(profile!.metroId).region
  const dir = buildDirectory(null, [], now)
  const rec = dir.filter((h) => h.tier === 'crew' && h.states.includes(region)).concat(dir.filter((h) => h.tier === 'crew' && !h.states.includes(region))).slice(0, 3)
  const saved = dir.filter((h) => profile!.saved.includes(h.id))
  const open = mine.filter((l) => l.status === 'open').length
  const awarded = mine.filter((l) => l.winner)
  const spend = awarded.reduce((s, l) => s + (l.winner?.amount ?? 0), 0)
  return (
    <div className="dash">
      <div className="row between wrap"><div><h1 className="stencil title">{profile!.company || (profile!.guest ? 'Your business' : profile!.name)}</h1><div className="dim">{profile!.industry || 'General contractor'}</div></div><Link className="btn" to="/post">Post a business job</Link></div>
      <section className="stats">
        <div className="card"><div className="dim xs stencil">OPEN JOBS</div><div className="huge num">{open}</div></div>
        <div className="card"><div className="dim xs stencil">AWARDED</div><div className="huge num">{awarded.length}</div></div>
        <div className="card"><div className="dim xs stencil">SPEND</div><div className="huge num">{money(spend)}</div></div>
        <div className="card"><div className="dim xs stencil">SAVED HAULERS</div><div className="huge num">{saved.length}</div></div>
      </section>
      <section>
        <div className="row between"><h3 className="stencil">Recommended in {REGIONS[region] ?? region}</h3><Link className="link" to="/haulers">Browse all</Link></div>
        <div className="grid">{rec.map((h) => <HaulerCard key={h.id} h={h} />)}</div>
      </section>
      {saved.length > 0 && <section><h3 className="stencil">Your saved haulers</h3><div className="grid">{saved.map((h) => <HaulerCard key={h.id} h={h} />)}</div></section>}
      <section>
        <h3 className="stencil">Your jobs</h3>
        {mine.length === 0 ? <div className="card empty"><p className="dim">No jobs posted yet. Post your first cleanup and haulers start bidding.</p><Link className="btn lg" to="/post">Post a business job</Link></div> : (
          <div className="stack">{mine.map((l) => (
            <Link key={l.id} to={`/my/${l.id}`} className="card bidcard">
              <img className="mini" src={l.photos[0]} alt="" />
              <div className="grow"><b>{l.title}</b><div className="dim sm">{l.commercial?.recurring} · {l.bids.length} bids{l.bids.length ? ` · low ${money(lowBid(l)!)}` : ''}</div></div>
              {l.status === 'open' ? <Countdown to={l.endsAt} /> : <span className="badge b-pro">{l.status.toUpperCase()}</span>}
              <Icon n="chevron" />
            </Link>
          ))}</div>
        )}
      </section>
    </div>
  )
}

function LookieLoo() {
  const { state, profile, now, inReach, maxRadius } = useApp()
  const radius = Math.min(profile!.radius, maxRadius)
  const open = state.listings.filter((l) => l.status === 'open' && !isEarly(l, now) && inReach(l))
  const week = open.length
  const total = open.reduce((s, l) => s + l.getItNow, 0)
  const won = state.listings.filter((l) => l.status !== 'open' && l.winner).sort((a, b) => (b.winner!.at - a.winner!.at)).slice(0, 5)
  return (
    <div>
      <section className="hero-stat"><div className="huge">{week} <span className="stencil">jobs near you</span> · {money(total)} <span className="stencil">up for grabs</span></div></section>
      <Stripe />
      <h3 className="stencil">Recently won</h3>
      <div className="ticker blur" aria-hidden="true">{(won.length ? won : []).map((l) => <span key={l.id} className="chip">{l.winner!.haulerName} grabbed {l.title} · {money(l.winner!.amount)}</span>)}{won.length === 0 && <span className="chip">Other haulers are grabbing jobs right now</span>}</div>
      <p className="dim">{IS_NATIVE_APP ? 'Other haulers are winning jobs right now.' : 'Haulers on paid plans are winning jobs while you watch. Subscribe to place bids.'}</p>
      <div className="stack">{open.slice(0, 3).map((l) => (
        <div key={l.id} className="card bidcard"><img className="mini" src={l.photos[0]} alt="" /><div className="grow"><b>{l.title}</b><div className="dim sm">{l.city}, {l.region}</div></div>{!IS_NATIVE_APP && <Link className="btn ghost" to="/pricing"><Icon n="lock" s={16} /> Subscribe to bid</Link>}</div>
      ))}</div>
      {!IS_NATIVE_APP && <Link className="btn lg sticky-cta" to="/pricing">Start hauling – $9.99/mo</Link>}
    </div>
  )
}

function ActiveBids() {
  const { state, profile, now } = useApp()
  const s = hauleStats(state.listings, profile!, now)
  return (
    <section>
      <h3 className="stencil">Active bids</h3>
      {s.active.length === 0 ? <div className="card empty"><p className="dim">No active bids. <Link to="/jobs">Find a job</Link></p></div> : (
        <div className="stack">{s.active.map((l) => {
          const mine = Math.min(...l.bids.filter((b) => b.haulerId === profile!.id).map((b) => b.amount))
          const lowest = mine === lowBid(l)
          return (
            <Link to={`/job/${l.id}`} key={l.id} className="card bidcard">
              <img className="mini" src={l.photos[0]} alt="" />
              <div className="grow"><b>{l.title}</b><div className="dim sm">{l.city}, {l.region} · {l.status === 'choosing' ? 'auction ended' : <Countdown to={l.endsAt} />}</div></div>
              <div className="num big">{money(mine)}</div>
              <span className={`chip ${l.status === 'choosing' ? '' : lowest ? 'good' : 'bad'}`}>{l.status === 'choosing' ? 'Customer choosing' : lowest ? "You're low" : 'Outbid'}</span>
            </Link>
          )
        })}</div>
      )}
    </section>
  )
}

function Stats() {
  const { state, profile, now } = useApp()
  const s = hauleStats(state.listings, profile!, now)
  const m = metroById(profile!.metroId)
  return (
    <section className="stats">
      <div className="card"><div className="dim xs stencil">WON</div><div className="huge num">{s.won}<span className="dim sm"> jobs</span></div><div className="dim">{money(s.earned)} earned</div></div>
      <div className="card center"><div className="dim xs stencil">WIN RATE</div><Ring pct={s.winRate} label="Win rate" /></div>
      <div className="card"><div className="dim xs stencil">RATING</div><div className="huge num">{s.rating}</div><Stars v={s.rating} n={s.reviews} /></div>
      <div className="card"><div className="dim xs stencil">SAVED SEARCH</div><Link to="/jobs" className="chip">{m.city} · {profile!.radius} mi</Link></div>
    </section>
  )
}

function ProBlock() {
  const { state, profile, now, setRadius, maxRadius, inReach } = useApp()
  const s = hauleStats(state.listings, profile!, now)
  const m = metroById(profile!.metroId)
  const radius = Math.min(profile!.radius, maxRadius)
  const near = state.listings.filter((l) => l.status === 'open' && inReach(l))
  const early = near.filter((l) => isEarly(l, now)).sort((a, b) => b.createdAt - a.createdAt)
  const feed = state.notices.slice(0, 5)
  return (
    <>
      <section>
        <h3 className="stencil">Live alerts</h3>
        {early.length === 0 && feed.length === 0 ? <p className="dim">Waiting for new jobs in your area…</p> : (
          <div className="stack">
            {early.slice(0, 4).map((l) => (
              <Link key={l.id} to={`/job/${l.id}`} className="card bidcard alert">
                <img className="mini" src={l.photos[0]} alt="" />
                <div className="grow"><b>{l.title}</b><div className="dim sm">{l.city}, {l.region}</div></div>
                <span className="chip good">Early Access · {dur(earlyLeft(l, now))} left</span>
              </Link>
            ))}
            {feed.map((n) => <Link key={n.id} to={`/job/${n.listingId}`} className="card alertline"><Icon n="bell" s={16} /> {n.text} <span className="dim sm">{ago(now - n.at)}</span></Link>)}
          </div>
        )}
      </section>
      <section>
        <h3 className="stencil">Coverage area</h3>
        <div className="card">
          <Suspense fallback={<div className="map" />}><MapView lat={m.lat} lng={m.lng} radiusMi={Math.min(radius, 400)} listings={near} /></Suspense>
          {maxRadius >= ANYWHERE ? (
            <p className="dim sm">Crew works <b>every state and province</b>, any distance.</p>
          ) : (
            <label className="fl">Radius: <b>{radius} mi</b> (max {maxRadius}, {m.region} only)
              <input type="range" min={10} max={maxRadius} step={5} value={radius} onChange={(e) => setRadius(Number(e.target.value))} />
            </label>
          )}
        </div>
      </section>
      <section>
        <h3 className="stencil">Weekly report card</h3>
        <div className="card report">
          <div><div className="huge num">{s.weekBids}</div><div className="dim xs stencil">BIDS</div></div>
          <div><div className="huge num">{s.weekWon}</div><div className="dim xs stencil">WON</div></div>
          <div><div className="huge num">{money(s.avg)}</div><div className="dim xs stencil">AVG JOB</div></div>
        </div>
      </section>
      <section>
        <h3 className="stencil">Your profile, as customers see it</h3>
        <div className="card row gap profile-prev"><img src="/img/logo-sm.png" alt="" className="avatar" /><div><b>{profile!.name}</b> <TierBadge tier={profile!.tier} /><div className="dim sm"><Stars v={s.rating} n={s.reviews} /> · {s.won} jobs</div></div></div>
      </section>
    </>
  )
}

function CrewBlock() {
  const { state, profile, now, addCrew, removeCrew, setNote } = useApp()
  const [n, setN] = useState('')
  const [r, setR] = useState('')
  const rows = leaderboard(state.listings, profile!, now)
  const me = rows.find((x) => x.id === profile!.id)!
  const wins = state.listings.filter((l) => l.winner?.haulerId === profile!.id)
  const today = dayOf(now)
  const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(today); d.setDate(d.getDate() + i); return d.getTime() })   // local midnights (a day can be 23 or 25 hours long)
  const sched = wins.map((l) => ({ l, d: scheduledFor(l) })).filter((x): x is { l: Listing; d: number } => x.d !== null)
  return (
    <>
      <section>
        <h3 className="stencil">Team roster ({profile!.crew.length}/5)</h3>
        <div className="crew">
          {profile!.crew.map((c) => (
            <div key={c.id} className="card center"><div className="avatar big-av">{c.name[0].toUpperCase()}</div><b>{c.name}</b><div className="dim sm">{c.role}</div><div className="row between"><span><b className="num">{c.bids}</b><span className="dim xs"> bids</span></span><span><b className="num">{c.won}</b><span className="dim xs"> won</span></span></div><button className="link" onClick={() => removeCrew(c.id)}>Remove</button></div>
          ))}
        </div>
        {profile!.crew.length < 5 && (
          <form className="row gap wrap" onSubmit={(e) => { e.preventDefault(); addCrew(n, r); setN(''); setR('') }}>
            <input value={n} onChange={(e) => setN(e.target.value)} placeholder="Crew member name" maxLength={30} />
            <input value={r} onChange={(e) => setR(e.target.value)} placeholder="Role (driver, loader…)" maxLength={20} />
            <button className="btn" type="submit">Add</button>
          </form>
        )}
      </section>
      <section>
        <h3 className="stencil">Dispatch calendar</h3>
        <div className="cal">
          {days.map((d) => {
            const jobs = sched.filter((x) => x.d === d)
            return <div key={d} className="card day"><div className="dim xs stencil">{new Date(d).toLocaleDateString(undefined, { weekday: 'short' }).toUpperCase()}</div><b>{new Date(d).getDate()}</b>{jobs.length ? jobs.map((j) => <Link key={j.l.id} to={`/job/${j.l.id}`} className="chip good">{j.l.title.slice(0, 14)}…</Link>) : <span className="dim">—</span>}</div>
          })}
        </div>
        {wins.length === 0 ? <p className="dim sm">Win a job and it drops onto the calendar here.</p> : sched.length < wins.length && <p className="dim sm">Jobs where the customer said any day are listed under Your pickups.</p>}
      </section>
      <section className="two-up">
        <div className="card"><div className="dim xs stencil">YOUR BIDS SHOWN FIRST</div><div className="huge num">{31 + profile!.featuredShown}</div><div className="dim">times this week</div></div>
        <div className="card"><div className="dim xs stencil"><Icon n="trophy" s={14} /> LEADERBOARD</div><div className="huge num">#{me.rank}</div><div className="dim">hauler near {metroById(profile!.metroId).city}</div></div>
      </section>
      <section>
        <h3 className="stencil">Job notes</h3>
        {wins.length === 0 ? <p className="dim">Won jobs show up here so your crew can add notes and photos.</p> : (
          <div className="stack">{wins.map((l) => (
            <div key={l.id} className="card bidcard"><img className="mini" src={l.photos[0]} alt="" /><div className="grow"><b>{l.title}</b><input className="note" value={l.note ?? ''} onChange={(e) => setNote(l.id, e.target.value)} placeholder="Gate code, load notes, customer details…" /></div></div>
          ))}</div>
        )}
      </section>
    </>
  )
}

export default function Dashboard() {
  const { profile } = useApp()
  const t = effectiveTier(profile!.tier)
  // connected mode: a visitor who is not signed in gets a way in, not an empty dashboard
  if (REMOTE && profile!.guest) {
    return (
      <div className="dash">
        <h1 className="stencil title">Dashboard</h1>
        <div className="card empty stack">
          <p><b>Sign in to see your dashboard.</b></p>
          <p className="dim">Your jobs, bids and pickups show up here once you have an account. It is free.</p>
          <div className="row gap wrap"><Link className="btn lg" to="/join?mode=up&role=hauler">Create a free account</Link><Link className="btn ghost lg" to="/join">I already have an account</Link><Link className="btn ghost lg" to="/jobs">Browse open jobs</Link></div>
        </div>
      </div>
    )
  }
  if (profile!.role === 'dumpster' && (profile!.dumpster || REMOTE)) return <DumpsterDash />
  if (profile!.role === 'commercial') return <BusinessDash />
  if (profile!.role === 'customer') return <CustomerDashboard />
  if (t === 'free') return <LookieLoo />
  return (
    <div className="dash">
      <div className="row between wrap"><h1 className="stencil title">Dashboard</h1><TierBadge tier={profile!.tier} /></div>
      <LaunchNote />
      <NewNearYou />
      <ActiveBids />
      <PickupSchedule />
      <Stats />
      <FuelCard />
      {LAUNCH_FREE && tierRank(t) < tierRank('pro') ? (profile?.channels.email ? null : (
        <section><h3 className="stencil">Get new jobs by email</h3><div className="card stack"><p className="dim">Email alerts are free while we launch. Turn them on and new jobs near you land in your inbox.</p><Link to="/account" className="btn lg">Turn on email alerts</Link></div></section>
      )
      ) : tierRank(t) >= tierRank('pro') ? <ProBlock /> : (
        <section><h3 className="stencil">Level up</h3><div className="stack">
          <Locked title="Email Alerts" need="pro" note="Opt in to get new jobs in your inbox" />
          <Locked title="Expand Radius" need="pro" note={`${TIERS.hauler.radius} mi now, ${TIERS.pro.radius} mi with Pro`} />
          <Locked title="Early Access" need="pro" note="See jobs 15 minutes before everyone else" />
        </div>{!IS_NATIVE_APP && <Link to="/pricing" className="btn lg">Upgrade to Pro</Link>}</section>
      )}
      {t === 'crew' ? <CrewBlock /> : t === 'pro' && (
        <section><h3 className="stencil">Run a crew</h3><div className="stack">
          <Locked title="Text Alerts" need="crew" note="Choose email, text or both" /><Locked title="Add Crew Members" need="crew" /><Locked title="Featured Placement" need="crew" note="Your bids shown first" />
        </div></section>
      )}
    </div>
  )
}
