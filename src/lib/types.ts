export type Tier = 'free' | 'hauler' | 'pro' | 'crew'
export type Role = 'customer' | 'hauler'
export type Country = 'US' | 'CA'

export interface Bid {
  id: string
  haulerId: string
  haulerName: string
  rating: number
  tier: Tier
  amount: number
  at: number
}

export interface Winner {
  haulerId: string
  haulerName: string
  amount: number
  at: number
  via: 'bid' | 'buy' | 'accepted'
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
  endsAt: number
  getItNow: number
  floor: number
  bids: Bid[]
  status: 'open' | 'awarded' | 'closed' | 'expired'
  winner?: Winner
  ownerId: string
  ownerName: string
  note?: string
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

export interface Profile {
  id: string
  name: string
  email: string
  terms?: Consent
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
