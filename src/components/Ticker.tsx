import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { DEMO, DEMO_TICKER } from '../lib/demo'
import { currentPrice, useApp } from '../lib/store'
import { money } from '../lib/util'
import type { Listing } from '../lib/types'

interface Item { id: string; node: ReactNode; to?: string }

/** Live activity pulled from the auction state (plus sample lines in demo mode). Rebuilt every 2 minutes so the scroll never jumps. */
function build(listings: Listing[]): Item[] {
  const now = Date.now()
  const out: { at: number; item: Item }[] = []
  for (const l of listings) {
    const where = `${l.city}, ${l.region}`
    if (l.status === 'open' && now - l.createdAt < 6 * 3600000 && l.bids.length === 0) {
      out.push({ at: l.createdAt, item: { id: `n${l.id}`, to: `/job/${l.id}`, node: <><b className="tk-tag new">NEW</b> {l.title} <span className="tk-dim">· {where} · Get It Now</span> <b className="tk-amt">{money(l.getItNow)}</b></> } })
    }
    const last = l.bids.length ? l.bids.reduce((a, b) => (b.at > a.at ? b : a)) : null
    if (l.status === 'open' && last) {
      out.push({ at: last.at, item: { id: `b${l.id}`, to: `/job/${l.id}`, node: <><b className="tk-tag bid">BID</b> {last.haulerName} <span className="tk-dim">on</span> {l.title} <span className="tk-dim">· {where} · low</span> <b className="tk-amt">{money(currentPrice(l))}</b></> } })
    }
    if (l.winner) {
      out.push({ at: l.winner.at, item: { id: `w${l.id}`, node: <><b className="tk-tag won">WON</b> {l.winner.haulerName} <span className="tk-dim">took</span> {l.title} <span className="tk-dim">· {where}</span> <b className="tk-amt">{money(l.winner.amount)}</b></> } })
    }
  }
  const real = out.sort((a, b) => b.at - a.at).slice(0, 14).map((o) => o.item)
  if (!DEMO) return real
  const extras: Item[] = DEMO_TICKER.map((t, i) => ({ id: `d${i}`, node: <><b className="tk-tag hot">HOT</b> {t}</> }))
  // weave the sample lines between the live ones
  return real.flatMap((r, i) => (extras[i] && i % 2 === 1 ? [r, extras[i]] : [r])).concat(extras.slice(Math.ceil(real.length / 2)))
}

export default function Ticker() {
  const { state } = useApp()
  const ref = useRef(state.listings)
  ref.current = state.listings
  const [items, setItems] = useState(() => build(state.listings))
  useEffect(() => {
    const t = setInterval(() => setItems(build(ref.current)), 120000)
    return () => clearInterval(t)
  }, [])
  if (items.length < 3) return null
  const dur = Math.max(40, items.length * 7)
  const row = (hidden: boolean) =>
    items.map((it) => {
      const inner = <span className="tk-item">{it.node}</span>
      return it.to
        ? <Link key={it.id + hidden} to={it.to} className="tk-link" tabIndex={hidden ? -1 : undefined} aria-hidden={hidden || undefined}>{inner}</Link>
        : <span key={it.id + hidden} className="tk-link" aria-hidden={hidden || undefined}>{inner}</span>
    })
  return (
    <div className="ticker" role="region" aria-label="Live auction activity">
      <span className="tk-live" aria-hidden="true"><i /> LIVE</span>
      <div className="tk-view">
        <div className="tk-track" style={{ animationDuration: `${dur}s` }}>
          {row(false)}
          {row(true)}
        </div>
      </div>
    </div>
  )
}
