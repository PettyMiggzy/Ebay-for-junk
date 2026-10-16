import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { customerNoShowOpen, fakePhone, noShowOpen, pickupLabel } from '../lib/data'
import { useApp } from '../lib/store'
import type { Listing } from '../lib/types'
import { money, placeName } from '../lib/util'
import { Modal } from './ui'
import { market, REMOTE } from '../lib/api'
import Icon from './Icon'

/** The other side's contact details. Connected mode asks the server (only the customer and the hired hauler get an answer); the demo shows a made-up number. */
function CallButton({ listingId, demoSeed }: { listingId: string; demoSeed: string }) {
  const [c, setC] = useState<{ phone: string | null; email: string | null } | null>(REMOTE ? null : { phone: fakePhone(demoSeed), email: null })
  useEffect(() => {
    if (!REMOTE) return
    let live = true
    market.contact(listingId).then((r) => live && setC({ phone: r.contact.phone || null, email: r.contact.email || null })).catch(() => live && setC({ phone: null, email: null }))
    return () => { live = false }
  }, [listingId])
  if (c === null) return <span className="dim sm">Loading contact…</span>
  if (!c.phone && !c.email) return <span className="dim sm">No contact details on file</span>
  return (
    <span className="row gap wrap contact">
      {c.phone && <a className="btn" href={telHref(c.phone)}><Icon n="phone" s={16} /> {c.phone}</a>}
      {c.email && <a className="btn ghost mail" href={`mailto:${c.email}`}>{c.email}</a>}
    </span>
  )
}
const telHref = (p: string) => `tel:${p.replace(/[^\d+]/g, '')}`

/** Phone prompt shown in place of a bid box until the hauler has a number on file. */
export function PhonePrompt({ who }: { who: 'customer' | 'hauler' }) {
  const { setPhone } = useApp()
  const [v, setV] = useState('')
  const [err, setErr] = useState('')
  return (
    <div className="stack">
      <label className="stencil xs">YOUR PHONE NUMBER</label>
      <input inputMode="tel" value={v} onChange={(e) => { setV(e.target.value); setErr('') }} placeholder="(555) 123-4567" aria-label="Your phone number" />
      <p className="dim sm">Shared only with the {who} after a job is hired, so you can set up the pickup. Never shown on a listing.</p>
      {err && <div className="err" role="alert">{err}</div>}
      <button className="btn" onClick={() => { const r = setPhone(v); if (!r.ok) setErr(r.error ?? '') }}>Save number</button>
    </div>
  )
}

function Rate({ l, onDone }: { l: Listing; onDone: () => void }) {
  const { completeJob } = useApp()
  const [stars, setStars] = useState(0)
  const [text, setText] = useState('')
  const [err, setErr] = useState('')
  return (
    <div className="stack">
      <div className="row gap" role="radiogroup" aria-label="Rating">
        {[1, 2, 3, 4, 5].map((n) => <button key={n} role="radio" aria-checked={stars === n} className={`chip ${stars >= n ? 'on' : ''}`} onClick={() => { setStars(n); setErr('') }} aria-label={`${n} star${n > 1 ? 's' : ''}`}>{n} ★</button>)}
      </div>
      <textarea className="offer-note" maxLength={500} value={text} onChange={(e) => setText(e.target.value)} placeholder="How did it go? (optional)" aria-label="Review" />
      {err && <div className="err" role="alert">{err}</div>}
      <div className="row gap"><button className="btn" onClick={() => { const r = completeJob(l.id, stars, text); if (!r.ok) setErr(stars ? r.error ?? '' : 'Pick a rating from 1 to 5'); else if (r.done) { setErr(''); void r.done.then((ok) => { if (ok) onDone() }) } else onDone() }}>Save rating</button><button className="btn ghost" onClick={onDone}>Not now</button></div>
    </div>
  )
}

/** Customer's view of a hired job: who, how to reach them, and what to do when the pickup is done or goes wrong. */
export function CustomerHiredPanel({ l }: { l: Listing }) {
  const { now, reportNoShow, answerAdjustment, contestNoShow } = useApp()
  const [rate, setRate] = useState(false)
  const [noShow, setNoShow] = useState(false)
  const [contest, setContest] = useState(false)
  const [contestNote, setContestNote] = useState('')
  const [err, setErr] = useState('')
  const w = l.winner
  if (!w) return null
  const st = w.status ?? 'hired'
  const canReport = noShowOpen(l.pickupOn, w.at, now)
  return (
    <section className="card hiredcard">
      <h3 className="stencil">{w.via === 'auto' ? 'Auto-hired' : 'Hired'}</h3>
      <div className="row between wrap"><div><Link to={`/hauler/${w.haulerId}`}><b>{w.haulerName}</b></Link><div className="dim sm">{money(w.amount)} · pickup {pickupLabel(l.pickupOn).toLowerCase()}</div></div>
        {st !== 'customer_no_show' && <CallButton listingId={l.id} demoSeed={w.haulerId} />}
      </div>
      {st === 'hired' && (
        <>
          <p className="dim sm">Contact your hauler to confirm the time. Contact details are shared only between you and your hauler.</p>
          <div className="row gap wrap">
            <button className="btn" onClick={() => setRate(true)}>Pickup done, rate hauler</button>
            <button className="btn ghost" disabled={!canReport} onClick={() => { setErr(''); setNoShow(true) }}>They did not show</button>
          </div>
          {!canReport && <p className="dim xs">You can report a no-show once the pickup day was at least 2 days ago{l.pickupOn ? '' : ' (48 hours after hiring when the job had no set day)'}.</p>}
        </>
      )}
      {w.originalAmount !== undefined && <div className="dim sm">Price changed from {money(w.originalAmount)} to {money(w.amount)} (you agreed).</div>}
      {l.adjustment?.status === 'pending' && st === 'hired' && (
        <div className="card quietcard warn">
          <b>{w.haulerName} asked for {money(l.adjustment.amount)} instead of {money(w.amount)}.</b>
          <span className="dim"> “{l.adjustment.note}” The price only changes if you say yes. If you say no, the hired price stands.</span>
          <div className="row gap wrap"><button className="btn" onClick={() => answerAdjustment(l.id, true)}>Accept {money(l.adjustment.amount)}</button><button className="btn ghost" onClick={() => answerAdjustment(l.id, false)}>No, keep {money(w.amount)}</button></div>
        </div>
      )}
      {l.adjustment?.status === 'declined' && st === 'hired' && <div className="dim sm">You declined the price change, so the hired price stands.</div>}
      {st === 'completed' && <div className="status ok">Done. You rated {w.rating} of 5{w.review ? `: “${w.review}”` : ''}</div>}
      {st === 'customer_no_show' && <div className="status bad">The hauler reported that nobody was there for this pickup. {REMOTE && <button type="button" className="linkish" onClick={() => { setErr(''); setContest(true) }}>That is not true</button>}</div>}
      <Modal open={contest} onClose={() => setContest(false)} title="Tell us what happened">
        <p>This goes to the Junk Junkies team. Nothing changes until a person has looked at it, and we may email you.</p>
        <label className="stack"><span className="dim sm">What happened (optional)</span><textarea value={contestNote} maxLength={500} rows={4} onChange={(e) => setContestNote(e.target.value)} /></label>
        {err && <div className="err" role="alert">{err}</div>}
        <div className="row gap"><button className="btn" onClick={() => { const r = contestNoShow(l.id, contestNote); if (!r.ok) setErr(r.error ?? ''); else if (r.done) { setErr(''); void r.done.then((ok) => { if (ok) setContest(false) }) } else setContest(false) }}>Send</button><button className="btn ghost" onClick={() => setContest(false)}>Close</button></div>
      </Modal>
      <Modal open={rate} onClose={() => setRate(false)} title="Rate your hauler"><Rate l={l} onDone={() => setRate(false)} /></Modal>
      <Modal open={noShow} onClose={() => setNoShow(false)} title="Report a no-show?">
        <p>Your job opens again for 24 hours. The other bids are still there, so you can hire the next hauler right away. {w.haulerName} gets a strike and cannot bid on this job again.</p>
        {err && <div className="err" role="alert">{err}</div>}
        <div className="row gap"><button className="btn" onClick={() => { const r = reportNoShow(l.id); if (r.ok) setNoShow(false); else setErr(r.error ?? '') }}>Report no-show</button><button className="btn ghost" onClick={() => setNoShow(false)}>Cancel</button></div>
      </Modal>
    </section>
  )
}

/** Hauler's view when they won: who the customer is, how to reach them, and the way out. */
export function HaulerHiredPanel({ l }: { l: Listing }) {
  const { now, haulerCancel, reportCustomerNoShow, requestAdjustment } = useApp()
  const [cancel, setCancel] = useState(false)
  const [adj, setAdj] = useState(false)
  const [adjAmt, setAdjAmt] = useState('')
  const [adjNote, setAdjNote] = useState('')
  const [err, setErr] = useState('')
  const w = l.winner
  if (!w) return null
  const st = w.status ?? 'hired'
  const canReport = customerNoShowOpen(l.pickupOn, w.at, now)
  return (
    <div className="stack">
      <h3 className="stencil">You're hired</h3>
      <div className="row between wrap"><div><b>{l.ownerName}</b><div className="dim sm">{money(w.amount)} · pickup {pickupLabel(l.pickupOn).toLowerCase()} · {placeName(l, ', ')}</div></div>
        {st !== 'customer_no_show' && <CallButton listingId={l.id} demoSeed={l.ownerId} />}
      </div>
      {st === 'hired' && (
        <>
          <p className="dim sm">Contact the customer to confirm the time. Contact details are shared only between you and the customer.</p>
          <div className="row gap wrap">
            <button className="btn ghost" disabled={!canReport} onClick={() => { const r = reportCustomerNoShow(l.id); if (!r.ok) setErr(r.error ?? '') }}>Customer was not there</button>
            <button className="btn ghost" onClick={() => { setErr(''); setCancel(true) }}>I can't do this job</button>
          </div>
          {!canReport && <p className="dim xs">You can report that the customer was not there once the pickup day was at least 2 days ago{l.pickupOn ? '' : ' (48 hours after hiring when the job had no set day)'}.</p>}
          {err && <div className="err" role="alert">{err}</div>}
          {w.originalAmount !== undefined && <div className="dim sm">Price changed from {money(w.originalAmount)} to {money(w.amount)} (the customer agreed).</div>}
          {!l.adjustment ? (
            !adj ? <button type="button" className="link" onClick={() => setAdj(true)}>Pile bigger than described? Ask for a new price</button> : (
              <div className="stack">
                <p className="dim sm">The price only changes if the customer says yes. You can ask once, for up to double the hired price.</p>
                <div className="money"><span>$</span><input inputMode="numeric" value={adjAmt} onChange={(e) => { setAdjAmt(e.target.value.replace(/\D/g, '')); setErr('') }} placeholder={String(w.amount + 25)} aria-label="New price" /></div>
                <textarea className="offer-note" maxLength={500} value={adjNote} onChange={(e) => setAdjNote(e.target.value)} placeholder="What is different from the photos or description?" aria-label="Reason" />
                <div className="row gap"><button type="button" className="btn" onClick={() => { const r = requestAdjustment(l.id, Number(adjAmt), adjNote); if (!r.ok) setErr(r.error ?? ''); else if (r.done) { setErr(''); void r.done.then((ok) => { if (ok) setAdj(false) }) } else setAdj(false) }}>Send to customer</button><button type="button" className="btn ghost" onClick={() => setAdj(false)}>Cancel</button></div>
              </div>
            )
          ) : (
            <div className={`status ${l.adjustment.status === 'declined' ? 'bad' : 'ok'}`}>
              {l.adjustment.status === 'pending' && `You asked for ${money(l.adjustment.amount)}. Waiting for the customer.`}
              {l.adjustment.status === 'accepted' && `The customer agreed to ${money(l.adjustment.amount)}.`}
              {l.adjustment.status === 'declined' && `The customer said no. Do the job at ${money(w.amount)}, or drop it with no strike.`}
            </div>
          )}
        </>
      )}
      {st === 'completed' && <div className="status ok">Completed. The customer rated you {w.rating} of 5{w.review ? `: “${w.review}”` : ''}</div>}
      {st === 'customer_no_show' && <div className="status bad">You reported that the customer was not there.</div>}
      <Modal open={cancel} onClose={() => setCancel(false)} title="Drop this job?">
        <p>The job opens again for other haulers and you cannot bid on it again. Dropping it the day before the pickup day or later counts as a strike (for a job with no set day, more than 2 hours after you were hired). Your fourth free drop within 30 days also counts as a strike. Three strikes suspend your account.</p>
        <div className="row gap"><button className="btn" onClick={() => { const r = haulerCancel(l.id); if (r.ok) setCancel(false); else setErr(r.error ?? '') }}>Drop job</button><button className="btn ghost" onClick={() => setCancel(false)}>Keep it</button></div>
      </Modal>
    </div>
  )
}
