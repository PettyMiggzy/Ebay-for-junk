import type { HaulerPublic, Listing, Profile } from './types'
import { FAKE_HAULERS, metroById, tierRank } from './data'
import { hauleStats } from './stats'

export function buildDirectory(profile: Profile | null, listings: Listing[], now: number): HaulerPublic[] {
  const seeded: HaulerPublic[] = FAKE_HAULERS.map((h) => ({
    id: h.id, name: h.name, tier: h.tier, rating: h.rating, reviews: h.reviews, jobs: h.wins * 9 + 20, years: h.years,
    bio: h.bio, services: h.services, states: h.states, insured: h.insured, licensed: h.licensed, fleet: h.fleet,
    verified: h.insured && h.licensed,   // demo only: sample haulers with both papers show the badge
  }))
  if (profile && profile.role === 'hauler' && tierRank(profile.tier) >= tierRank('hauler')) {
    const s = hauleStats(listings, profile, now)
    const region = metroById(profile.metroId).region
    seeded.push({
      id: profile.id, name: profile.name, tier: profile.tier, rating: s.rating, reviews: s.reviews, jobs: s.won, years: 1,
      bio: profile.pub.bio || 'New on Junk Junkies. Fair prices and fast pickups.',
      services: profile.pub.services, states: profile.pub.states.length ? profile.pub.states : [region],
      insured: profile.pub.insured, licensed: profile.pub.licensed, fleet: profile.pub.fleet || 'Not listed',
    })
  }
  return seeded
}

export const initials = (n: string) => n.split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('')
