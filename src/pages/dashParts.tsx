import { useState } from 'react'
import { Link } from 'react-router-dom'
import { pickupLabel } from '../lib/data'
import { currentPrice, isEarly, lowBid, useApp } from '../lib/store'
import { scheduledFor } from '../lib/stats'
import { money, placeName } from '../lib/util'
import type { Listing } from '../lib/types'
import { CompactCard, Countdown } from '../components/ui'
import Icon from '../components/Icon'

type Tab = 'open' | 'hired' | 'past'

/** The poster's own dashboard: what needs attention, how the money is going, and every job by stage. */
export function CustomerDashboard() {
  const { state, profile, now } = useApp()
  const [tab, setTab] = useState<Tab>('open')
  const mine = state.listings.filter((l) => l.ownerId === profile!.id)
  const open = mine.filter((l) => l.status === 'open' || l.status === 'choosing')
  const hiredAll = mine.filter((l) => l.status === 'awarded' || l.status === 'closed').filter((l) => l.winner)
  // the Hired tab is for jobs still to do; finished (rated) and no-show jobs move to Past
  const hired = hiredAll.filter((l) => (l.winner!.status ?? 'hired') === 'hired')
  const past = mine.filter((l) => !open.includes(l) && !hired.includes(l))
  const offers = open.reduce((n, l) => n + (l.bids.length ? 0 : (l.offers ?? []).filter((o) => o.status === 'pending').length), 0)
  const bidsIn = open.reduce((n, l) => n + l.bids.length, 0)
  // only jobs hired at or under the customer's own price count as savings (offers can cost more)
  const saved = hiredAll.reduce((n, l) => n + (l.winner!.via === 'offer' ? 0 : Math.max(0, l.getItNow - l.winner!.amount)), 0)

  const attention: { key: string; to: string; icon: string; text: string }[] = []
  for (const l of open) {
    if (l.status === 'choosing') { attention.push({ key: 'c' + l.id, to: `/my/${l.id}`, icon: 'gavel', text: `Pick your hauler for "${l.title}". ${l.bids.length} bids, low ${money(lowBid(l)!)}` }); continue }
    const pending = l.bids.length ? 0 : (l.offers ?? []).filter((o) => o.status === 'pending').length
    if (pending) attention.push({ key: 'o' + l.id, to: `/my/${l.id}`, icon: 'tag', text: `${pending} offer${pending > 1 ? 's' : ''} waiting on "${l.title}"` })
    else if (!l.bids.length && now - l.createdAt > (l.endsAt - l.createdAt) * 0.25) attention.push({ key: 'q' + l.id, to: `/my/${l.id}`, icon: 'bolt', text: `No bids yet on "${l.title}". Consider raising your price` })
    else if (l.bids.length && l.endsAt - now < 3 * 3600000) attention.push({ key: 'e' + l.id, to: `/my/${l.id}`, icon: 'gavel', text: `"${l.title}" ends soon. Low bid is ${money(lowBid(l)!)}` })
  }
  for (const l of hired) {
    if (l.adjustment?.status === 'pending' && (l.winner!.status ?? 'hired') === 'hired') attention.push({ key: 'a' + l.id, to: `/my/${l.id}`, icon: 'tag', text: `${l.winner!.haulerName} asked to change the price on "${l.title}" to ${money(l.adjustment.amount)}` })
    const d = scheduledFor(l)
    const t = new Date(now); t.setHours(0, 0, 0, 0)
    const t1 = new Date(t); t1.setDate(t1.getDate() + 1)
    if (d !== null && (d === t.getTime() || d === t1.getTime())) attention.push({ key: 'p' + l.id, to: `/my/${l.id}`, icon: 'truck', text: `${l.winner!.haulerName} picks up "${l.title}" ${pickupLabel(l.pickupOn).toLowerCase()}` })
  }

  const list = tab === 'open' ? open : tab === 'hired' ? hired : past
  return (
    <div className="dash">
      <div className="row between wrap"><h1 className="stencil title">My jobs</h1><Link className="btn" to="/post">Post new junk</Link></div>
      {mine.length === 0 ? (
        <div className="card empty"><h3 className="stencil">Nothing posted yet</h3><p className="dim">Snap a few photos and set your Get It Now price. Bids start rolling in fast.</p><Link className="btn lg" to="/post">Post your junk</Link></div>
      ) : (
        <>
          {attention.length > 0 && (
            <section>
              <h3 className="stencil">Needs your attention</h3>
              <div className="stack">{attention.slice(0, 5).map((a) => <Link key={a.key} to={a.to} className="card alertline"><Icon n={a.icon} s={16} /> {a.text}<Icon n="chevron" /></Link>)}</div>
            </section>
          )}
          <section className="stats">
            <div className="card"><div className="dim xs stencil">OPEN JOBS</div><div className="huge num">{open.length}</div></div>
            <div className="card"><div className="dim xs stencil">BIDS IN</div><div className="huge num">{bidsIn}</div></div>
            <div className="card"><div className="dim xs stencil">OFFERS WAITING</div><div className="huge num">{offers}</div></div>
            <div className="card"><div className="dim xs stencil">SAVED</div><div className="huge num">{money(saved)}</div><div className="dim sm">under your price</div></div>
          </section>
          <div className="chips" role="tablist" aria-label="Job stage">
            {([['open', 'Open', open.length], ['hired', 'Hired', hired.length], ['past', 'Past', past.length]] as const).map(([k, t, n]) => (
              <button key={k} role="tab" aria-selected={tab === k} className={`chip ${tab === k ? 'on' : ''}`} onClick={() => setTab(k)}>{t} ({n})</button>
            ))}
          </div>
          {list.length === 0 ? <div className="card empty"><p className="dim">{tab === 'open' ? 'No open jobs right now.' : tab === 'hired' ? 'Hired jobs show up here with the hauler and pickup day.' : 'Expired and cancelled jobs show up here.'}</p></div> : (
            <div className="stack">{list.map((l) => <JobRow key={l.id} l={l} />)}</div>
          )}
        </>
      )}
    </div>
  )
}

function JobRow({ l }: { l: Listing }) {
  const offers = l.bids.length ? 0 : (l.offers ?? []).filter((o) => o.status === 'pending').length
  return (
    <Link to={`/my/${l.id}`} className="card bidcard">
      <img className="mini" src={l.photos[0]} alt="" />
      <div className="grow">
        <b>{l.title}</b>
        {l.winner ? (
          <div className="dim sm">{l.winner.via === 'auto' ? 'Auto-hired' : 'Hired'} {l.winner.haulerName} · {money(l.winner.amount)} · Pickup {pickupLabel(l.pickupOn).toLowerCase()}</div>
        ) : (
          <div className="dim sm">{l.bids.length ? `${l.bids.length} bids · low ${money(currentPrice(l))}` : offers ? `${offers} offer${offers > 1 ? 's' : ''} waiting` : l.status === 'open' ? 'waiting for bids' : l.status}</div>
        )}
      </div>
      {l.status === 'open' ? <Countdown to={l.endsAt} /> : l.status === 'choosing' ? <span className="badge b-pro">PICK A HAULER</span> : <span className="badge b-pro">{l.status === 'closed' ? 'HIRED' : l.status.toUpperCase()}</span>}
      <Icon n="chevron" />
    </Link>
  )
}

/** The hauler's schedule: jobs they won, by pickup day. */
export function PickupSchedule() {
  const { state, profile, now } = useApp()
  const wins = state.listings.filter((l) => l.winner?.haulerId === profile!.id && (l.winner.status ?? 'hired') === 'hired')   // finished and no-show jobs are history, not pickups
  const t0 = new Date(now); t0.setHours(0, 0, 0, 0)
  const today = t0.getTime()
  const dated = wins.filter((l) => scheduledFor(l) !== null && scheduledFor(l)! >= today - 86400000).sort((a, b) => scheduledFor(a)! - scheduledFor(b)!)
  const undated = wins.filter((l) => scheduledFor(l) === null)
  return (
    <section>
      <h3 className="stencil">Your pickups</h3>
      {wins.length === 0 ? <div className="card empty"><p className="dim">Jobs you win show up here with the pickup day. <Link to="/jobs">Find a job</Link></p></div> : (
        <div className="stack">
          {dated.map((l) => (
            <Link key={l.id} to={`/job/${l.id}`} className="card bidcard">
              <img className="mini" src={l.photos[0]} alt="" />
              <div className="grow"><b>{l.title}</b><div className="dim sm">{placeName(l, ', ')} · {money(l.winner!.amount)}</div></div>
              <span className={`badge ${scheduledFor(l)! <= today + 86400000 ? 'b-pro' : ''}`}>{pickupLabel(l.pickupOn).toUpperCase()}</span>
            </Link>
          ))}
          {undated.map((l) => (
            <Link key={l.id} to={`/job/${l.id}`} className="card bidcard">
              <img className="mini" src={l.photos[0]} alt="" />
              <div className="grow"><b>{l.title}</b><div className="dim sm">{placeName(l, ', ')} · {money(l.winner!.amount)} · customer said any day</div></div>
              <span className="badge">ANY DAY</span>
            </Link>
          ))}
        </div>
      )}
    </section>
  )
}

/** Newest jobs inside this hauler's state and radius, so the dashboard answers "what can I bid on now". */
export function NewNearYou() {
  const { state, now, inReach } = useApp()
  const fresh = state.listings.filter((l) => l.status === 'open' && l.endsAt > now && inReach(l) && !isEarly(l, now) && l.bids.length === 0).sort((a, b) => b.createdAt - a.createdAt).slice(0, 8)
  return (
    <section>
      <div className="row between"><h3 className="stencil">New jobs, no bids yet</h3><Link className="link" to="/jobs">See all</Link></div>
      {fresh.length === 0 ? <div className="card empty"><p className="dim">Nothing without bids right now. <Link to="/jobs">Browse everything</Link></p></div> : <div className="rail">{fresh.map((l) => <CompactCard key={l.id} l={l} />)}</div>}
    </section>
  )
}

