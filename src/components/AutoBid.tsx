import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ApiFail, market, type ServerAutoBid } from '../lib/api'
import { LAUNCH_FREE, IS_NATIVE_APP } from '../lib/launch'
import { money } from '../lib/util'
import { useApp } from '../lib/store'

/**
 * "Bid for me": the hauler picks the lowest price they would haul this job for, and the site keeps them in the lead
 * with ordinary bids (each one beats the low by the usual 2% / $5) until the price would go under that number.
 * Free during the launch, a Pro feature after it.
 */
export default function AutoBid({ listingId, next, bidCount }: { listingId: string; next: number; bidCount: number }) {
  const { profile, refresh } = useApp()
  const [mine, setMine] = useState<ServerAutoBid | null>(null)
  const [open, setOpen] = useState(false)
  const [floor, setFloor] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const allowed = LAUNCH_FREE || profile?.tier === 'pro' || profile?.tier === 'crew'

  const load = useCallback(() => {
    market.autoBids().then((r) => setMine(r.autobids.find((a) => a.listing_id === listingId) ?? null)).catch(() => setMine(null))
  }, [listingId])
  // reload when a new bid lands (an auto-bid may have just answered it)
  useEffect(() => { if (allowed) load() }, [load, allowed, bidCount])

  if (!profile || profile.guest) return null
  if (!allowed) return IS_NATIVE_APP ? null : <Link className="link" to="/pricing">Auto-bid (bid for me down to my lowest price) is a Pro feature</Link>

  const save = async () => {
    const n = Number(floor)
    if (!Number.isFinite(n) || n < 1 || n > 5000) { setErr('Enter the lowest price you would haul this for, between $1 and $5,000.'); return }
    setBusy(true)
    try {
      await market.setAutoBid(listingId, n)
      setOpen(false); setErr('')
      await refresh()
      load()
    } catch (e) {
      setErr(e instanceof ApiFail ? e.message : 'Something went wrong. Try again.')
    } finally { setBusy(false) }
  }
  const stop = async () => {
    setBusy(true)
    try { await market.clearAutoBid(listingId); await refresh(); load() } catch { setErr('Something went wrong. Try again.') } finally { setBusy(false) }
  }

  return (
    <div className="offerbox" aria-live="polite">
      {mine?.active && !open && (
        <div className="stack">
          <div className="status ok">Auto-bid is on. We keep you in the lead down to {money(mine.floor_cents / 100)}.</div>
          <div className="row gap"><button type="button" className="btn ghost" disabled={busy} onClick={() => { setFloor(String(mine.floor_cents / 100)); setOpen(true) }}>Change price</button><button type="button" className="btn ghost" disabled={busy} onClick={stop}>Turn off</button></div>
        </div>
      )}
      {mine && !mine.active && !open && <div className="status bad">Auto-bid stopped{mine.note ? ` (${mine.note.replace(/_/g, ' ')})` : ''}. Place a bid yourself or set it again.</div>}
      {(!mine || !mine.active) && !open && <button type="button" className="link" onClick={() => { setFloor(''); setOpen(true) }}>Bid for me down to my lowest price (auto-bid)</button>}
      {open && (
        <div className="stack">
          <p className="dim sm">Pick the lowest price you would haul this job for. When someone bids lower, we bid for you, each time just under theirs, and we stop before your price. Nothing is ever below it. Hired price is locked, so choose a price you are happy with.</p>
          <div className="money"><span>$</span><input inputMode="numeric" value={floor} onChange={(e) => { setFloor(e.target.value.replace(/\D/g, '')); setErr('') }} placeholder={String(Math.max(1, Math.floor(next * 0.8)))} aria-label="Lowest price for auto-bid" /></div>
          <div className="dim xs">The next bid on this job is {money(next)} or less.</div>
          {err && <div className="err" role="alert">{err}</div>}
          <div className="row gap"><button type="button" className="btn" disabled={busy} onClick={save}>Turn on auto-bid</button><button type="button" className="btn ghost" onClick={() => setOpen(false)}>Cancel</button></div>
        </div>
      )}
      {err && !open && <div className="err" role="alert">{err}</div>}
    </div>
  )
}
