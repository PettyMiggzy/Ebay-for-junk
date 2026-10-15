import type { Listing, Profile } from './types'
import { FAKE_HAULERS } from './data'
import { DEMO } from './demo'

// sample history so a demo account looks lived-in; real accounts start at zero
const BASE = DEMO ? { won: 6, earned: 740, closed: 16, rating: 4.7, reviews: 142, weekBids: 22, weekWon: 9 } : { won: 0, earned: 0, closed: 0, rating: 0, reviews: 0, weekBids: 0, weekWon: 0 }

export function hauleStats(listings: Listing[], p: Profile, now: number) {
  const mine = listings.filter((l) => l.bids.some((b) => b.haulerId === p.id))
  const active = mine.filter((l) => l.status === 'open' || l.status === 'choosing')
  const wins = listings.filter((l) => l.winner?.haulerId === p.id)
  const losses = mine.filter((l) => l.status !== 'open' && l.winner && l.winner.haulerId !== p.id)
  const won = BASE.won + wins.length
  const earned = BASE.earned + wins.reduce((s, l) => s + (l.winner?.amount ?? 0), 0)
  const closed = BASE.closed + wins.length + losses.length
  const week = now - 7 * 86400000
  const weekBids = mine.reduce((n, l) => n + l.bids.filter((b) => b.haulerId === p.id && b.at > week).length, 0)
  const weekWins = wins.filter((l) => (l.winner?.at ?? 0) > week).length
  return {
    active, wins, won, earned, closed,
    winRate: closed ? Math.round((won / closed) * 100) : 0,
    rating: p.reviewCount !== undefined ? p.rating ?? 0 : BASE.rating, reviews: p.reviewCount !== undefined ? p.reviewCount : BASE.reviews,
    weekBids: BASE.weekBids + weekBids, weekWon: BASE.weekWon + weekWins,
    avg: won ? Math.round(earned / won) : 0,
  }
}

export function leaderboard(listings: Listing[], p: Profile, now: number) {
  const s = hauleStats(listings, p, now)
  const rows = [...(DEMO ? FAKE_HAULERS : []).map((h) => ({ id: h.id, name: h.name, won: h.wins })), { id: p.id, name: p.name, won: s.won }]
  rows.sort((a, b) => b.won - a.won)
  return rows.map((r, i) => ({ ...r, rank: i + 1 }))
}

export function dayOf(ms: number) {
  const d = new Date(ms)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

/** Start of the customer's pickup day for a won job, or null when the customer said any day. */
export function scheduledFor(l: Listing): number | null {
  return l.pickupOn ? new Date(l.pickupOn + 'T00:00:00').getTime() : null
}
