import { useEffect, useRef, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { Listing, Tier } from '../lib/types'
import { TIERS, EARLY_MS } from '../lib/data'
import { currentPrice, earlyLeft, isEarly, useApp } from '../lib/store'
import { dur, money } from '../lib/util'
import Icon from './Icon'

export const Stripe = () => <div className="stripe" aria-hidden="true" />

export function TierBadge({ tier }: { tier: Tier }) {
  if (tier === 'free') return <span className="badge b-free">LOOKIE-LOO</span>
  return <span className={`badge b-${tier}`}>{TIERS[tier].name.toUpperCase()}</span>
}

export function Stars({ v, n }: { v: number; n?: number }) {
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
  useEffect(() => {
    if (!open) return
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', k)
    ref.current?.focus()
    return () => window.removeEventListener('keydown', k)
  }, [open, onClose])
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
        {early && <span className="ribbon"><Icon n="bolt" s={14} /> EARLY ACCESS</span>}
        {l.commercial && <span className="ribbon biz">COMMERCIAL{l.commercial.recurring !== 'One-time' ? ` · ${l.commercial.recurring.toUpperCase()}` : ''}</span>}
      </Link>
      <div className="card-b">
        <div className="row between wrap">
          <span className="pill"><Icon n="pin" s={14} /> {l.area} {l.city}, {l.region} · {Math.round(distance(l))} mi</span>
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
              <Link className="btn ghost" to={g.cta === 'pricing' ? '/pricing' : `/job/${l.id}`}><Icon n="lock" s={16} /> {g.cta === 'pricing' ? 'Subscribe to bid' : 'View'}</Link>
            )}
          </div>
        )}
      </div>
    </article>
  )
}

export { EARLY_MS }
