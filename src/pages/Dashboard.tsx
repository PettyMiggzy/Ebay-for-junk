import { useState } from 'react'
import { Link } from 'react-router-dom'
import { REGIONS, TIERS, metroById, tierRank } from '../lib/data'
import { buildDirectory } from '../lib/directory'
import { HaulerCard } from './Haulers'
import { isEarly, lowBid, earlyLeft, useApp } from '../lib/store'
import { dayOf, hauleStats, leaderboard, scheduledFor } from '../lib/stats'
import { ago, dur, money } from '../lib/util'
import { Countdown, Locked, Ring, Stripe, TierBadge } from '../components/ui'
import MapView from '../components/MapView'
import Icon from '../components/Icon'
import { Stars } from '../components/ui'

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
      <div className="row between wrap"><div><h1 className="stencil title">{profile!.company || profile!.name}</h1><div className="dim">{profile!.industry}</div></div><Link className="btn" to="/post">Post a business job</Link></div>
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

function CustomerDash() {
  const { state, profile, now } = useApp()
  const mine = state.listings.filter((l) => l.ownerId === profile!.id)
  return (
    <div>
      <div className="row between wrap"><h1 className="stencil title">My jobs</h1><Link className="btn" to="/post">Post new junk</Link></div>
      {mine.length === 0 ? (
        <div className="card empty"><h3 className="stencil">Nothing posted yet</h3><p className="dim">Snap a few photos and set your Get It Now price. Bids start rolling in fast.</p><Link className="btn lg" to="/post">Post your junk</Link></div>
      ) : (
        <div className="stack">
          {mine.map((l) => (
            <Link key={l.id} to={`/my/${l.id}`} className="card bidcard">
              <img className="mini" src={l.photos[0]} alt="" />
              <div className="grow"><b>{l.title}</b><div className="dim sm">{l.bids.length} bids · {l.bids.length ? `low ${money(lowBid(l)!)}` : 'waiting for bids'}</div></div>
              {l.status === 'open' ? <Countdown to={l.endsAt} /> : <span className="badge b-pro">{l.status.toUpperCase()}</span>}
              <Icon n="chevron" />
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}

function LookieLoo() {
  const { state, profile, now, distance, maxRadius } = useApp()
  const radius = Math.min(profile!.radius, maxRadius)
  const open = state.listings.filter((l) => l.status === 'open' && !isEarly(l, now) && distance(l) <= radius)
  const week = open.length
  const total = open.reduce((s, l) => s + l.getItNow, 0)
  const won = state.listings.filter((l) => l.status !== 'open' && l.winner).sort((a, b) => (b.winner!.at - a.winner!.at)).slice(0, 5)
  return (
    <div>
      <section className="hero-stat"><div className="huge">{week} <span className="stencil">jobs near you</span> · {money(total)} <span className="stencil">up for grabs</span></div></section>
      <Stripe />
      <h3 className="stencil">Recently won</h3>
      <div className="ticker blur" aria-hidden="true">{(won.length ? won : []).map((l) => <span key={l.id} className="chip">{l.winner!.haulerName} grabbed {l.title} · {money(l.winner!.amount)}</span>)}{won.length === 0 && <span className="chip">Other haulers are grabbing jobs right now</span>}</div>
      <p className="dim">Haulers on paid plans are winning jobs while you watch. Subscribe to place bids.</p>
      <div className="stack">{open.slice(0, 3).map((l) => (
        <div key={l.id} className="card bidcard"><img className="mini" src={l.photos[0]} alt="" /><div className="grow"><b>{l.title}</b><div className="dim sm">{l.city}, {l.region}</div></div><Link className="btn ghost" to="/pricing"><Icon n="lock" s={16} /> Subscribe to bid</Link></div>
      ))}</div>
      <Link className="btn lg sticky-cta" to="/pricing">Start hauling – $9.99/mo</Link>
    </div>
  )
}

function ActiveBids() {
  const { state, profile, now } = useApp()
  const s = hauleStats(state.listings, profile!, now)
  return (
    <section>
      <h3 className="stencil">Active bids</h3>
      {s.active.length === 0 ? <div className="card empty"><p className="dim">No active bids. <Link to="/">Find a job</Link></p></div> : (
        <div className="stack">{s.active.map((l) => {
          const mine = Math.min(...l.bids.filter((b) => b.haulerId === profile!.id).map((b) => b.amount))
          const lowest = mine === lowBid(l)
          return (
            <Link to={`/job/${l.id}`} key={l.id} className="card bidcard">
              <img className="mini" src={l.photos[0]} alt="" />
              <div className="grow"><b>{l.title}</b><div className="dim sm">{l.city}, {l.region} · <Countdown to={l.endsAt} /></div></div>
              <div className="num big">{money(mine)}</div>
              <span className={`chip ${lowest ? 'good' : 'bad'}`}>{lowest ? "You're low" : 'Outbid'}</span>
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
      <div className="card"><div className="dim xs stencil">SAVED SEARCH</div><Link to="/" className="chip">{m.city} · {profile!.radius} mi</Link></div>
    </section>
  )
}

function ProBlock() {
  const { state, profile, now, setRadius, maxRadius, distance } = useApp()
  const s = hauleStats(state.listings, profile!, now)
  const m = metroById(profile!.metroId)
  const radius = Math.min(profile!.radius, maxRadius)
  const near = state.listings.filter((l) => l.status === 'open' && distance(l) <= radius)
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
          <MapView lat={m.lat} lng={m.lng} radiusMi={radius} listings={near} />
          <label className="fl">Radius: <b>{radius} mi</b> (max {maxRadius})
            <input type="range" min={10} max={maxRadius} step={5} value={radius} onChange={(e) => setRadius(Number(e.target.value))} />
          </label>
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
        <div className="card row gap profile-prev"><img src="/img/logo-sm.png" alt="" className="avatar" /><div><b>{profile!.name}</b> <TierBadge tier={profile!.tier} /><div className="dim sm"><Stars v={s.rating} n={s.reviews} /> · Verified · {s.won} jobs</div></div></div>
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
  const days = Array.from({ length: 7 }, (_, i) => today + i * 86400000)
  const sched = wins.map((l) => ({ l, d: scheduledFor(l) }))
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
        {wins.length === 0 && <p className="dim sm">Win a job and it drops onto the calendar here.</p>}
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
  const t = profile!.tier
  if (profile!.role === 'commercial') return <BusinessDash />
  if (profile!.role === 'customer') return <CustomerDash />
  if (t === 'free') return <LookieLoo />
  return (
    <div className="dash">
      <div className="row between wrap"><h1 className="stencil title">Dashboard</h1><TierBadge tier={t} /></div>
      <ActiveBids />
      <Stats />
      {tierRank(t) >= tierRank('pro') ? <ProBlock /> : (
        <section><h3 className="stencil">Level up</h3><div className="stack">
          <Locked title="Email Alerts" need="pro" note="Opt in to get new jobs in your inbox" />
          <Locked title="Expand Radius" need="pro" note={`${TIERS.hauler.radius} mi now, ${TIERS.pro.radius} mi with Pro`} />
          <Locked title="Early Access" need="pro" note="See jobs 15 minutes before everyone else" />
        </div><Link to="/pricing" className="btn lg">Upgrade to Pro</Link></section>
      )}
      {t === 'crew' ? <CrewBlock /> : t === 'pro' && (
        <section><h3 className="stencil">Run a crew</h3><div className="stack">
          <Locked title="Text Alerts" need="crew" note="Choose email, text or both" /><Locked title="Add Crew Members" need="crew" /><Locked title="Featured Placement" need="crew" note="Your bids shown first" />
        </div></section>
      )}
    </div>
  )
}
