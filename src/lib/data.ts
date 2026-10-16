import type { Bid, DumpsterPage, Offer, Lead, Listing, Metro, Tier } from './types'
import { uid } from './util'
import { LAUNCH_FREE } from './launch'
import { PLACE_ROWS } from './places'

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
/** Every city or town people can pick (3,900+ across the US and Canada). The 14 above are the ones with their own landing pages. */
export const PLACES: Metro[] = PLACE_ROWS.map(([id, city, region, country, lat, lng]) => ({ id, city, region, country, lat, lng }))
const PLACE_BY_ID = new Map(PLACES.map((p) => [p.id, p]))
export const metroById = (id: string) => PLACE_BY_ID.get(id) ?? METROS.find((m) => m.id === id) ?? METROS[0]

/** Crew can work any state or province, so its radius is effectively unlimited. */
export const ANYWHERE = 3000
/** Every bid must beat the current low by at least 2% (minimum $5). Mirrors jj.place_bid in db/schema.sql. */
export const bidStep = (low: number) => Math.max(5, Math.ceil(low * 0.02))
export const maxNextBid = (low: number, floor: number) => Math.max(low - bidStep(low), floor)

/** Nobody hauls for less than this (the owner's rule). Mirrors the check in db/schema.sql. */
export const MIN_PRICE = 50
/** Most jobs one account can have open at once. Mirrors jj.create_listing (business accounts get 50). */
export const MAX_OPEN = 10
/** Local YYYY-MM-DD for today plus n days. */
export const dayStr = (n = 0) => {
  const d = new Date(); d.setDate(d.getDate() + n)   // calendar arithmetic: a day is not always 24 hours (daylight saving)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
export const pickupLabel = (iso?: string) => (!iso ? 'Any day' : iso === dayStr(0) ? 'Today' : iso === dayStr(1) ? 'Tomorrow' : new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }))
/** Sample phone for demo people. 555-0100 to 555-0199 is the range set aside for fiction, so these never ring a real person. */
export const fakePhone = (seed: string) => {
  let h = 0
  for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return `(214) 555-01${String(h % 100).padStart(2, '0')}`
}
export const MAX_STRIKES = 3
/** After an auction ends with bids, the customer has a quarter of the auction length to choose (30 minutes to 24 hours). Mirrors jj.close_expired. */
export const pickWindowMs = (createdAt: number, endsAt: number) => Math.min(24 * 3600000, Math.max(30 * 60000, (endsAt - createdAt) / 4))
/** No-show reports open once the pickup day was at least 2 days ago (so it is over in every time zone), or 48 hours after hiring when the customer said any day. Mirrors jj.report_no_show. */
export const noShowOpen = (pickupOn: string | undefined, hiredAt: number, now: number) => (pickupOn ? pickupOn < dayStr(-1) : now > hiredAt + 48 * 3600000)
/** Same timing for a hauler reporting a customer who was not there. Mirrors jj.report_customer_no_show. */
export const customerNoShowOpen = (pickupOn: string | undefined, hiredAt: number, now: number) => (pickupOn ? pickupOn < dayStr(-1) : now > hiredAt + 48 * 3600000)
/** A hauler cancelling the day before the pickup day or later gets a strike; earlier is free. Mirrors jj.hauler_cancel. */
export const lateCancel = (pickupOn: string | undefined, hiredAt: number, now: number) => (pickupOn ? pickupOn <= dayStr(1) : now > hiredAt + 2 * 3600000)
/** Offers: a hauler can ask for more than the customer's price, while there are no bids. Mirrors jj.make_offer / jj.raise_price. */
export const OFFER_MIN_OVER = 5
export const OFFER_MAX_MULT = 3
export const RAISE_MAX_MULT = 5

/**
 * Going rates. Full truck $650 and half truck $400 are the owner's baseline (16 ft trailer or truck).
 * Quarter ($250) is the middle of the $150-$350 range in published 2026 guides (Hire a Helper, Dropcurb, Calcpro, QuoteIQ).
 * A few items ($125) is the middle of QuoteIQ's $100-$175 small-load minimum.
 * Multiple loads is two full loads, the least that label can mean.
 */
const SIZE_BASE: Record<string, number> = { 'A few items': 125, '1/4 truck': 250, '1/2 truck': 400, 'Full truck': 650, 'Multiple loads': 1300 }
/** Stairs add roughly $40 on average ($20-$200 range) per one 2026 cost guide. No source was found for other access levels, so they add nothing. */
const STAIRS_ADD = 40
/** What a job like this usually costs to haul. A guide to warn customers whose price is too low for anyone to bid. */
export function suggestedPrice(size: string, _category: string, access: string) {
  return Math.round(((SIZE_BASE[size] ?? 400) + (access === 'Inside, stairs' ? STAIRS_ADD : 0)) / 5) * 5
}

/**
 * Items the dump or transfer station often charges extra for. The ranges are examples from published fee lists
 * (municipal transfer stations in NH, NY, ME, CT and a Georgia hauler's price list). Every dump sets its own fees.
 */
export const SPECIAL_ITEMS: { id: string; label: string; fee: string }[] = [
  { id: 'freon', label: 'Fridge, freezer or A/C unit', fee: 'dumps often charge about $5 to $30 each because the refrigerant has to be removed' },
  { id: 'tires', label: 'Tires', fee: 'often $2 to $50 each, more for truck tires or tires on rims' },
  { id: 'mattress', label: 'Mattress or box spring', fee: 'often $8 to $25 each' },
  { id: 'electronics', label: 'TV or other electronics', fee: 'often $10 to $25 each, a few places take them free' },
  { id: 'paint', label: 'Paint, chemicals or aerosol cans', fee: 'often $1 to $5 each, and many places refuse liquid paint' },
  { id: 'propane', label: 'Propane tank', fee: 'often $5 to $10 each' },
  { id: 'heavy', label: 'Concrete, dirt, brick, roofing or tile', fee: 'dumps charge by weight, about $30 to $120 per ton, so a small pile can cost a lot' },
  { id: 'bulky', label: 'Piano, hot tub or safe', fee: 'priced per item because of the weight' },
]
export const specialLabel = (id: string) => SPECIAL_ITEMS.find((x) => x.id === id)?.label ?? id

export type PriceVerdict = 'good' | 'low' | 'tooLow'
export const priceVerdict = (price: number, suggested: number): PriceVerdict => (price >= suggested * 0.85 ? 'good' : price >= suggested * 0.6 ? 'low' : 'tooLow')

export const TIER_ORDER: Tier[] = ['free', 'hauler', 'pro', 'crew']
/** Free launch: a free account bids like a Hauler. Everything else keeps its plan. Mirrors jj.effective_tier. */
export const effectiveTier = (t: Tier): Tier => (LAUNCH_FREE && t === 'free' ? 'hauler' : t)
export const tierRank = (t: Tier) => TIER_ORDER.indexOf(t)

export const TIERS: Record<Tier, { name: string; price: number; radius: number; blurb: string }> = {
  free: { name: 'Lookie-Loo', price: 0, radius: 10, blurb: 'Window shop the jobs' },
  hauler: { name: 'Hauler', price: 9.99, radius: 25, blurb: 'Bid and win jobs' },
  pro: { name: 'Pro', price: 19.99, radius: 100, blurb: 'Email alerts, early access, bigger range' },
  crew: { name: 'Crew', price: 39.99, radius: ANYWHERE, blurb: 'Run a team and get featured to businesses' },
}

/** launch: true means everyone gets it for free while the launch is free (see jj.launch_free in db/schema.sql). */
export const FEATURES: { label: string; min: Tier; launch?: boolean; detail?: Partial<Record<Tier, string>> }[] = [
  { label: 'Browse every open job', min: 'free' },
  { label: 'Live low bids and countdowns', min: 'free' },
  { label: 'Place bids and Get It Now', min: 'hauler' },
  { label: 'Win-rate dashboard and ratings', min: 'hauler' },
  { label: 'Public business profile', min: 'hauler' },
  { label: 'Service radius', min: 'free', detail: { free: '10 mi', hauler: '25 mi', pro: '100 mi', crew: 'Any distance' } },
  { label: 'Cities you work in (home city plus extras in your state)', min: 'free', detail: { free: '1', hauler: '3', pro: '10', crew: '25' } },
  { label: 'Jobs you can see and bid on', min: 'free', detail: { free: 'Your state', hauler: 'Your state', pro: 'Your state', crew: 'Every state and province' } },
  { label: 'Email job alerts (opt in)', min: 'pro', launch: true },
  { label: '15-minute early access', min: 'pro' },
  { label: 'Weekly report card and Pro badge', min: 'pro' },
  { label: 'Auto-bid: we bid for you, never below your lowest price', min: 'pro', launch: true },
  { label: 'Price guide: what similar jobs really hired for', min: 'pro', launch: true },
  { label: 'Email alerts for your saved searches', min: 'pro', launch: true },
  { label: 'Photos of your work on your public profile', min: 'pro', launch: true },
  { label: 'Text alerts: pick email, text or both', min: 'crew' },
  { label: 'Featured on the Recommended Haulers page', min: 'crew' },
  { label: 'Add crew members (up to 5)', min: 'crew' },
  { label: 'Your bids shown first', min: 'crew' },
  { label: 'Dispatch calendar and leaderboard', min: 'crew' },
]

export const CATEGORIES = ['Furniture', 'Appliances', 'Mattress', 'Yard waste', 'Construction', 'Garage cleanout', 'Commercial cleanout', 'Electronics', 'Other']
export const SERVICES = ['Post-construction cleanup', 'Debris removal', 'Move-out cleanouts', 'Estate and garage cleanouts', 'Appliance haul-off', 'Yard waste', 'Office and retail cleanouts', 'Demolition haul-off']
export const INDUSTRIES = ['General contractor', 'Remodeler or builder', 'Property manager', 'Real estate or estate sales', 'Restaurant or retail', 'Facilities or office', 'Other business']
export const PROJECT_TYPES = ['Post-construction cleanup', 'Debris removal', 'Move-out cleanout', 'Demolition haul-off', 'Office or retail cleanout', 'Other commercial job']
export const REPEATS = ['One-time', 'Weekly', 'Every 2 weeks', 'Monthly']
export const REGIONS: Record<string, string> = { AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming', AB: 'Alberta', BC: 'British Columbia', MB: 'Manitoba', NB: 'New Brunswick', NL: 'Newfoundland and Labrador', NS: 'Nova Scotia', NT: 'Northwest Territories', NU: 'Nunavut', ON: 'Ontario', PE: 'Prince Edward Island', QC: 'Quebec', SK: 'Saskatchewan', YT: 'Yukon' }
export const SIZES = ['A few items', '1/4 truck', '1/2 truck', 'Full truck', 'Multiple loads']
export const ACCESS = ['Curbside', 'Driveway or garage', 'Inside, no stairs', 'Inside, stairs']

export const EARLY_MS = 15 * 60 * 1000

interface HaulerSeed { id: string; name: string; rating: number; tier: Tier; wins: number; reviews: number; years: number; states: string[]; services: string[]; bio: string; fleet: string; insured: boolean; licensed: boolean }
const S = SERVICES
export const FAKE_HAULERS: HaulerSeed[] = [
  { id: 'h1', name: 'Big Tex Hauling', rating: 4.8, tier: 'pro', wins: 14, reviews: 212, years: 7, states: ['TX'], services: [S[1], S[2], S[4]], bio: 'Family-run hauling across DFW. Same-day pickups, fair prices, no surprise fees.', fleet: '2 lifted trucks, 16 ft trailer', insured: true, licensed: true },
  { id: 'h2', name: 'CleanSweep Crew', rating: 4.9, tier: 'crew', wins: 11, reviews: 341, years: 9, states: ['TX', 'AZ'], services: [S[0], S[1], S[3], S[6], S[7]], bio: 'Commercial-grade crews for builders and property managers. We handle post-construction cleanup, debris, and full cleanouts on schedule.', fleet: '5 trucks, 2 dump trailers, 6-person crew', insured: true, licensed: true },
  { id: 'h3', name: 'Curb Kings', rating: 4.6, tier: 'hauler', wins: 9, reviews: 88, years: 3, states: ['GA'], services: [S[2], S[4], S[5]], bio: 'Quick curbside and driveway pickups around Atlanta.', fleet: '1 truck, 14 ft trailer', insured: true, licensed: false },
  { id: 'h4', name: "Rusty's Junk Runs", rating: 4.4, tier: 'hauler', wins: 7, reviews: 51, years: 2, states: ['IL'], services: [S[2], S[5]], bio: 'Honest, cheap, and on time in the Chicago suburbs.', fleet: '1 pickup, utility trailer', insured: false, licensed: false },
  { id: 'h5', name: 'NorthStar Haul', rating: 4.7, tier: 'pro', wins: 5, reviews: 134, years: 5, states: ['CO'], services: [S[1], S[3], S[7]], bio: 'Front Range hauling and demolition cleanup.', fleet: '2 trucks, dump trailer', insured: true, licensed: true },
  { id: 'h6', name: 'Dump Dawgs', rating: 4.5, tier: 'hauler', wins: 4, reviews: 67, years: 4, states: ['IN'], services: [S[4], S[5], S[2]], bio: 'Indianapolis metro junk removal with a smile.', fleet: '1 box truck', insured: true, licensed: false },
  { id: 'h7', name: 'Lone Star Loaders', rating: 4.9, tier: 'pro', wins: 3, reviews: 176, years: 6, states: ['TX'], services: [S[3], S[2], S[1]], bio: 'Estate and garage cleanouts handled with care.', fleet: '3 trucks', insured: true, licensed: true },
  { id: 'h8', name: 'Maple Leaf Haulers', rating: 4.8, tier: 'crew', wins: 2, reviews: 203, years: 8, states: ['ON', 'QC'], services: [S[0], S[1], S[6], S[7]], bio: 'Serving builders and landlords across Ontario and Quebec. Bilingual crews, scheduled cleanups.', fleet: '4 trucks, bin service', insured: true, licensed: true },
  { id: 'h9', name: 'Summit Debris Crew', rating: 4.9, tier: 'crew', wins: 8, reviews: 189, years: 6, states: ['CO'], services: [S[0], S[7], S[1], S[6]], bio: 'Construction site cleanup and demo haul-off for contractors along the Front Range.', fleet: '3 trucks, 2 roll-off trailers', insured: true, licensed: true },
  { id: 'h10', name: 'Peachtree Haul Pros', rating: 4.7, tier: 'crew', wins: 6, reviews: 154, years: 5, states: ['GA'], services: [S[0], S[1], S[2], S[6]], bio: 'Property managers and builders trust us for turnovers and post-construction cleanup.', fleet: '4 trucks, 5-person crew', insured: true, licensed: true },
  { id: 'h11', name: 'Windy City Cleanouts', rating: 4.8, tier: 'crew', wins: 10, reviews: 267, years: 10, states: ['IL', 'IN'], services: [S[0], S[3], S[6], S[7]], bio: 'Chicago commercial cleanouts, tenant turnovers, and construction debris.', fleet: '6 trucks, dumpster service', insured: true, licensed: true },
  { id: 'h12', name: 'Golden State Junk Squad', rating: 4.6, tier: 'crew', wins: 5, reviews: 121, years: 4, states: ['CA'], services: [S[0], S[1], S[2], S[7]], bio: 'Southern California remodel and demo cleanup, residential and commercial.', fleet: '3 trucks, 1 dump trailer', insured: true, licensed: true },
  { id: 'h13', name: 'Prairie Dump Runners', rating: 4.7, tier: 'pro', wins: 3, reviews: 73, years: 4, states: ['AB'], services: [S[1], S[5], S[2]], bio: 'Calgary and area junk and yard waste pickup.', fleet: '2 trucks', insured: true, licensed: false },
  { id: 'h14', name: 'Empire Curb Crew', rating: 4.5, tier: 'hauler', wins: 6, reviews: 59, years: 3, states: ['NY'], services: [S[4], S[2]], bio: 'Quick, careful curbside and walk-up pickups.', fleet: '1 van, 1 truck', insured: true, licensed: false },
  { id: 'h15', name: 'Pacific Rim Hauling', rating: 4.8, tier: 'pro', wins: 4, reviews: 109, years: 6, states: ['BC'], services: [S[0], S[1], S[3]], bio: 'Vancouver-area cleanups and construction debris hauling.', fleet: '2 trucks, dump trailer', insured: true, licensed: true },
  { id: 'h16', name: 'Sonoran Haul Co', rating: 4.6, tier: 'hauler', wins: 3, reviews: 44, years: 2, states: ['AZ'], services: [S[5], S[1], S[4]], bio: 'Phoenix valley junk removal at fair prices.', fleet: '1 truck, trailer', insured: false, licensed: false },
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
/** 35% of the price rounded to the nearest $5, minimum $25. Whole-number arithmetic so it always matches the database (35% in floating point rounds some prices, like $650, the wrong way). */
export const floorFor = (price: number) => Math.max(25, Math.floor((Math.round(price) * 7 + 50) / 100) * 5)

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
  // demo flavor: some jobs have an instant-hire price, and jobs ending soon need pickup today or tomorrow
  const autoAccept = bids.length === 0 && r() < 0.35 ? Math.max(floor, Math.round((price * 0.7) / 5) * 5) : undefined
  const hoursLeft = (endsAt - now) / 3600000
  const pickupOn = hoursLeft < 10 && r() < 0.6 ? dayStr(hoursLeft < 4 ? 0 : 1) : undefined
  const special = t.photo === 'fridge-broken' ? ['freon'] : t.photo === 'mattress-pile' ? ['mattress'] : []
  return {
    id: uid(), title: t.title, desc: t.desc, category: t.category, size: t.size, access: t.access,
    photos: [`/photos/${t.photo}.jpg`], area, city: metro.city, region: metro.region, country: metro.country,
    lat: metro.lat + jitter() * 0.5, lng: metro.lng + jitter() * 0.5,
    createdAt, endsAt, getItNow: price, floor, bids, status: 'open', ownerId: 'cust-' + uid(), ownerName: 'Neighbor', special, autoAccept, pickupOn,
  }
}

const COMPANIES = ['Ironline Builders', 'Keystone Property Group', 'Bluebird Remodeling', 'Summit Ridge Construction', 'Harbor Facilities', 'Cornerstone Developments']
const JOBS = [
  { tpl: 5, title: 'Post-construction cleanup, new build', desc: 'Final cleanup on a finished build: drywall scrap, packaging, pallets and lumber offcuts. Dumpster access on site. Looking for a crew that can start this week.', category: 'Commercial cleanout' },
  { tpl: 4, title: 'Demo debris haul-off, 3 units', desc: 'Interior demo debris from three remodeled units, bagged and stacked outside. Heavy: tile, cabinets and flooring.', category: 'Construction' },
  { tpl: 2, title: 'Tenant move-out cleanout, apartments', desc: 'Furniture and household items left behind across several units. Ground-floor access. Ongoing turnover work for the right hauler.', category: 'Commercial cleanout' },
  { tpl: 7, title: 'Office and storage room cleanout', desc: 'Old desks, shelving and boxed files from a 4,000 sq ft office and storage room. Loading dock available.', category: 'Commercial cleanout' },
]

export function makeCommercial(r: () => number, now: number, metro: Metro, k = Math.floor(r() * JOBS.length)): Listing {
  const j = JOBS[k % JOBS.length]
  const l = makeListing(r, now, metro, { tpl: j.tpl })
  const price = Math.round((700 + r() * 1200) / 50) * 50
  const company = COMPANIES[Math.floor(r() * COMPANIES.length)]
  return {
    ...l, title: j.title, desc: j.desc, category: j.category, size: 'Multiple loads', access: 'Driveway or garage',
    getItNow: price, floor: floorFor(price), ownerName: company, bids: [],
    commercial: { company, recurring: REPEATS[Math.floor(r() * REPEATS.length)] },
  }
}

export function makeSeed(now: number): Listing[] {
  const r = rng(20261008)
  const out: Listing[] = []
  METROS.forEach((m) => {
    for (let i = 0; i < 5; i++) out.push(makeListing(r, now, m, { tpl: (i * 3 + m.lat * 7) % 8 | 0 }))
    out.push(makeListing(r, now, m, { earlyMinutes: 3 + r() * 9 }))
    out.push(makeCommercial(r, now, m))
    out.push(makeCommercial(r, now, m))
  })
  return out
}

export const DUMPSTER_YARDS = [10, 15, 20, 30, 40]
export const defaultSizes = () => DUMPSTER_YARDS.map((yd) => ({ yd, price: 300 + yd * 8, days: 7, tons: Math.max(1, Math.round(yd / 8)) }))

const dsz = (base: number) => [10, 20, 30, 40].map((yd, i) => ({ yd, price: base + i * 100, days: 7, tons: [1, 2, 3, 4][i] }))
// Sample partner pages for the preview. Names and prices are placeholders.
export const DUMPSTERS: DumpsterPage[] = [
  { id: 'd1', company: 'Lone Star Roll-Offs', tagline: 'Same-day delivery across DFW', about: 'Locally owned roll-off dumpster rentals for homeowners, remodelers and job sites. Flat pricing, driver calls before drop-off.', phone: '(555) 010-1001', website: 'example.com', metros: ['dal'], sizes: dsz(325), delivery: 0, extraDay: 15, published: true },
  { id: 'd2', company: 'Bayou City Dumpsters', tagline: 'Houston roll-offs, no hidden fees', about: 'Residential cleanouts, roofing and construction debris. Heavy-material containers available.', phone: '(555) 010-1002', website: 'example.com', metros: ['hou', 'aus'], sizes: dsz(335), delivery: 25, extraDay: 15, published: true },
  { id: 'd3', company: 'Peach State Containers', tagline: 'Atlanta metro dumpster rental', about: 'Container rental for remodels, estate cleanouts and builders. Weekly service for job sites.', phone: '(555) 010-1003', website: 'example.com', metros: ['atl'], sizes: dsz(340), delivery: 0, extraDay: 12, published: true },
  { id: 'd4', company: 'Windy City Bin Rental', tagline: 'Chicago and NW Indiana', about: 'Roll-off dumpsters for contractors, property managers and homeowners. Permit help available.', phone: '(555) 010-1004', website: 'example.com', metros: ['chi', 'ind'], sizes: dsz(375), delivery: 35, extraDay: 20, published: true },
  { id: 'd5', company: 'Mile High Roll-Off', tagline: 'Front Range dumpsters', about: 'Dumpsters for construction, landscaping and cleanouts from Denver to Boulder.', phone: '(555) 010-1005', website: 'example.com', metros: ['den'], sizes: dsz(350), delivery: 0, extraDay: 15, published: true },
  { id: 'd6', company: 'Desert Dumpster Co', tagline: 'Phoenix valley roll-offs', about: 'Fast delivery, honest weights, and drivers who show up on time.', phone: '(555) 010-1006', website: 'example.com', metros: ['phx'], sizes: dsz(330), delivery: 0, extraDay: 10, published: true },
  { id: 'd7', company: 'Golden Coast Containers', tagline: 'Southern California bins', about: 'Roll-off rentals for remodels, demolition and big cleanouts across the LA area.', phone: '(555) 010-1007', website: 'example.com', metros: ['lax'], sizes: dsz(395), delivery: 40, extraDay: 25, published: true },
  { id: 'd8', company: 'Maple Bin Rentals', tagline: 'Greater Toronto Area', about: 'Bin rentals for renovations and cleanouts. Bilingual service. Prices in CAD.', phone: '(555) 010-1008', website: 'example.com', metros: ['tor', 'mtl'], sizes: dsz(420), delivery: 0, extraDay: 20, published: true },
  { id: 'd9', company: 'Prairie Roll-Offs', tagline: 'Calgary and area', about: 'Dumpster rentals for acreages, builders and renovations. Prices in CAD.', phone: '(555) 010-1009', website: 'example.com', metros: ['cal'], sizes: dsz(410), delivery: 30, extraDay: 18, published: true },
  { id: 'd10', company: 'Pacific Bin Co', tagline: 'Vancouver bins and haul-away', about: 'Renovation bins and cleanouts across Metro Vancouver. Prices in CAD.', phone: '(555) 010-1010', website: 'example.com', metros: ['van'], sizes: dsz(440), delivery: 0, extraDay: 22, published: true },
]

export const metroSlug = (m: Metro) => `${m.city.toLowerCase().replace(/\s+/g, '-')}-${m.region.toLowerCase()}`
export const metroBySlug = (slug?: string) => METROS.find((m) => metroSlug(m) === slug)

/** Sample activity for the preview guest so every dashboard looks lived-in. */
export function makeDemo(base: Listing[], now: number): { listings: Listing[]; leads: Lead[] } {
  const r = rng(77)
  const me = { id: 'me', name: 'Guest' }
  const dal = METROS.find((m) => m.id === 'dal')!
  const pool = base.filter((l) => l.city === 'Dallas' && !l.commercial && l.bids.length > 0 && now - l.createdAt > 20 * 60000 && l.endsAt - now > 3 * 3600000)
  const myBid = (l: Listing, amount: number, ago: number): Bid => ({ id: uid(), haulerId: me.id, haulerName: me.name, rating: 4.7, tier: 'pro', amount, at: now - ago * 60000 })
  const mutated = new Map<string, Listing>()
  pool.slice(0, 3).forEach((l, i) => {
    const low = Math.min(...l.bids.map((b) => b.amount))
    const amt = i === 1 ? low + 10 : Math.max(l.floor, low - (i === 0 ? 5 : 10))
    mutated.set(l.id, { ...l, bids: [...l.bids, myBid(l, amt, 20 + i * 35)] })
  })
  const bidders = FAKE_HAULERS.slice(0, 6)
  const mk = (l: Listing, prices: number[]): Listing => ({
    ...l, ownerId: me.id, ownerName: me.name, createdAt: now - 3 * 3600000, endsAt: now + 21 * 3600000,
    bids: prices.map((p, k): Bid => { const h = bidders[(k * 2 + 1) % bidders.length]; return { id: uid(), haulerId: h.id, haulerName: h.name, rating: h.rating, tier: h.tier, amount: p, at: now - (150 - k * 40) * 60000 } }),
  })
  const a = makeListing(r, now, dal, { tpl: 0 }); const b = makeListing(r, now, dal, { tpl: 3 }); const c = makeCommercial(r, now, dal, 0)
  const mine = [
    mk({ ...a, getItNow: 160, floor: floorFor(160) }, [145, 125, 110]),
    mk({ ...b, getItNow: 150, floor: floorFor(150) }, [135, 120]),
    { ...mk({ ...c, getItNow: 900, floor: floorFor(900) }, [820, 740]), commercial: { company: 'Your business', recurring: 'Monthly' } },
  ] as Listing[]
  const quiet = makeListing(r, now, dal, { tpl: 2 })
  const offerFrom = (h: HaulerSeed, amount: number, note: string, ago: number): Offer => ({ id: uid(), haulerId: h.id, haulerName: h.name, rating: h.rating, tier: h.tier, amount, note, at: now - ago * 60000, status: 'pending' })
  mine.push({
    ...quiet, ownerId: me.id, ownerName: me.name, createdAt: now - 9 * 3600000, endsAt: now + 15 * 3600000,
    getItNow: 150, floor: floorFor(150), bids: [], area: quiet.area,
    desc: 'Two-car garage full of boxes, bins and old furniture. About a full truck. Priced low, flexible if someone can take it this week.',
    offers: [offerFrom(bidders[0], 320, 'Full truck plus dump fees. I can be there tomorrow morning.', 95), offerFrom(bidders[2], 380, 'Two-person crew, stairs are fine. Can do it today.', 40)],
  })
  // sample hired and won jobs so the "Hired" tab and "Your pickups" are not empty in a demo
  const done = (tpl: number, over: Partial<Listing>): Listing => ({ ...makeListing(r, now, dal, { tpl }), createdAt: now - 20 * 3600000, endsAt: now - 3600000, ...over })
  const hauler1 = bidders[1]
  mine.push(done(1, {
    ownerId: me.id, ownerName: me.name, status: 'awarded', getItNow: 140, floor: floorFor(140), pickupOn: dayStr(1), autoAccept: undefined,
    bids: [{ id: uid(), haulerId: hauler1.id, haulerName: hauler1.name, rating: hauler1.rating, tier: hauler1.tier, amount: 95, at: now - 5 * 3600000 }],
    winner: { haulerId: hauler1.id, haulerName: hauler1.name, amount: 95, at: now - 3 * 3600000, via: 'accepted' },
    adjustment: { amount: 130, note: 'Two extra mattresses and a dresser are in the garage too.', status: 'pending', at: now - 30 * 60000 },
  }))
  // an ended auction waiting for the customer to choose, so the "Pick your hauler" screen has something to show
  const pickBid = (h: HaulerSeed, amount: number, mins: number): Bid => ({ id: uid(), haulerId: h.id, haulerName: h.name, rating: h.rating, tier: h.tier, amount, at: now - mins * 60000 })
  mine.push(done(2, {
    ownerId: me.id, ownerName: me.name, status: 'choosing', getItNow: 320, floor: floorFor(320), pickupOn: undefined, autoAccept: undefined,
    title: 'Garage cleanout, two car', createdAt: now - 50 * 3600000, endsAt: now - 90 * 60000, pickUntil: now + 4 * 3600000,
    bids: [pickBid(bidders[0], 285, 3000), pickBid(bidders[2], 250, 1500), pickBid(bidders[4], 230, 400), pickBid(bidders[1], 270, 2200)],
  }))
  const wonBid = (amount: number, ago: number): Bid => ({ id: uid(), haulerId: me.id, haulerName: me.name, rating: 4.7, tier: 'pro', amount, at: now - ago * 60000 })
  mine.push(done(0, { status: 'closed', getItNow: 150, floor: floorFor(150), pickupOn: dayStr(0), autoAccept: undefined, bids: [wonBid(115, 400)], winner: { haulerId: me.id, haulerName: me.name, amount: 115, at: now - 2 * 3600000, via: 'bid' } }))
  mine.push(done(3, { status: 'closed', getItNow: 160, floor: floorFor(160), pickupOn: dayStr(2), autoAccept: undefined, bids: [wonBid(120, 600)], winner: { haulerId: me.id, haulerName: me.name, amount: 120, at: now - 26 * 3600000, via: 'bid' } }))
  mine.push(done(2, { status: 'closed', getItNow: 420, floor: floorFor(420), pickupOn: undefined, autoAccept: undefined, bids: [wonBid(360, 900)], winner: { haulerId: me.id, haulerName: me.name, amount: 360, at: now - 30 * 3600000, via: 'bid' } }))
  const leads: Lead[] = [
    { id: uid(), dumpsterId: 'me', name: 'Marcus T.', phone: '(214) 555-0147', email: '', metroId: 'dal', size: 20, start: '', message: 'Kitchen remodel, need it dropped Friday.', at: now - 40 * 60000 },
    { id: uid(), dumpsterId: 'me', name: 'Dana R.', phone: '(214) 555-0182', email: 'dana@example.com', metroId: 'dal', size: 30, start: '', message: 'Roof tear-off, about a week.', at: now - 5 * 3600000 },
    { id: uid(), dumpsterId: 'me', name: 'Sam K.', phone: '(972) 555-0119', email: '', metroId: 'dal', size: 10, start: '', message: 'Garage cleanout.', at: now - 26 * 3600000 },
  ]
  return { listings: [...mine, ...base.map((l) => mutated.get(l.id) ?? l)], leads }
}
