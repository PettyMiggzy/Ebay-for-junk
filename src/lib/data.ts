import type { Bid, Listing, Metro, Tier } from './types'
import { uid } from './util'

export const METROS: Metro[] = [
  { id: 'dal', city: 'Dallas', region: 'TX', country: 'US', lat: 32.7767, lng: -96.797 },
  { id: 'hou', city: 'Houston', region: 'TX', country: 'US', lat: 29.7604, lng: -95.3698 },
  { id: 'aus', city: 'Austin', region: 'TX', country: 'US', lat: 30.2672, lng: -97.7431 },
  { id: 'atl', city: 'Atlanta', region: 'GA', country: 'US', lat: 33.749, lng: -84.388 },
  { id: 'chi', city: 'Chicago', region: 'IL', country: 'US', lat: 41.8781, lng: -87.6298 },
  { id: 'den', city: 'Denver', region: 'CO', country: 'US', lat: 39.7392, lng: -104.9903 },
  { id: 'phx', city: 'Phoenix', region: 'AZ', country: 'US', lat: 33.4484, lng: -112.074 },
  { id: 'ind', city: 'Indianapolis', region: 'IN', country: 'US', lat: 39.7684, lng: -86.1581 },
  { id: 'lax', city: 'Los Angeles', region: 'CA', country: 'US', lat: 34.0522, lng: -118.2437 },
  { id: 'nyc', city: 'New York', region: 'NY', country: 'US', lat: 40.7128, lng: -74.006 },
  { id: 'tor', city: 'Toronto', region: 'ON', country: 'CA', lat: 43.6532, lng: -79.3832 },
  { id: 'cal', city: 'Calgary', region: 'AB', country: 'CA', lat: 51.0447, lng: -114.0719 },
  { id: 'van', city: 'Vancouver', region: 'BC', country: 'CA', lat: 49.2827, lng: -123.1207 },
  { id: 'mtl', city: 'Montreal', region: 'QC', country: 'CA', lat: 45.5017, lng: -73.5673 },
]
export const metroById = (id: string) => METROS.find((m) => m.id === id) ?? METROS[0]

export const TIER_ORDER: Tier[] = ['free', 'hauler', 'pro', 'crew']
export const tierRank = (t: Tier) => TIER_ORDER.indexOf(t)

export const TIERS: Record<Tier, { name: string; price: number; radius: number; blurb: string }> = {
  free: { name: 'Lookie-Loo', price: 0, radius: 10, blurb: 'Window shop the jobs' },
  hauler: { name: 'Hauler', price: 9.99, radius: 25, blurb: 'Bid and win jobs' },
  pro: { name: 'Pro', price: 19.99, radius: 100, blurb: 'Email alerts, early access, bigger range' },
  crew: { name: 'Crew', price: 39.99, radius: 150, blurb: 'Run a team like dispatch' },
}

export const FEATURES: { label: string; min: Tier; detail?: Partial<Record<Tier, string>> }[] = [
  { label: 'Browse every open job', min: 'free' },
  { label: 'Live low bids and countdowns', min: 'free' },
  { label: 'Place bids and Get It Now', min: 'hauler' },
  { label: 'Win-rate dashboard and ratings', min: 'hauler' },
  { label: 'Service radius', min: 'free', detail: { free: '10 mi', hauler: '25 mi', pro: '100 mi', crew: '150 mi' } },
  { label: 'Email job alerts (opt in)', min: 'pro' },
  { label: '15-minute early access', min: 'pro' },
  { label: 'Weekly report card and Pro badge', min: 'pro' },
  { label: 'Text alerts: pick email, text or both', min: 'crew' },
  { label: 'Add crew members (up to 5)', min: 'crew' },
  { label: 'Your bids shown first', min: 'crew' },
  { label: 'Dispatch calendar and leaderboard', min: 'crew' },
]

export const CATEGORIES = ['Furniture', 'Appliances', 'Mattress', 'Yard waste', 'Construction', 'Garage cleanout', 'Electronics', 'Other']
export const SIZES = ['A few items', '1/4 truck', '1/2 truck', 'Full truck', 'Multiple loads']
export const ACCESS = ['Curbside', 'Driveway or garage', 'Inside, no stairs', 'Inside, stairs']

export const EARLY_MS = 15 * 60 * 1000

export const FAKE_HAULERS: { id: string; name: string; rating: number; tier: Tier; wins: number }[] = [
  { id: 'h1', name: 'Big Tex Hauling', rating: 4.8, tier: 'pro', wins: 14 },
  { id: 'h2', name: 'CleanSweep Crew', rating: 4.9, tier: 'crew', wins: 11 },
  { id: 'h3', name: 'Curb Kings', rating: 4.6, tier: 'hauler', wins: 9 },
  { id: 'h4', name: "Rusty's Junk Runs", rating: 4.4, tier: 'hauler', wins: 7 },
  { id: 'h5', name: 'NorthStar Haul', rating: 4.7, tier: 'pro', wins: 5 },
  { id: 'h6', name: 'Dump Dawgs', rating: 4.5, tier: 'hauler', wins: 4 },
  { id: 'h7', name: 'Lone Star Loaders', rating: 4.9, tier: 'pro', wins: 3 },
  { id: 'h8', name: 'Maple Leaf Haulers', rating: 4.8, tier: 'crew', wins: 2 },
]

interface Template { photo: string; title: string; desc: string; category: string; size: string; access: string; price: number }
export const TEMPLATES: Template[] = [
  { photo: 'couch-curb', title: 'Old couch at the curb', desc: 'Three-seat fabric couch, worn but intact. Already sitting at the curb, no stairs.', category: 'Furniture', size: 'A few items', access: 'Curbside', price: 150 },
  { photo: 'fridge-broken', title: 'Broken fridge in driveway', desc: 'Full-size fridge, door hanging, stopped working. Heavy. Doors can be removed.', category: 'Appliances', size: 'A few items', access: 'Driveway or garage', price: 120 },
  { photo: 'garage-boxes', title: 'Garage packed with boxes', desc: 'Two-car garage full of boxes, bins and old furniture. About a full truck. Happy to point out what goes.', category: 'Garage cleanout', size: 'Full truck', access: 'Driveway or garage', price: 480 },
  { photo: 'mattress-pile', title: 'Mattress, box spring and 2 chairs', desc: 'Queen mattress and box spring plus two kitchen chairs leaning on the side of the house.', category: 'Mattress', size: 'A few items', access: 'Driveway or garage', price: 140 },
  { photo: 'yard-debris', title: 'Fence panels and tree limbs', desc: 'Broken fence panels, lumber and a big pile of branches in the backyard. Gate is open.', category: 'Yard waste', size: '1/2 truck', access: 'Driveway or garage', price: 260 },
  { photo: 'construction-debris', title: 'Bathroom remodel debris', desc: 'Drywall scraps, broken tile and framing lumber. Bagged where possible. Heavy.', category: 'Construction', size: '1/2 truck', access: 'Driveway or garage', price: 340 },
  { photo: 'appliances', title: 'Washer, dryer and microwave', desc: 'Washer and dryer stacked by the driveway with a microwave on top. All disconnected.', category: 'Appliances', size: '1/4 truck', access: 'Curbside', price: 175 },
  { photo: 'shed-cleanout', title: 'Shed full of old tools and gear', desc: 'Backyard shed packed with old tools and equipment. No hazardous liquids. Easy walk-in.', category: 'Garage cleanout', size: '1/2 truck', access: 'Inside, no stairs', price: 220 },
]

function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const SIDES = ['North', 'South', 'East', 'West', 'Downtown', 'Midtown']
export const floorFor = (price: number) => Math.max(25, Math.round((price * 0.35) / 5) * 5)

export function makeListing(r: () => number, now: number, metro: Metro, opts: { earlyMinutes?: number; tpl?: number } = {}): Listing {
  const t = TEMPLATES[opts.tpl ?? Math.floor(r() * TEMPLATES.length)]
  const price = Math.round((t.price * (0.85 + r() * 0.35)) / 5) * 5
  const floor = floorFor(price)
  const createdAt = opts.earlyMinutes !== undefined ? now - opts.earlyMinutes * 60000 : now - (20 + r() * 1600) * 60000
  const endsAt = now + (2 + r() * 58) * 3600000
  const area = SIDES[Math.floor(r() * SIDES.length)]
  const jitter = () => (r() - 0.5) * 0.22
  const hauler = FAKE_HAULERS
  const bids: Bid[] = []
  const nb = opts.earlyMinutes !== undefined ? 0 : Math.floor(r() * 5)
  let amt = price
  for (let k = 0; k < nb; k++) {
    amt = Math.max(floor, Math.round((amt * (0.82 + r() * 0.1)) / 5) * 5)
    const h = hauler[Math.floor(r() * hauler.length)]
    bids.push({ id: uid(), haulerId: h.id, haulerName: h.name, rating: h.rating, tier: h.tier, amount: amt, at: createdAt + (k + 1) * (10 + r() * 90) * 60000 })
  }
  return {
    id: uid(), title: t.title, desc: t.desc, category: t.category, size: t.size, access: t.access,
    photos: [`/photos/${t.photo}.jpg`], area, city: metro.city, region: metro.region, country: metro.country,
    lat: metro.lat + jitter() * 0.5, lng: metro.lng + jitter() * 0.5,
    createdAt, endsAt, getItNow: price, floor, bids, status: 'open', ownerId: 'cust-' + uid(), ownerName: 'Neighbor',
  }
}

export function makeSeed(now: number): Listing[] {
  const r = rng(20261008)
  const out: Listing[] = []
  METROS.forEach((m) => {
    for (let i = 0; i < 5; i++) out.push(makeListing(r, now, m, { tpl: (i * 3 + m.lat * 7) % 8 | 0 }))
    out.push(makeListing(r, now, m, { earlyMinutes: 3 + r() * 9 }))
  })
  return out
}
