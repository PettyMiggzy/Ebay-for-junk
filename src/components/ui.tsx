import { useEffect, useRef, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { Listing, Tier } from '../lib/types'
import { TIERS, EARLY_MS, dayStr, pickupLabel } from '../lib/data'
import { currentPrice, earlyLeft, isEarly, useApp } from '../lib/store'
import { dur, money, placeName } from '../lib/util'
import Icon from './Icon'
import { IS_NATIVE_APP, LAUNCH_FREE, subsStartLabel } from '../lib/launch'

export const Stripe = () => <div className="stripe" aria-hidden="true" />

export function TierBadge({ tier }: { tier: Tier }) {
  if (tier === 'free') return LAUNCH_FREE ? <span className="badge b-hauler">FOUNDING HAULER</span> : <span className="badge b-free">LOOKIE-LOO</span>
  return <span className={`badge b-${tier}`}>{TIERS[tier].name.toUpperCase()}</span>
}

/** Shown only when the owner has checked this hauler's license and insurance papers by hand. */
export function VerifiedBadge({ long }: { long?: boolean }) {
  return <span className="badge b-verified" title="Junk Junkies checked this hauler's license and insurance papers">{long ? '✓ PAPERS CHECKED BY JUNK JUNKIES' : '✓ VERIFIED'}</span>
}

/** Rated 4.8 or better over at least 10 reviews. The server decides; this only shows it. */
export function TopRatedBadge() {
  return <span className="badge b-top" title="4.8 stars or better over at least 10 reviews">★ TOP RATED</span>
}

export function Stars({ v, n }: { v: number; n?: number }) {
  if (!v && !n) return <span className="stars dim">New</span>   // no reviews yet: do not show a scary 0.0
  return (
    <span className="stars" aria-label={`${v} stars`}>
      <Icon n="star" s={14} c="var(--g)" /> {v.toFixed(1)}
      {n !== undefined && <span className="dim"> ({n})</span>}
    </span>
  )
}

export function Countdown({ to, label }: { to: number; label?: string }) {
  const { now } = useApp()
  const left = to - now
  return (
    <span className={`cd ${left < 3600000 ? 'hot' : ''}`}>
      <Icon n="clock" s={16} /> {label && <span className="dim">{label} </span>}
      <b>{dur(left)}</b>
    </span>
  )
}

export function Modal({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  // Callers pass inline onClose functions and the page re-renders every second, so keep onClose in a ref:
  // otherwise the effect re-ran each second and stole focus from the field being typed in.
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    if (!open) return
    const k = (e: KeyboardEvent) => e.key === 'Escape' && closeRef.current()
    window.addEventListener('keydown', k)
    ref.current?.focus()
    return () => window.removeEventListener('keydown', k)
  }, [open])
  if (!open) return null
  return (
    <div className="scrim" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref} onClick={(e) => e.stopPropagation()}>
        <div className="row between">
          <h3 className="stencil">{title}</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><Icon n="x" /></button>
        </div>
        {children}
      </div>
    </div>
  )
}

export function Locked({ title, need, note }: { title: string; need: Tier; note?: string }) {
  if (IS_NATIVE_APP) return null   // the apps never point at plans
  return (
    <Link to="/pricing" className="locked">
      <Icon n="lock" s={22} />
      <div>
        <b className="stencil">{title}</b>
        <div className="dim sm">{note ?? `Unlock with ${TIERS[need].name}`}</div>
      </div>
      <span className="chip">{TIERS[need].name}</span>
    </Link>
  )
}

export function Ring({ pct, label }: { pct: number; label: string }) {
  const r = 46
  const c = 2 * Math.PI * r
  return (
    <svg viewBox="0 0 120 120" className="ring" role="img" aria-label={`${label} ${pct}%`}>
      <circle cx="60" cy="60" r={r} fill="none" stroke="#1d1d1d" strokeWidth="12" />
      <circle cx="60" cy="60" r={r} fill="none" stroke="var(--g)" strokeWidth="12" strokeLinecap="round" strokeDasharray={`${(c * pct) / 100} ${c}`} transform="rotate(-90 60 60)" />
      <text x="60" y="68" textAnchor="middle" className="ring-t">{pct}%</text>
    </svg>
  )
}

export function ListingCard({ l }: { l: Listing }) {
  const { now, distance, profile, gate } = useApp()
  const low = l.bids.length ? currentPrice(l) : null
  const early = isEarly(l, now)
  const g = gate(l, now)
  const locked = early && profile && profile.tier !== 'pro' && profile.tier !== 'crew'
  return (
    <article className={`card listing ${locked ? 'is-locked' : ''}`}>
      <Link to={`/job/${l.id}`} className="photo">
        <img src={l.photos[0]} alt={l.title} loading="lazy" />
        <div className="ptags"><Badges l={l} /></div>
        <WatchButton id={l.id} className="on-photo" />
      </Link>
      <div className="card-b">
        <div className="row between wrap">
          <span className="pill"><Icon n="pin" s={14} /> {placeName(l)}, {l.region} · {Math.round(distance(l))} mi</span>
          <Countdown to={l.endsAt} />
        </div>
        <Link to={`/job/${l.id}`}><h3 className="ltitle">{l.title}</h3></Link>
        {locked ? (
          <div className="dim sm">Opens to everyone in {dur(earlyLeft(l, now))}. Pro and Crew bid first.</div>
        ) : (
          <div className="row between end">
            <div>
              <div className="dim xs stencil">{low === null ? 'NO BIDS YET' : 'LOW BID'}</div>
              <div className="big">{money(low ?? l.getItNow)}<span className="dim sm"> · {l.bids.length} bid{l.bids.length === 1 ? '' : 's'}</span></div>
            </div>
            {g.ok ? (
              l.bids.length === 0 ? <Link className="btn" to={`/job/${l.id}?buy=1`}>Get It Now {money(l.getItNow)}</Link> : <Link className="btn" to={`/job/${l.id}`}>Place a bid</Link>
            ) : (
              <Link className="btn ghost" to={g.cta === 'pricing' && !IS_NATIVE_APP ? '/pricing' : `/job/${l.id}`}><Icon n="lock" s={16} /> {g.cta === 'pricing' && !IS_NATIVE_APP ? 'Subscribe to bid' : 'View'}</Link>
            )}
          </div>
        )}
      </div>
    </article>
  )
}

export const isNew = (l: Listing, now: number) => now - l.createdAt < 3 * 3600000
export const thumbOf = (l: Listing) => l.photos[0].replace('/photos/', '/photos/t/')

export function WatchButton({ id, className = '' }: { id: string; className?: string }) {
  const { profile, toggleWatch } = useApp()
  const on = !!profile?.watching.includes(id)
  return (
    <button className={`watch ${on ? 'on' : ''} ${className}`} aria-pressed={on} aria-label={on ? 'Remove from watchlist' : 'Add to watchlist'} onClick={(e) => { e.preventDefault(); e.stopPropagation(); toggleWatch(id) }}>
      <Icon n="heart" s={20} />
    </button>
  )
}

function useCard(l: Listing) {
  const { now, distance, profile, gate } = useApp()
  const early = isEarly(l, now)
  const locked = !!(early && profile && profile.tier !== 'pro' && profile.tier !== 'crew')
  const low = l.bids.length ? currentPrice(l) : null
  const g = gate(l, now)
  const ending = l.endsAt - now < 3600000
  return { now, mi: Math.round(distance(l)), early, locked, low, g, ending }
}

const pickupSoon = (iso: string) => iso === dayStr(0) || iso === dayStr(1)

function Badges({ l }: { l: Listing }) {
  const c = useCard(l)
  return (
    <>
      {isNew(l, c.now) && <span className="tag tg-new">NEW</span>}
      {c.early && <span className="tag tg-early"><Icon n="bolt" s={11} /> EARLY</span>}
      {c.ending && <span className="tag tg-end">ENDING SOON</span>}
      {l.commercial && <span className="tag tg-biz">COMMERCIAL</span>}
      {l.pickupOn && pickupSoon(l.pickupOn) && <span className="tag tg-pick">PICKUP {pickupLabel(l.pickupOn).toUpperCase()}</span>}
      {l.autoAccept !== undefined && l.status === 'open' && <span className="tag tg-auto"><Icon n="bolt" s={11} /> INSTANT HIRE {money(l.autoAccept)}</span>}
    </>
  )
}

/** eBay-style list row: thumbnail left, details right. */
export function ListingRow({ l }: { l: Listing }) {
  const c = useCard(l)
  return (
    <article className={`rowc ${c.locked ? 'is-locked' : ''}`}>
      <Link to={`/job/${l.id}`} className="rthumb"><img src={thumbOf(l)} alt={l.title} loading="lazy" width="110" height="110" /></Link>
      <div className="rbody">
        <div className="row between gap"><Link to={`/job/${l.id}`} className="rtitle">{l.title}</Link><WatchButton id={l.id} /></div>
        <div className="row wrap gap2"><Badges l={l} /></div>
        {c.locked ? (
          <div className="dim sm">Public in {dur(earlyLeft(l, c.now))}. Pro and Crew bid first.</div>
        ) : (
          <div className="rprice"><b className="big num">{money(c.low ?? l.getItNow)}</b><span className="dim sm"> {c.low === null ? 'start' : 'low bid'} · {l.bids.length} bid{l.bids.length === 1 ? '' : 's'}</span></div>
        )}
        <div className="row between gap wrap">
          <span className="dim xs"><Icon n="pin" s={12} /> {placeName(l)}, {l.region} · {c.mi} mi</span>
          <Countdown to={l.endsAt} />
        </div>
        {!c.locked && (c.g.ok ? (
          l.bids.length === 0 ? <Link className="btn sm-b" to={`/job/${l.id}?buy=1`}>Get It Now {money(l.getItNow)}</Link> : <Link className="btn sm-b" to={`/job/${l.id}`}>Place a bid</Link>
        ) : (
          <Link className="btn ghost sm-b" to={c.g.cta === 'pricing' && !IS_NATIVE_APP ? '/pricing' : `/job/${l.id}`}><Icon n="lock" s={14} /> {c.g.cta === 'pricing' && !IS_NATIVE_APP ? 'Subscribe to bid' : 'View'}</Link>
        ))}
      </div>
    </article>
  )
}

/** Small card for the horizontal "Just posted" and "Ending soon" rows. */
export function CompactCard({ l }: { l: Listing }) {
  const c = useCard(l)
  return (
    <Link to={`/job/${l.id}`} className={`cc ${c.locked ? 'is-locked' : ''}`}>
      <div className="cc-p"><img src={thumbOf(l)} alt="" loading="lazy" width="160" height="160" /><div className="cc-t"><Badges l={l} /></div></div>
      <div className="cc-title">{l.title}</div>
      <div className="row between"><b className="num cc-price">{c.locked ? 'Early' : money(c.low ?? l.getItNow)}</b><Countdown to={l.endsAt} /></div>
    </Link>
  )
}

export { EARLY_MS }

/** Shown to haulers during the free launch so nobody is surprised when paid plans begin. */
export function LaunchNote() {
  if (!LAUNCH_FREE || IS_NATIVE_APP) return null   // nothing about plans or prices inside the phone apps (the app stores sell on their own terms)
  return (
    <div className="card launchnote" role="note">
      <b>Free while we launch.</b> Bidding and email alerts cost nothing right now. Paid plans start on {subsStartLabel()}. We will email you before anything changes.
    </div>
  )
}

/** Share a job. Phones open their share sheet (Messages, Facebook, WhatsApp...); other browsers copy the link. */
export function ShareButton({ l, label = 'Share this job' }: { l: Listing; label?: string }) {
  const { toast } = useApp()
  const share = async () => {
    const url = `${location.origin}/job/${l.id}`
    const text = `${l.title} in ${l.city}, ${l.region}. Haulers are bidding on Junk Junkies.`
    try {
      if (navigator.share) {
        await navigator.share({ title: l.title, text, url })
        return
      }
    } catch (e) {
      if ((e as Error).name === 'AbortError') return // they closed the share sheet
    }
    try {
      await navigator.clipboard.writeText(url)
      toast('Link copied. Paste it anywhere.', 'ok')
    } catch {
      toast(url, 'info') // clipboard blocked: show the link so it can be copied by hand
    }
  }
  return <button type="button" className="btn ghost" onClick={share}><Icon n="share" s={16} /> {label}</button>
}
