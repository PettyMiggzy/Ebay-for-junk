import SafetyActions from '../components/SafetyActions'
import { useState } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { useApp } from '../lib/store'
import { OFFER_MIN_OVER, RAISE_MAX_MULT, pickupLabel, priceVerdict, suggestedPrice } from '../lib/data'
import { ago, money } from '../lib/util'
import { Countdown, Modal, ShareButton, Stars, Stripe, TierBadge, TopRatedBadge } from '../components/ui'
import { DISCLAIMER } from '../lib/legal'
import { CustomerHiredPanel } from '../components/HiredPanels'

export default function MyListing() {
  const { id } = useParams()
  const { state, profile, now, acceptBid, answerOffer, raisePrice, cancelListing } = useApp()
  const l = state.listings.find((x) => x.id === id)
  const [pick, setPick] = useState<string | null>(null)
  const [pickOffer, setPickOffer] = useState<string | null>(null)
  const [raise, setRaise] = useState(false)
  const [cancel, setCancel] = useState(false)
  const [cancelErr, setCancelErr] = useState('')
  const [newPrice, setNewPrice] = useState('')
  const [raiseErr, setRaiseErr] = useState('')
  if (!l) return <div className="card empty"><h3 className="stencil">Listing not found</h3><Link className="btn" to="/dashboard">My jobs</Link></div>
  // this page is for the person who posted the job; everyone else gets the normal job page
  if (profile && l.ownerId !== profile.id) return <Navigate to={`/job/${l.id}`} replace />
  if (!profile) return <Navigate to={`/job/${l.id}`} replace />
  const bids = [...l.bids].sort((a, b) => a.amount - b.amount)
  const chosen = bids.find((b) => b.id === pick)
  const offers = (l.offers ?? []).filter((o) => o.status === 'pending' || o.status === 'accepted').sort((a, b) => a.amount - b.amount)
  const chosenOffer = offers.find((o) => o.id === pickOffer)
  const open = l.status === 'open'
  const expiredWithBids = l.status === 'expired' && l.bids.length > 0
  const choosing = l.status === 'choosing'
  const want = suggestedPrice(l.size, l.category, l.access)
  const quiet = open && !bids.length
  const tooLow = quiet && priceVerdict(l.getItNow, want) !== 'good'
  const doRaise = () => {
    const r = raisePrice(l.id, Number(newPrice))
    setRaiseErr(r.error ?? '')
    const closeIt = () => { setRaise(false); setNewPrice('') }
    if (r.ok) { if (r.done) void r.done.then((ok) => { if (ok) closeIt() }); else closeIt() }
  }
  return (
    <div>
      <Link className="link" to="/dashboard">← My jobs</Link>
      <div className="row gap wrap top-row">
        <img className="mini" src={l.photos[0]} alt={l.title} />
        <div className="grow">
          <h1 className="stencil title">{l.title}</h1>
          {l.status === 'open' && <div className="row wrap gap"><ShareButton l={l} label="Share to get more bids" /></div>}
          <div className="dim">{l.city}, {l.region} · Get It Now {money(l.getItNow)} · Pickup {pickupLabel(l.pickupOn).toLowerCase()}</div>
          <div className="row gap wrap">
            {l.autoAccept !== undefined && <span className="badge b-pro">AUTO-HIRE {money(l.autoAccept)}</span>}
            {l.digest && <span className="badge">3 LOWEST BIDS EVERY 24H</span>}
          </div>
          {l.status === 'open' ? <Countdown to={l.endsAt} label="ends" /> : choosing ? <Countdown to={l.pickUntil ?? now} label="to choose" /> : <span className="badge b-pro">{l.status.toUpperCase()}</span>}
        </div>
      </div>
      <Stripe />
      {l.winner && <CustomerHiredPanel l={l} />}
      {choosing && (
        <div className="card quietcard warn">
          <b>The auction ended. Pick your hauler.</b>
          <span className="dim"> Here are the lowest bids with each hauler's rating. Tap Accept on the one you want. If you do not choose in time, the lowest bid wins automatically.</span>
        </div>
      )}
      {quiet && (
        <div className={`card quietcard ${tooLow ? 'warn' : ''}`}>
          <b>{tooLow ? 'No bids yet, and your price may be too low.' : 'No bids yet.'}</b>
          <span className="dim"> {tooLow ? `Jobs like this usually run about ${money(want)}. Haulers pay for fuel, labor and dump fees, so most skip jobs priced under that.` : 'Haulers in your state are being alerted.'} You can raise your price while nobody has bid, and haulers get at least 24 more hours.</span>
          <div className="row gap wrap"><button className="btn" onClick={() => { setNewPrice(String(Math.max(want, l.getItNow + OFFER_MIN_OVER))); setRaise(true) }}>Raise my price</button></div>
        </div>
      )}
      {offers.length > 0 && (
        <>
          <h3 className="stencil">Offers above your price ({offers.length})</h3>
          <p className="dim sm">These haulers asked for more than {money(l.getItNow)}. Accept one to hire them at their price, or ignore them and wait for bids. Offers close as soon as anyone bids.</p>
          <div className="stack">
            {offers.map((o) => (
              <div key={o.id} className="card bidcard">
                <div className="grow">
                  <div className="row gap wrap"><b>{o.haulerName}</b><TierBadge tier={o.tier} /><span className="badge b-pro">OFFER</span></div>
                  <div className="dim sm"><Stars v={o.rating} /> · {ago(now - o.at)}</div>
                  {o.note && <div className="offer-quote">“{o.note}”</div>}
                </div>
                <div className="big num">{money(o.amount)}</div>
                {open && o.status === 'pending' && (
                  <div className="col gap">
                    <button className="btn" onClick={() => setPickOffer(o.id)}>Accept</button>
                    <button className="btn ghost" onClick={() => answerOffer(l.id, o.id, false)}>Decline</button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </>
      )}
      {expiredWithBids && <div className="status bad">This job ended without a hire: none of the bids could win by default. You can post it again.</div>}
      <h3 className="stencil">Incoming bids ({bids.length})</h3>
      {l.winner && <div className="status ok">{l.winner.via === 'auto' ? 'Auto-hired' : 'Awarded to'} {l.winner.haulerName} for {money(l.winner.amount)}{l.winner.via === 'auto' ? ' (they bid at or under your auto-hire price)' : ''}</div>}
      {bids.length === 0 ? <div className="card empty"><p className="dim">No bids yet. Haulers in your area are being alerted. Check back in a few minutes.</p></div> : (
        <div className="stack">
          {bids.map((b, i) => (
            <div key={b.id} className={`card bidcard ${i === 0 ? 'best' : ''}`}>
              <div className="grow">
                <div className="row gap wrap"><b>{b.haulerName}</b><TierBadge tier={b.tier} />{b.topRated && <TopRatedBadge />}{i === 0 && <span className="badge b-pro">LOWEST</span>}{choosing && i > 0 && i < 3 && <span className="badge">TOP 3</span>}</div>
                <div className="dim sm"><Stars v={b.rating} /> · {ago(now - b.at)}</div>
                <SafetyActions block={{ account_id: b.haulerId }} name={b.haulerName} />
              </div>
              <div className="big num">{money(b.amount)}</div>
              {(l.status === 'open' || choosing) && <button className="btn" onClick={() => setPick(b.id)}>{choosing ? 'Choose' : 'Accept'}</button>}
            </div>
          ))}
        </div>
      )}
      {open && !bids.length && <button className="btn ghost" onClick={() => { setCancelErr(''); setCancel(true) }}>Cancel this job</button>}
      <p className="dim xs">{DISCLAIMER}</p>
      <Modal open={!!chosenOffer} onClose={() => setPickOffer(null)} title="Accept this offer?">
        {chosenOffer && <p>Hire <b>{chosenOffer.haulerName}</b> for <b>{money(chosenOffer.amount)}</b>, which is {money(chosenOffer.amount - l.getItNow)} over your price? The auction ends immediately.</p>}
        <div className="row gap"><button className="btn" onClick={() => { answerOffer(l.id, pickOffer!, true); setPickOffer(null) }}>Accept offer</button><button className="btn ghost" onClick={() => setPickOffer(null)}>Cancel</button></div>
      </Modal>
      <Modal open={cancel} onClose={() => setCancel(false)} title="Cancel this job?">
        <p>Haulers will no longer see it, and any offers close. You can only cancel before the first bid.</p>
        {cancelErr && <div className="err" role="alert">{cancelErr}</div>}
        <div className="row gap"><button className="btn" onClick={() => { const r = cancelListing(l.id); if (r.ok) setCancel(false); else setCancelErr(r.error ?? '') }}>Cancel job</button><button className="btn ghost" onClick={() => setCancel(false)}>Keep it</button></div>
      </Modal>
      <Modal open={raise} onClose={() => setRaise(false)} title="Raise your price">
        <p className="dim sm">Your price is {money(l.getItNow)}. Similar jobs usually run about {money(want)}. Haulers still bid down from your new price, and you choose the winner. You can raise it up to {RAISE_MAX_MULT} times.</p>
        <div className="money"><span>$</span><input inputMode="numeric" value={newPrice} onChange={(e) => { setNewPrice(e.target.value.replace(/\D/g, '')); setRaiseErr('') }} aria-label="New price" /></div>
        {raiseErr && <div className="err" role="alert">{raiseErr}</div>}
        <div className="row gap"><button className="btn" onClick={doRaise}>Raise price</button><button className="btn ghost" onClick={() => setRaise(false)}>Cancel</button></div>
      </Modal>
      <Modal open={!!chosen} onClose={() => setPick(null)} title="Accept this bid?">
        {chosen && <p>Hire <b>{chosen.haulerName}</b> for <b>{money(chosen.amount)}</b>? The auction ends immediately.</p>}
        <div className="row gap"><button className="btn" onClick={() => { acceptBid(l.id, pick!); setPick(null) }}>Accept bid</button><button className="btn ghost" onClick={() => setPick(null)}>Cancel</button></div>
      </Modal>
    </div>
  )
}
