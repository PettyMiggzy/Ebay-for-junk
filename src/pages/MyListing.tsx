import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useApp } from '../lib/store'
import { ago, money } from '../lib/util'
import { Countdown, Modal, Stars, Stripe, TierBadge } from '../components/ui'
import { DISCLAIMER } from '../lib/legal'

export default function MyListing() {
  const { id } = useParams()
  const { state, now, acceptBid } = useApp()
  const l = state.listings.find((x) => x.id === id)
  const [pick, setPick] = useState<string | null>(null)
  if (!l) return <div className="card empty"><h3 className="stencil">Listing not found</h3><Link className="btn" to="/dashboard">My jobs</Link></div>
  const bids = [...l.bids].sort((a, b) => a.amount - b.amount)
  const chosen = bids.find((b) => b.id === pick)
  return (
    <div>
      <Link className="link" to="/dashboard">← My jobs</Link>
      <div className="row gap wrap top-row">
        <img className="mini" src={l.photos[0]} alt={l.title} />
        <div className="grow">
          <h1 className="stencil title">{l.title}</h1>
          <div className="dim">{l.city}, {l.region} · Get It Now {money(l.getItNow)}</div>
          {l.status === 'open' ? <Countdown to={l.endsAt} label="ends" /> : <span className="badge b-pro">{l.status.toUpperCase()}</span>}
        </div>
      </div>
      <Stripe />
      <h3 className="stencil">Incoming bids ({bids.length})</h3>
      {l.winner && <div className="status ok">Awarded to {l.winner.haulerName} for {money(l.winner.amount)}</div>}
      {bids.length === 0 ? <div className="card empty"><p className="dim">No bids yet. Haulers in your area are being alerted. Check back in a few minutes.</p></div> : (
        <div className="stack">
          {bids.map((b, i) => (
            <div key={b.id} className={`card bidcard ${i === 0 ? 'best' : ''}`}>
              <div className="grow">
                <div className="row gap wrap"><b>{b.haulerName}</b><TierBadge tier={b.tier} />{i === 0 && <span className="badge b-pro">LOWEST</span>}</div>
                <div className="dim sm"><Stars v={b.rating} /> · {ago(now - b.at)}</div>
              </div>
              <div className="big num">{money(b.amount)}</div>
              {l.status === 'open' && <button className="btn" onClick={() => setPick(b.id)}>Accept</button>}
            </div>
          ))}
        </div>
      )}
      <p className="dim xs">{DISCLAIMER}</p>
      <Modal open={!!chosen} onClose={() => setPick(null)} title="Accept this bid?">
        {chosen && <p>Hire <b>{chosen.haulerName}</b> for <b>{money(chosen.amount)}</b>? The auction ends immediately.</p>}
        <div className="row gap"><button className="btn" onClick={() => { acceptBid(l.id, pick!); setPick(null) }}>Accept bid</button><button className="btn ghost" onClick={() => setPick(null)}>Cancel</button></div>
      </Modal>
    </div>
  )
}
