import { maxNextBid, pickupLabel, specialLabel } from '../lib/data'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { currentPrice, earlyLeft, isEarly, lowBid, useApp } from '../lib/store'
import { ago, dur, money, placeName } from '../lib/util'
import { Countdown, Modal, ShareButton, Stars, Stripe, TierBadge, TopRatedBadge } from '../components/ui'
import Icon from '../components/Icon'
import { DISCLAIMER } from '../lib/legal'
import { HaulerHiredPanel, PhonePrompt } from '../components/HiredPanels'
import { IS_NATIVE_APP } from '../lib/launch'
import SafetyActions from '../components/SafetyActions'
import AutoBid from '../components/AutoBid'
import PriceGuide from '../components/PriceGuide'
import { REMOTE } from '../lib/api'

export default function JobDetail() {
  const { id } = useParams()
  const nav = useNavigate()
  const [sp, setSp] = useSearchParams()
  const { state, profile, now, distance, gate, placeBid, buyNow, makeOffer, setRole, reportListing, focusJob } = useApp()
  const l = state.listings.find((x) => x.id === id)
  const [asked, setAsked] = useState(!REMOTE)
  useEffect(() => {   // ask the server for this job even if the open list is long, and say "loading" (not "not open") until it has answered
    setAsked(!REMOTE)
    let live = true
    void focusJob(id ?? null).then(() => { if (live) setAsked(true) })
    return () => { live = false; void focusJob(null) }
  }, [id, focusJob])
  const [amt, setAmt] = useState('')
  const [err, setErr] = useState('')
  const [buy, setBuy] = useState(false)
  const [pic, setPic] = useState(0)
  const [offerAmt, setOfferAmt] = useState('')
  const [offerNote, setOfferNote] = useState('')
  const [offerErr, setOfferErr] = useState('')
  const [offerOpen, setOfferOpen] = useState(false)
  const [reportOpen, setReportOpen] = useState(false)
  const [reason, setReason] = useState('prohibited')
  const [reportNote, setReportNote] = useState('')
  const [reportErr, setReportErr] = useState('')

  useEffect(() => {
    if (sp.get('buy') === '1') {
      setBuy(true)
      sp.delete('buy')
      setSp(sp, { replace: true })
    }
  }, [sp, setSp])

  if (!l && !asked) return <div className="card empty"><p className="dim">Loading…</p></div>
  if (!l) return <div className="card empty"><h3 className="stencil">This job is not open for bids</h3><p className="dim">It may have ended, been hired, or been taken down.</p><Link to="/jobs" className="btn">Back to browse</Link></div>
  const g = gate(l, now)
  const price = currentPrice(l)
  const low = lowBid(l)
  const early = isEarly(l, now)
  const mine = profile ? l.bids.filter((b) => b.haulerId === profile.id) : []
  const myLow = mine.length ? Math.min(...mine.map((b) => b.amount)) : null
  const youLow = myLow !== null && myLow === low
  const bids = [...l.bids].sort((a, b) => (profile?.tier === 'crew' && b.haulerId === profile.id ? 1 : 0) - (profile?.tier === 'crew' && a.haulerId === profile.id ? 1 : 0) || b.at - a.at)
  const isOwner = profile?.id === l.ownerId
  const top = maxNextBid(price, l.floor)
  const suggest = [...new Set([top, top - 10, top - 25])].filter((v) => v >= l.floor && v < price)

  const submit = () => {
    if (!amt.trim()) return setErr('Enter your bid, or tap one of the amounts below.')
    const r = placeBid(l.id, Number(amt))
    setErr(r.error ?? '')
    if (r.ok) setAmt('')
  }
  const myOffer = profile ? l.offers?.find((o) => o.haulerId === profile.id) : undefined
  const sendOffer = () => {
    const r = makeOffer(l.id, Number(offerAmt), offerNote)
    setOfferErr(r.error ?? '')
    const closeIt = () => { setOfferOpen(false); setOfferAmt(''); setOfferNote('') }
    if (r.ok) { if (r.done) void r.done.then((ok) => { if (ok) closeIt() }); else closeIt() }   // stays open, with what was typed, if the server did not take it
  }
  const confirmBuy = () => {
    const r = buyNow(l.id)
    setBuy(false)
    setErr(r.error ?? '')
  }

  return (
    <div className="detail">
      {/* opened from an email or shared link there is nothing behind it: go to the job list instead of leaving the site */}
      <button className="link" onClick={() => (window.history.state?.idx > 0 ? nav(-1) : nav('/jobs'))}><Icon n="back" s={16} /> Back</button>
      <div className="d-grid">
        <section>
          <div className="gallery">
            <img src={l.photos[pic]} alt={l.title} />
            {early && <span className="ribbon"><Icon n="bolt" s={14} /> EARLY ACCESS · public in {dur(earlyLeft(l, now))}</span>}
          </div>
          {l.photos.length > 1 && (
            <div className="thumbs">{l.photos.map((p, i) => <button key={i} className={i === pic ? 'on' : ''} onClick={() => setPic(i)} aria-label={`Photo ${i + 1}`}><img src={p} alt="" /></button>)}</div>
          )}
          <h1 className="stencil title">{l.title}</h1>
          <div className="row wrap gap"><ShareButton l={l} /></div>
          <div className="row wrap gap sm dim">
            <span className="pill"><Icon n="pin" s={14} /> {placeName(l)}, {l.region} · {Math.round(distance(l))} mi</span>
            {l.commercial && <span className="pill biz-pill">{l.commercial.company} · {l.commercial.recurring}</span>}<span className="pill">{l.category}</span><span className="pill">{l.size}</span><span className="pill">{l.access}</span>
          </div>
          <div className="row gap wrap">
            <span className="badge">Pickup: {pickupLabel(l.pickupOn)}</span>
            {l.autoAccept !== undefined && l.status === 'open' && <span className="badge b-pro">INSTANT HIRE at {money(l.autoAccept)} or less</span>}
          </div>
          <p className="desc">{l.desc}</p>
          {!!l.special?.length && (
            <div className="card specialcard">
              <b>Dump may charge extra for:</b>
              <div className="row gap wrap">{l.special.map((id) => <span key={id} className="badge">{specialLabel(id)}</span>)}</div>
              <span className="dim sm">Price these in your bid. Dump fees for these items vary by location.</span>
            </div>
          )}
          <Stripe />
          <h3 className="stencil">Bid history</h3>
          {bids.length === 0 ? <p className="dim">No bids yet. Be the first and set the pace.</p> : (
            <ul className="hist">
              {bids.map((b) => (
                <li key={b.id} className={b.haulerId === profile?.id ? 'me' : ''}>
                  <span className="dim sm">{ago(now - b.at)}</span>
                  <span>{b.haulerId === profile?.id ? 'You' : b.haulerName} <TierBadge tier={b.tier} />{b.topRated && <TopRatedBadge />}{profile?.tier === 'crew' && b.haulerId === profile.id && <span className="badge b-crew">FEATURED</span>}</span>
                  <b className="num">{money(b.amount)}</b>
                </li>
              ))}
            </ul>
          )}
        </section>

        <aside className="panel card">
          {l.status !== 'open' && l.winner?.haulerId === profile?.id ? (
            <HaulerHiredPanel l={l} />
          ) : l.status !== 'open' ? (
            <div>
              <h3 className="stencil">{l.status === 'expired' ? 'Expired with no bids' : l.status === 'choosing' ? 'The customer is choosing' : l.status === 'cancelled' ? 'Cancelled' : 'Job awarded'}</h3>
              {l.status === 'choosing' && <p className="dim sm">The auction ended. The customer is picking from the lowest bids. If they do not choose in time, the lowest bid wins.</p>}
              {l.winner && <p>Won by <b>{l.winner.haulerId === profile?.id ? 'you' : l.winner.haulerName}</b> at <b>{money(l.winner.amount)}</b></p>}
            </div>
          ) : (
            <>
              <div className="row between">
                <div><div className="dim xs stencil">{low === null ? 'STARTING AT' : 'LOW BID'}</div><div className="huge num">{money(price)}</div></div>
                <Countdown to={l.endsAt} label="ends" />
              </div>
              <div className="dim sm">{l.bids.length} bid{l.bids.length === 1 ? '' : 's'} · the customer picks when the timer ends, or the lowest bid wins · each bid beats the low by 2% (min $5)</div>
              {myLow !== null && <div className={`status ${youLow ? 'ok' : 'bad'}`}>{youLow ? "You're low" : `Outbid. Your best is ${money(myLow)}`}</div>}
              <Stripe />
              {g.ok ? (
                <>
                  {l.autoAccept !== undefined && <div className="status ok">Bid {money(l.autoAccept)} or less and you are hired instantly{l.pickupOn ? `, pickup ${pickupLabel(l.pickupOn).toLowerCase()}` : ''}.</div>}
                  <label className="stencil xs">YOUR BID ({money(top)} OR LESS)</label>
                  <div className="row gap">
                    <button className="icon-btn sq" onClick={() => setAmt(String(Math.max(l.floor, (Number(amt) || top + 5) - 5)))} aria-label="Down $5">−</button>
                    <input className="bid-in" inputMode="numeric" value={amt} onChange={(e) => { setAmt(e.target.value.replace(/\D/g, '')); setErr('') }} placeholder={String(top)} aria-label="Bid amount" />
                    <button className="icon-btn sq" onClick={() => setAmt(String(Math.min(top, (Number(amt) || top - 5) + 5)))} aria-label="Up $5">+</button>
                  </div>
                  <div className="row gap wrap">{suggest.map((v) => <button key={v} className="chip" onClick={() => setAmt(String(v))}>{money(v)}</button>)}</div>
                  {err && <div className="err" role="alert">{err}</div>}
                  <button className="btn lg" onClick={submit}>Place bid</button>
                  <p className="dim xs">If you win, the customer gets your name and email (and your phone, if you added one) so you can arrange the pickup. Nobody sees them before that.</p>
                  {REMOTE && !isOwner && <PriceGuide listingId={l.id} />}
                  {REMOTE && !isOwner && <AutoBid listingId={l.id} next={top} bidCount={l.bids.length} />}
                  {l.bids.length === 0 ? <button className="btn ghost lg" onClick={() => setBuy(true)}>Get It Now {money(l.getItNow)}</button> : <div className="dim sm center">Get It Now ended when bidding started.</div>}
                  {l.bids.length === 0 && (
                    <div className="offerbox">
                      {myOffer && myOffer.status !== 'lapsed' ? (
                        <div className={`status ${myOffer.status === 'declined' ? 'bad' : 'ok'}`}>Your offer: {money(myOffer.amount)} · {myOffer.status === 'pending' ? 'waiting for the customer' : myOffer.status}</div>
                      ) : null}
                      {!offerOpen ? (
                        <button type="button" className="link" onClick={() => setOfferOpen(true)}>Price too low to haul? Make an offer</button>
                      ) : (
                        <div className="stack">
                          <p className="dim sm">Ask for more than {money(l.getItNow)}. Only the customer sees it, and they can accept or decline. Offers close as soon as anyone bids.</p>
                          <div className="money"><span>$</span><input inputMode="numeric" value={offerAmt} onChange={(e) => { setOfferAmt(e.target.value.replace(/\D/g, '')); setOfferErr('') }} placeholder={String(l.getItNow + 25)} aria-label="Offer amount" /></div>
                          <textarea className="offer-note" maxLength={280} value={offerNote} onChange={(e) => setOfferNote(e.target.value)} placeholder="Why this price (dump fees, stairs, heavy items)" aria-label="Note to the customer" />
                          {offerErr && <div className="err" role="alert">{offerErr}</div>}
                          <div className="row gap"><button type="button" className="btn" onClick={sendOffer}>Send offer</button><button type="button" className="btn ghost" onClick={() => setOfferOpen(false)}>Cancel</button></div>
                        </div>
                      )}
                    </div>
                  )}
                </>
              ) : (
                <div className="gate">
                  <Icon n="lock" s={26} />
                  <b>{g.reason}</b>
                  {g.reason === 'Sign in to bid' && <Link className="btn lg" to={`/join?next=/job/${l.id}&role=hauler`}>Sign in or create an account</Link>}
                  {g.cta === 'phone' && <PhonePrompt who="customer" />}
                  {g.cta === 'pricing' && !IS_NATIVE_APP && <Link className="btn lg" to="/pricing">See plans</Link>}
                  {g.cta === 'haulermode' && <button className="btn lg" onClick={() => setRole('hauler')}>Switch to Hauling</button>}
                  {isOwner && <Link className="btn" to={`/my/${l.id}`}>Manage your listing</Link>}
                </div>
              )}
            </>
          )}
        </aside>
      </div>
      {profile && !isOwner && <button className="link" onClick={() => { setReportErr(''); setReportOpen(true) }} disabled={profile.reported?.includes(l.id)}>{profile.reported?.includes(l.id) ? 'You reported this listing' : 'Report this listing'}</button>}
      {profile && !isOwner && profile.role === 'hauler' && <SafetyActions block={{ listing_id: l.id }} name="this customer" />}
      <p className="dim xs">{DISCLAIMER}</p>
      <Modal open={reportOpen} onClose={() => setReportOpen(false)} title="Report this listing">
        <p className="dim sm">Tell us what is wrong. Three reports from different people take a listing down until we review it.</p>
        <label className="fl">Reason<select value={reason} onChange={(e) => setReason(e.target.value)}>
          <option value="prohibited">Hazardous, illegal or stolen items</option>
          <option value="scam">Looks like a scam or fake</option>
          <option value="wrong_info">The description or photos are wrong</option>
          <option value="other">Something else</option>
        </select></label>
        <textarea className="offer-note" maxLength={500} value={reportNote} onChange={(e) => setReportNote(e.target.value)} placeholder="What did you see? (optional)" aria-label="Details" />
        {reportErr && <div className="err" role="alert">{reportErr}</div>}
        <div className="row gap"><button className="btn" onClick={() => { const r = reportListing(l.id, reason, reportNote); if (!r.ok) setReportErr(r.error ?? ''); else if (r.done) { setReportErr(''); void r.done.then((ok) => { if (ok) setReportOpen(false) }) } else setReportOpen(false) }}>Send report</button><button className="btn ghost" onClick={() => setReportOpen(false)}>Cancel</button></div>
      </Modal>
      <Modal open={buy} onClose={() => setBuy(false)} title="Claim this job?">
        <p>You're locking in <b>{l.title}</b> for <b>{money(l.getItNow)}</b> right now. The auction ends and the customer is notified.</p>
        <div className="row gap"><button className="btn" onClick={confirmBuy}>Claim for {money(l.getItNow)}</button><button className="btn ghost" onClick={() => setBuy(false)}>Cancel</button></div>
      </Modal>
    </div>
  )
}
