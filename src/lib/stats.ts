import type { Listing, Profile } from './types'
import { FAKE_HAULERS } from './data'

const BASE = { won: 6, earned: 740, closed: 16, rating: 4.7, reviews: 142, weekBids: 22, weekWon: 9 }

export function hauleStats(listings: Listing[], p: Profile, now: number) {
  const mine = listings.filter((l) => l.bids.some((b) => b.haulerId === p.id))
  const active = mine.filter((l) => l.status === 'open')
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
    winRate: Math.round((won / closed) * 100),
    rating: BASE.rating, reviews: BASE.reviews,
    weekBids: BASE.weekBids + weekBids, weekWon: BASE.weekWon + weekWins,
    avg: Math.round(earned / won),
  }
}

export function leaderboard(listings: Listing[], p: Profile, now: number) {
  const s = hauleStats(listings, p, now)
  const rows = [...FAKE_HAULERS.map((h) => ({ id: h.id, name: h.name, won: h.wins })), { id: p.id, name: p.name, won: s.won }]
  rows.sort((a, b) => b.won - a.won)
  return rows.map((r, i) => ({ ...r, rank: i + 1 }))
}

export function dayOf(ms: number) {
  const d = new Date(ms)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

export function scheduledFor(l: Listing) {
  const base = dayOf(l.winner?.at ?? Date.now())
  let h = 0
  for (const c of l.id) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return base + (1 + (h % 5)) * 86400000
}
