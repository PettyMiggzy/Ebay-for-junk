export type Tier = 'free' | 'hauler' | 'pro' | 'crew'
export type Role = 'customer' | 'hauler' | 'commercial' | 'dumpster'
export type Country = 'US' | 'CA'

export interface Bid {
  id: string
  haulerId: string
  haulerName: string
  rating: number
  topRated?: boolean
  tier: Tier
  amount: number
  at: number
}

/** A hauler asking for more than the customer's Get It Now price. Only possible while a job has no bids. */
export interface Offer {
  id: string
  haulerId: string
  haulerName: string
  rating: number
  tier: Tier
  amount: number
  note: string
  at: number
  status: 'pending' | 'declined' | 'lapsed' | 'accepted'
}

export interface Winner {
  haulerId: string
  haulerName: string
  amount: number
  at: number
  via: 'bid' | 'buy' | 'accepted' | 'offer' | 'auto'
  /** hired until the customer confirms the pickup (and rates) or someone reports a no-show */
  status?: 'hired' | 'completed' | 'customer_no_show'
  /** the price at hiring, kept when the customer agreed to a price change */
  originalAmount?: number
  rating?: number
  review?: string
}

export interface Listing {
  id: string
  title: string
  desc: string
  category: string
  size: string
  access: string
  photos: string[]
  area: string
  city: string
  region: string
  country: Country
  lat: number
  lng: number
  createdAt: number
  /** connected mode: when early access ends, straight from the server (absent in the demo, which uses createdAt plus 15 minutes) */
  earlyUntil?: number
  endsAt: number
  getItNow: number
  floor: number
  bids: Bid[]
  offers?: Offer[]
  /** after the auction ends the customer chooses until this time, then the lowest bid wins */
  pickUntil?: number
  /** the hired hauler asked for a new price because the pile was bigger than described */
  adjustment?: { amount: number; note: string; status: 'pending' | 'accepted' | 'declined'; at: number }
  /** haulers who dropped this job and cannot bid on it again */
  blocked?: string[]
  /** ids from SPECIAL_ITEMS the customer said are in the pile */
  special?: string[]
  /** YYYY-MM-DD the customer needs it gone by, or absent for any day */
  pickupOn?: string
  /** the first bid at or under this price hires the hauler instantly */
  autoAccept?: number
  /** the customer wants the 3 lowest bids every 24 hours */
  digest?: boolean
  status: 'open' | 'choosing' | 'awarded' | 'closed' | 'expired' | 'cancelled'
  winner?: Winner
  ownerId: string
  ownerName: string
  note?: string
  commercial?: { company: string; recurring: string }
}

export interface PublicProfile {
  bio: string
  services: string[]
  states: string[]
  insured: boolean
  licensed: boolean
  fleet: string
  /** Up to 6 pictures of past work (the hauler's own uploads). Connected mode only. */
  photos?: string[]
  /** The owner looked at their license and insurance papers. Only the server can set this; the demo marks some sample haulers. */
  verified?: boolean
}

export interface HaulerPublic extends PublicProfile {
  id: string
  name: string
  tier: Tier
  rating: number
  reviews: number
  jobs: number
  years: number
  /** Rated 4.8 or better over at least 10 reviews (decided by the server). */
  topRated?: boolean
}

export interface CrewMember {
  id: string
  name: string
  role: string
  bids: number
  won: number
}

export interface Prefs {
  newListings: boolean
  outbid: boolean
  early: boolean
  wins: boolean
}

export interface Consent {
  at: number
  v: string
}

export interface SavedSearch {
  id: string
  label: string
  q: string
  cat: string
  metroId: string
  radius: number
  /** email me new matching jobs */
  alerts?: boolean
}

export interface Profile {
  id: string
  name: string
  email: string
  company?: string
  industry?: string
  pub: PublicProfile
  /** extra cities a hauler works around (home city not included) */
  /** connected mode: the hauler's real average rating and review count from the server */
  rating?: number
  reviewCount?: number
  areas?: { metroId: string; radius: number; /** false when the plan no longer covers this extra city */ active?: boolean }[]
  /** most cities (home included) this account may work in */
  areaLimit?: number
  /** practice mode: this account may try paying while paid plans are closed for everyone else */
  billingTester?: boolean
  /** a live paid subscription, if any (connected mode) */
  subscription?: { tier: string; status: string }

  saved: string[]
  watching: string[]
  searches: SavedSearch[]
  lastVisit: number
  dumpster?: DumpsterPage
  terms?: Consent
  guest?: boolean
  /** connected mode: false until the person clicks the link in their confirmation email */
  emailVerified?: boolean
  channels: { email: boolean; sms: boolean }
  consent: { email?: Consent; sms?: Consent }
  role: Role
  tier: Tier
  metroId: string
  radius: number
  phone: string
  prefs: Prefs
  crew: CrewMember[]
  featuredShown: number
  /** no-shows and late cancels; 3 suspends bidding and posting (mirrors accounts.strikes) */
  strikes?: number
  /** listing ids this person reported */
  reported?: string[]
}

export interface Metro {
  id: string
  city: string
  region: string
  country: Country
  lat: number
  lng: number
}

export interface Notice {
  id: string
  at: number
  listingId: string
  text: string
}

export interface Toast {
  id: string
  text: string
  tone: 'ok' | 'warn' | 'info'
}

export interface DumpsterSize {
  yd: number
  price: number
  days: number
  tons: number
}

export interface DumpsterPage {
  id: string
  company: string
  tagline: string
  about: string
  phone: string
  website: string
  metros: string[]
  sizes: DumpsterSize[]
  delivery: number
  extraDay: number
  published: boolean
  /** agreed to give Junk Junkies customers 10% off, which is what shows the phone number on the page */
  discountOk?: boolean
  /** percent off given to Junk Junkies customers: 0, or 10 to 50 */
  discountPct?: number
  /** company picture: an uploaded file's address (connected) or a data URL (demo) */
  photo?: string
  /** up to 3 more pictures (paid partner perk; free during the launch). Connected mode only. */
  gallery?: string[]
}

export interface Lead {
  id: string
  dumpsterId: string
  name: string
  phone: string
  email: string
  metroId: string
  size: number
  start: string
  message: string
  at: number
}
