import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react'
import type { Bid, CrewMember, DumpsterPage, Lead, Listing, Notice, Prefs, Profile, Role, SavedSearch, Tier, Toast, Offer } from './types'
import { DEMO } from './demo'
import { ApiFail, auth, market, REMOTE, uploadPhoto } from './api'
import { EARLY_MS, pickWindowMs, effectiveTier, dayStr, fakePhone, MAX_OPEN, MAX_STRIKES, MIN_PRICE, customerNoShowOpen, lateCancel, noShowOpen, OFFER_MAX_MULT, OFFER_MIN_OVER, RAISE_MAX_MULT, maxNextBid, bidStep, priceVerdict, suggestedPrice, FAKE_HAULERS, METROS, TIERS, defaultSizes, floorFor, makeDemo, makeListing, makeSeed, metroById, tierRank } from './data'
import { miles, uid } from './util'
import { LEGAL_VERSION } from './legal'
import { haulerFromServer, setRemoteHaulers } from './directory'
import { IS_NATIVE_APP, LAUNCH_FREE } from './launch'
import { disablePush, pushAvailable, withLimit } from './push'

const KEY = 'jj_state_v2'

// A visitor's browsing city and radius live here (not on the server) and survive the periodic refresh.
const postDraft: { key: string; token: string } = { key: '', token: '' }
const guestPick: { metroId?: string; radius?: number } = {}
// Visitors are dropped into the app as a preview guest so nothing is gated behind sign-up yet.
const guestProfile = (): Profile => ({
  id: 'me', name: 'Guest', email: '', guest: true, role: 'hauler', tier: REMOTE ? 'free' : 'pro', metroId: guestPick.metroId ?? 'dal', radius: guestPick.radius ?? (REMOTE ? 25 : TIERS.pro.radius), phone: REMOTE ? '' : '(214) 555-0100',
  prefs: { newListings: true, outbid: true, early: true, wins: true }, crew: [], featuredShown: 0, saved: [], watching: [], searches: [], lastVisit: Date.now() - 6 * 3600000,
  pub: { bio: '', services: [], states: [], insured: false, licensed: false, fleet: '' }, channels: { email: false, sms: false }, consent: {},
})

interface State {
  profile: Profile | null
  listings: Listing[]
  notices: Notice[]
  leads: Lead[]
}

type Action =
  | { t: 'login'; profile: Profile }
  | { t: 'logout' }
  | { t: 'profile'; patch: Partial<Profile> }
  | { t: 'bid'; id: string; bid: Bid }
  | { t: 'buy'; id: string; at: number }
  | { t: 'accept'; id: string; bidId: string; at: number }
  | { t: 'offer'; id: string; offer: Offer }
  | { t: 'offerAnswer'; id: string; offerId: string; accept: boolean; at: number }
  | { t: 'raise'; id: string; price: number; now: number }
  | { t: 'cancel'; id: string }
  | { t: 'adjustReq'; id: string; amount: number; note: string; at: number }
  | { t: 'adjustAns'; id: string; accept: boolean }
  | { t: 'complete'; id: string; rating: number; review: string }
  | { t: 'reopen'; id: string; now: number }
  | { t: 'custNoShow'; id: string }
  | { t: 'post'; listing: Listing }
  | { t: 'spawn'; listing: Listing; notice?: Notice }
  | { t: 'tick'; now: number }
  | { t: 'note'; id: string; note: string }
  | { t: 'lead'; lead: Lead }
  | { t: 'reset'; now: number }
  | { t: 'haulers' }
  | { t: 'sync'; profile: Profile | null; listings: Listing[] }

const me = (s: State) => s.profile!
const lapse = (o?: Offer[]) => o?.map((x) => (x.status === 'pending' ? { ...x, status: 'lapsed' as const } : x))

function reducer(s: State, a: Action): State {
  switch (a.t) {
    case 'login':
      return { ...s, profile: a.profile }
    case 'logout':
      return { ...s, profile: guestProfile() }
    case 'profile':
      return s.profile ? { ...s, profile: { ...s.profile, ...a.patch } } : s
    case 'bid':
      return {
        ...s,
        listings: s.listings.map((l) => {
          if (l.id !== a.id || l.status !== 'open') return l
          const next = { ...l, bids: [...l.bids, a.bid], offers: lapse(l.offers) }
          // the customer asked to hire the first bid at or under their auto-hire price
          if (l.autoAccept !== undefined && a.bid.amount <= l.autoAccept) {
            return { ...next, status: 'awarded' as const, winner: { haulerId: a.bid.haulerId, haulerName: a.bid.haulerName, amount: a.bid.amount, at: a.bid.at, via: 'auto' as const } }
          }
          return next
        }),
      }
    case 'complete':
      return { ...s, listings: s.listings.map((l) => (l.id === a.id && l.winner && (l.winner.status ?? 'hired') === 'hired' ? { ...l, winner: { ...l.winner, status: 'completed' as const, rating: a.rating, review: a.review } } : l)) }
    case 'custNoShow':
      return { ...s, listings: s.listings.map((l) => (l.id === a.id && l.winner && (l.winner.status ?? 'hired') === 'hired' ? { ...l, winner: { ...l.winner, status: 'customer_no_show' as const } } : l)) }
    case 'reopen':
      // the hired hauler fell through: other bids stay so the customer can hire the next one, and that hauler cannot come back
      return {
        ...s,
        listings: s.listings.map((l) => {
          if (l.id !== a.id || !l.winner || (l.winner.status ?? 'hired') !== 'hired') return l
          const gone = l.winner.haulerId
          return { ...l, status: 'open' as const, winner: undefined, bids: l.bids.filter((b) => b.haulerId !== gone), offers: (l.offers ?? []).filter((o) => o.haulerId !== gone), blocked: [...(l.blocked ?? []), gone], endsAt: a.now + 24 * 3600000, pickupOn: l.pickupOn && l.pickupOn < dayStr(0) ? undefined : l.pickupOn }
        }),
      }
    case 'adjustReq':
      return { ...s, listings: s.listings.map((l) => (l.id === a.id && l.winner && (l.winner.status ?? 'hired') === 'hired' && !l.adjustment ? { ...l, adjustment: { amount: a.amount, note: a.note, status: 'pending' as const, at: a.at } } : l)) }
    case 'adjustAns':
      return {
        ...s,
        listings: s.listings.map((l) => {
          if (l.id !== a.id || !l.winner || l.adjustment?.status !== 'pending') return l
          const adjustment = { ...l.adjustment, status: a.accept ? ('accepted' as const) : ('declined' as const) }
          return a.accept ? { ...l, adjustment, winner: { ...l.winner, originalAmount: l.winner.originalAmount ?? l.winner.amount, amount: l.adjustment.amount } } : { ...l, adjustment }
        }),
      }
    case 'cancel':
      return { ...s, listings: s.listings.map((l) => (l.id === a.id && l.status === 'open' && !l.bids.length ? { ...l, status: 'cancelled' as const, offers: lapse(l.offers) } : l)) }
    case 'buy': {
      const p = me(s)
      return {
        ...s,
        listings: s.listings.map((l) =>
          l.id === a.id && l.status === 'open'
            ? {
                ...l,
                status: 'awarded',
                offers: lapse(l.offers),
                bids: [...l.bids, { id: uid(), haulerId: p.id, haulerName: p.name, rating: 4.7, tier: p.tier, amount: l.getItNow, at: a.at }],
                winner: { haulerId: p.id, haulerName: p.name, amount: l.getItNow, at: a.at, via: 'buy' },
              }
            : l,
        ),
      }
    }
    case 'accept':
      return {
        ...s,
        listings: s.listings.map((l) => {
          if (l.id !== a.id || (l.status !== 'open' && l.status !== 'choosing')) return l
          const b = l.bids.find((x) => x.id === a.bidId)
          return b ? { ...l, status: 'awarded', winner: { haulerId: b.haulerId, haulerName: b.haulerName, amount: b.amount, at: a.at, via: 'accepted' } } : l
        }),
      }
    case 'offer':
      return {
        ...s,
        listings: s.listings.map((l) => {
          if (l.id !== a.id || l.status !== 'open' || l.bids.length) return l
          const rest = (l.offers ?? []).filter((o) => o.haulerId !== a.offer.haulerId)
          return { ...l, offers: [...rest, a.offer] }
        }),
      }
    case 'offerAnswer':
      return {
        ...s,
        listings: s.listings.map((l) => {
          if (l.id !== a.id || l.status !== 'open' || l.bids.length) return l
          const o = (l.offers ?? []).find((x) => x.id === a.offerId && x.status === 'pending')
          if (!o) return l
          if (!a.accept) return { ...l, offers: l.offers!.map((x) => (x.id === o.id ? { ...x, status: 'declined' as const } : x)) }
          return {
            ...l,
            status: 'awarded' as const,
            winner: { haulerId: o.haulerId, haulerName: o.haulerName, amount: o.amount, at: a.at, via: 'offer' as const },
            offers: l.offers!.map((x) => (x.status !== 'pending' ? x : x.id === o.id ? { ...x, status: 'accepted' as const } : { ...x, status: 'lapsed' as const })),
          }
        }),
      }
    case 'raise':
      return {
        ...s,
        listings: s.listings.map((l) =>
          l.id === a.id && l.status === 'open' && !l.bids.length && a.price >= l.getItNow + OFFER_MIN_OVER
            ? { ...l, getItNow: a.price, floor: floorFor(a.price), endsAt: Math.max(l.endsAt, a.now + 24 * 3600000), offers: (l.offers ?? []).map((o) => (o.status === 'pending' && o.amount <= a.price ? { ...o, status: 'lapsed' as const } : o)) }
            : l,
        ),
      }
    case 'post':
      return { ...s, listings: [a.listing, ...s.listings] }
    case 'spawn':
      return { ...s, listings: [a.listing, ...s.listings].slice(0, 160), notices: a.notice ? [a.notice, ...s.notices].slice(0, 30) : s.notices }
    case 'tick': {
      let changed = false
      const listings = s.listings.map((l) => {
        if (l.status === 'open' && a.now >= l.endsAt) {
          changed = true
          if (!l.bids.length) return { ...l, status: 'expired' as const }
          // with bids, the customer gets a window to choose before the lowest bid wins
          return { ...l, status: 'choosing' as const, pickUntil: l.endsAt + pickWindowMs(l.createdAt, l.endsAt), offers: lapse(l.offers) }
        }
        if (l.status === 'choosing' && l.pickUntil !== undefined && a.now >= l.pickUntil) {
          changed = true
          const low = l.bids.reduce((x, y) => (y.amount < x.amount ? y : x))
          return { ...l, status: 'closed' as const, winner: { haulerId: low.haulerId, haulerName: low.haulerName, amount: low.amount, at: l.pickUntil, via: 'bid' as const } }
        }
        return l
      })
      return changed ? { ...s, listings } : s
    }
    case 'note':
      return { ...s, listings: s.listings.map((l) => (l.id === a.id ? { ...l, note: a.note } : l)) }
    case 'lead':
      return { ...s, leads: [a.lead, ...s.leads].slice(0, 200) }
    case 'haulers':
      return { ...s } // the list itself lives in directory.ts; this just makes the screens redraw
    case 'sync':
      return { ...s, listings: a.listings, profile: a.profile ?? guestProfile() }
    case 'reset':
      return { profile: s.profile, listings: DEMO ? makeDemo(makeSeed(a.now), a.now).listings : [], notices: [], leads: s.leads }
  }
}

function load(): State {
  if (REMOTE) return { profile: guestProfile(), listings: [], notices: [], leads: [] }
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) {
      const s = JSON.parse(raw) as State
      if (s && Array.isArray(s.listings) && (s.listings.length || !DEMO)) {
        const pr = s.profile ? ({ email: '', channels: { email: false, sms: false }, consent: {}, saved: [], watching: [], searches: [], lastVisit: Date.now() - 6 * 3600000, pub: { bio: '', services: [], states: [], insured: false, licensed: false, fleet: '' }, ...(s.profile as Partial<Profile>) } as Profile) : null
        return { profile: pr ?? guestProfile(), listings: s.listings, notices: s.notices ?? [], leads: s.leads ?? [] }
      }
    }
  } catch {
    /* ignore */
  }
  const d = DEMO ? makeDemo(makeSeed(Date.now()), Date.now()) : { listings: [], leads: [] }
  return { profile: guestProfile(), listings: d.listings, notices: [], leads: d.leads }
}

export const lowBid = (l: Listing) => (l.bids.length ? Math.min(...l.bids.map((b) => b.amount)) : null)
export const currentPrice = (l: Listing) => lowBid(l) ?? l.getItNow
export const isEarly = (l: Listing, now: number) => now < (l.earlyUntil ?? l.createdAt + EARLY_MS)
export const earlyLeft = (l: Listing, now: number) => Math.max(0, (l.earlyUntil ?? l.createdAt + EARLY_MS) - now)

export interface Gate {
  ok: boolean
  reason?: string
  cta?: 'pricing' | 'haulermode' | 'phone' | 'none'
}

/** The answer to a form: ok is false with a message when the screen itself refuses; in connected mode done settles true/false once the server has answered, so the form can stay open (with what was typed) if it failed. */
export interface Res { ok: boolean; error?: string; done?: Promise<boolean> }
interface Ctx {
  state: State
  profile: Profile | null
  now: number
  toasts: Toast[]
  distance: (l: Listing) => number
  /** True when the listing is inside this user's state rule and service radius. */
  inReach: (l: Listing) => boolean
  maxRadius: number
  gate: (l: Listing, now: number) => Gate
  login: (name: string, role: Role, metroId: string, email: string, biz?: { company: string; industry: string }) => void
  toggleSaved: (id: string) => void
  toggleWatch: (id: string) => void
  saveSearch: (s: Omit<SavedSearch, 'id'>) => void
  removeSearch: (id: string) => void
  toggleSearchAlerts: (id: string, on: boolean) => void
  markVisit: () => void
  saveDumpster: (d: DumpsterPage) => void
  submitLead: (l: Omit<Lead, 'id' | 'at'>) => void
  savePub: (pub: Profile['pub']) => void
  saveAreas: (areas: NonNullable<Profile['areas']>) => void
  acceptTerms: () => void
  saveChannel: (ch: 'email' | 'sms', on: boolean, value: string) => void
  logout: () => void
  setRole: (r: Role) => void
  focusJob: (id: string | null) => Promise<void>
  setTier: (t: Tier) => void
  setMetro: (id: string) => void
  setRadius: (mi: number) => void
  updatePrefs: (p: Partial<Prefs>, phone?: string) => void
  placeBid: (id: string, amount: number) => { ok: boolean; error?: string }
  buyNow: (id: string) => { ok: boolean; error?: string }
  acceptBid: (id: string, bidId: string) => void
  cancelListing: (id: string) => { ok: boolean; error?: string }
  setPhone: (phone: string) => { ok: boolean; error?: string }
  reportListing: (id: string, reason: string, note: string) => Res
  completeJob: (id: string, rating: number, review: string) => Res
  reportNoShow: (id: string) => { ok: boolean; error?: string }
  contestNoShow: (id: string, note: string) => Res
  haulerCancel: (id: string) => { ok: boolean; error?: string }
  requestAdjustment: (id: string, amount: number, note: string) => Res
  answerAdjustment: (id: string, accept: boolean) => { ok: boolean; error?: string }
  reportCustomerNoShow: (id: string) => { ok: boolean; error?: string }
  makeOffer: (id: string, amount: number, note: string) => Res
  answerOffer: (id: string, offerId: string, accept: boolean) => void
  raisePrice: (id: string, price: number) => Res
  postListing: (l: Omit<Listing, 'id' | 'createdAt' | 'bids' | 'status' | 'ownerId' | 'ownerName' | 'floor' | 'lat' | 'lng' | 'city' | 'region' | 'country' | 'area'> & { metroId: string; phone?: string }) => string | Promise<string>
  addCrew: (name: string, role: string) => void
  removeCrew: (id: string) => void
  setNote: (id: string, note: string) => void
  resetDemo: () => void
  toast: (text: string, tone?: Toast['tone']) => void
  /** connected mode: pull the latest from the server now (used right after signing in) */
  refresh: () => Promise<void>
  /** false only in connected mode before the server has answered the first time */
  ready: boolean
}

const C = createContext<Ctx>(null as unknown as Ctx)
export const useApp = () => useContext(C)

/** Turn the server's account view into the Profile the screens use. Things only the browser keeps (saved haulers, alert preferences, crew) carry over. */
function profileFromServer(me: any, prev: Profile | null): Profile {
  const a = me.account
  const ch = (name: string) => (me.channels as any[]).some((c) => c.channel === name && c.enabled)
  const hp = me.hauler_profile
  const keep = prev && !prev.guest ? prev : null
  const tier = (a.tier as Tier) ?? 'free'
  return {
    id: a.id, name: a.name, email: a.email, emailVerified: a.email_verified !== false, company: a.company ?? undefined, industry: a.industry ?? undefined,
    role: a.role as Role, tier, metroId: a.metro_id ?? 'dal', radius: a.radius_mi, phone: a.phone ?? '', strikes: a.strikes,
    pub: hp ? { bio: hp.bio, services: hp.services, states: hp.states, insured: hp.insured, licensed: hp.licensed, fleet: hp.fleet, photos: hp.photos ?? [] } : { bio: '', services: [], states: [], insured: false, licensed: false, fleet: '' },
    billingTester: me.billing_test === true,
    rating: hp ? Number(hp.rating) || 0 : undefined, reviewCount: hp ? hp.review_count ?? 0 : undefined,
    areaLimit: typeof me.area_limit === 'number' ? me.area_limit : undefined,
    subscription: me.subscription ? { tier: me.subscription.tier, status: me.subscription.status } : undefined,
    areas: ((me.areas ?? []) as any[]).map((x) => ({ metroId: x.metro_id, radius: x.radius_mi, active: x.active !== false })),
    saved: keep?.saved ?? [], watching: me.watching,
    searches: (me.searches as any[]).map((x) => ({ id: x.id, label: x.label, q: x.q, cat: x.category ?? '', metroId: x.metro_id ?? a.metro_id ?? 'dal', radius: x.radius_mi ?? 25, alerts: x.alerts === true })),
    lastVisit: a.last_visit ? new Date(a.last_visit).getTime() : Date.now() - 6 * 3600000,
    terms: a.terms_version ? { at: Date.now(), v: a.terms_version } : undefined,
    channels: { email: ch('email'), sms: ch('sms') }, consent: keep?.consent ?? {},
    prefs: keep?.prefs ?? { newListings: true, outbid: true, early: true, wins: true }, crew: keep?.crew ?? [], featuredShown: keep?.featuredShown ?? 0,
    dumpster: keep?.dumpster, reported: keep?.reported,
  }
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, undefined, load)
  const [toasts, setToasts] = useState<Toast[]>([])
  const [now, setNow] = useState(Date.now())
  const sref = useRef(state)
  sref.current = state

  const toast = useCallback((text: string, tone: Toast['tone'] = 'info') => {
    const id = uid()
    setToasts((t) => [...t.slice(-3), { id, text, tone }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 5200)
  }, [])

  // Connected mode: the server decides everything. Screens update at once (same rules as the server), then the real answer replaces them.
  // connected mode: until the first answer from the server arrives we do not know who is signed in, so screens wait instead of showing guest pages
  const [ready, setReady] = useState(!REMOTE)
  // Connected mode: the screen changes only after the server has answered (then the next sync shows the truth), so an offline or refused action never looks like it worked. The demo updates at once.
  const optimistic = (a: Action) => { if (!REMOTE) dispatch(a) }
  useEffect(() => {
    if (!REMOTE) return
    const t = setTimeout(() => setReady(true), 8000)   // never leave the screen on Loading if the server is slow to answer the first time
    return () => clearTimeout(t)
  }, [])
  const jobRef = useRef<string | null>(null)   // the job page that is open, so the server always includes it
  const sync = useCallback(async () => {
    if (!REMOTE) return
    try {
      const want = jobRef.current
      const v = await market.view(want)
      if (want !== jobRef.current) return   // the person moved to another job page meanwhile: a newer answer is coming, this one lacks the job
      if (!Array.isArray(v.listings)) throw new Error('bad answer')   // a half-received answer must never wipe what is on screen
      dispatch({ t: 'sync', listings: v.listings as Listing[], profile: v.signedIn && v.me ? profileFromServer(v.me, sref.current.profile) : null })
    } catch {
      /* offline for a moment: keep what is on screen and try again on the next tick */
    } finally {
      setReady(true)
    }
  }, [])
  const syncHaulers = useCallback(async () => {
    if (!REMOTE) return
    try {
      const r = await fetch('/api/haulers', { credentials: 'same-origin' }).then((x) => x.json())
      setRemoteHaulers((r.haulers as any[]).map(haulerFromServer))
      dispatch({ t: 'haulers' })
    } catch {
      /* try again next time */
    }
  }, [])
  // one request at a time per action: a second tap while the first is still on its way gets the same answer instead of a second request and a contradicting message
  const inflight = useRef(new Map<string, Promise<boolean>>())
  const once = (key: string, make: () => Promise<boolean>): Promise<boolean> => {
    const have = inflight.current.get(key)
    if (have) return have
    const p = make().finally(() => inflight.current.delete(key))
    inflight.current.set(key, p)
    return p
  }
  const focusJob = useCallback((id: string | null): Promise<void> => { if (jobRef.current === id) return Promise.resolve(); jobRef.current = id; return REMOTE && id ? sync() : Promise.resolve() }, [sync])   // stable, so the page effect that calls it does not re-run every render
  const run = useCallback(
    (p: Promise<unknown>, done?: string): Promise<boolean> =>
      p.then(async () => {
        if (done) toast(done, 'ok')
        await sync()
        return true
      }).catch((e) => {
        toast(e instanceof ApiFail ? e.message : 'Something went wrong. Try again.', 'warn')
        void sync()
        return false
      }),
    [sync, toast],
  )
  useEffect(() => {
    if (!REMOTE) return
    void sync()
    void syncHaulers()
    const t = setInterval(() => void sync(), 8000)
    const t2 = setInterval(() => void syncHaulers(), 60000)
    const onShow = () => document.visibilityState === 'visible' && void sync()
    document.addEventListener('visibilitychange', onShow)
    return () => { clearInterval(t); clearInterval(t2); document.removeEventListener('visibilitychange', onShow) }
  }, [sync, syncHaulers])

  useEffect(() => {
    if (REMOTE) return // the server is the source of truth, nothing is kept in the browser
    try {
      localStorage.setItem(KEY, JSON.stringify(state))
    } catch {
      /* quota or private mode */
    }
  }, [state])

  const profile = state.profile
  const metro = profile ? metroById(profile.metroId) : METROS[0]
  const maxRadius = profile ? TIERS[effectiveTier(profile.tier)].radius : 10
  const distance = useCallback((l: Listing) => miles(metro.lat, metro.lng, l.lat, l.lng), [metro])
  // Only Crew works outside its home state or province.
  const inState = useCallback((l: Listing) => profile?.tier === 'crew' || l.region === metro.region, [profile?.tier, metro])
  // visitors who are not signed in browse every open job (they cannot bid); everyone else sees their state and radius
  const inReach = useCallback((l: Listing) => {
    if (!profile) return false
    if (REMOTE && profile.guest) return true
    if (!inState(l)) return false
    if (distance(l) <= Math.min(profile.radius, maxRadius)) return true
    return (profile.areas ?? []).filter((a) => a.active !== false).some((a) => { const m = metroById(a.metroId); return miles(m.lat, m.lng, l.lat, l.lng) <= Math.min(a.radius, maxRadius) })
  }, [profile, inState, distance, maxRadius])

  // auction clock + simulated competing haulers
  useEffect(() => {
    const clock = setInterval(() => {
      const n = Date.now()
      setNow(n)
      dispatch({ t: 'tick', now: n })
    }, 1000)
    let alive = true
    const rand = (a: number, b: number) => a + Math.random() * (b - a)
    const simBid = () => {
      if (!alive) return
      const s = sref.current
      const p = s.profile
      const m = p ? metroById(p.metroId) : METROS[0]
      const open = s.listings.filter((l) => l.status === 'open' && l.ownerId !== p?.id && l.endsAt - Date.now() > 20000)
      const near = open.filter((l) => miles(m.lat, m.lng, l.lat, l.lng) < 60)
      const pool = near.length && Math.random() < 0.8 ? near : open
      const l = pool[Math.floor(Math.random() * pool.length)]
      if (l) {
        const low = lowBid(l) ?? l.getItNow
        const next = Math.round((low - Math.max(rand(5, 15), bidStep(low))) / 5) * 5
        const lowId = l.bids.find((b) => b.amount === low)?.haulerId
        const others = FAKE_HAULERS.filter((x) => x.id !== lowId)
        const h = others[Math.floor(Math.random() * others.length)]
        if (next >= l.floor && next <= maxNextBid(low, l.floor) && next < low) {
          dispatch({ t: 'bid', id: l.id, bid: { id: uid(), haulerId: h.id, haulerName: h.name, rating: h.rating, tier: h.tier, amount: next, at: Date.now() } })
          const mine = p && l.bids.some((b) => b.haulerId === p.id)
          const myLow = p ? Math.min(...l.bids.filter((b) => b.haulerId === p.id).map((b) => b.amount)) : Infinity
          if (p && l.ownerId === p.id && l.autoAccept !== undefined && next <= l.autoAccept) toast(`${h.name} was hired on "${l.title}" at ${'$' + next} (your auto-hire price)`, 'ok')
          if (p && mine && next < myLow && p.role === 'hauler') toast(`Outbid on "${l.title}" – now ${'$' + next}`, 'warn')
        }
      }
      setTimeout(simBid, rand(7000, 14000))
    }
    const spawn = () => {
      if (!alive) return
      const s = sref.current
      const p = s.profile
      const m = p && Math.random() < 0.7 ? metroById(p.metroId) : METROS[Math.floor(Math.random() * METROS.length)]
      const l = makeListing(Math.random, Date.now(), m, { earlyMinutes: 0 })
      const inRange = p ? (p.tier === 'crew' || l.region === metroById(p.metroId).region) && miles(metroById(p.metroId).lat, metroById(p.metroId).lng, l.lat, l.lng) <= p.radius : false
      dispatch({ t: 'spawn', listing: l, notice: inRange ? { id: uid(), at: Date.now(), listingId: l.id, text: `New: ${l.title} · ${l.area} ${l.city}, ${l.region}` } : undefined })
      setTimeout(spawn, rand(40000, 70000))
    }
    const t1 = DEMO ? setTimeout(simBid, 6000) : undefined
    const t2 = DEMO ? setTimeout(spawn, 25000) : undefined
    return () => {
      alive = false
      clearInterval(clock)
      clearTimeout(t1)
      clearTimeout(t2)
    }
  }, [toast])

  const gate = useCallback(
    (l: Listing, n: number): Gate => {
      if (!profile || (REMOTE && profile.guest)) return { ok: false, reason: 'Sign in to bid', cta: 'none' }
      if (l.status !== 'open' || n >= l.endsAt) return { ok: false, reason: 'This auction has ended', cta: 'none' }
      if (l.ownerId === profile.id) return { ok: false, reason: 'This is your listing', cta: 'none' }
      if (profile.role !== 'hauler') return { ok: false, reason: 'You are in Posting mode', cta: 'haulermode' }
      if ((profile.strikes ?? 0) >= MAX_STRIKES) return { ok: false, reason: 'Your account is suspended after repeated no-shows or late cancels', cta: 'none' }
      if (l.blocked?.includes(profile.id)) return { ok: false, reason: 'You dropped this job, so you cannot bid on it again', cta: 'none' }
      if (effectiveTier(profile.tier) === 'free') return IS_NATIVE_APP ? { ok: false, reason: 'This account cannot bid yet.', cta: 'none' } : { ok: false, reason: 'Subscribe to start bidding', cta: 'pricing' }
      if (isEarly(l, n) && tierRank(profile.tier) < tierRank('pro')) return { ok: false, reason: 'Early access: Pro and Crew bid first', cta: 'pricing' }
      if (!inState(l)) return { ok: false, reason: `Outside ${metro.region}. Crew works every state and province`, cta: 'pricing' }
      if (distance(l) > Math.min(profile.radius, maxRadius) && !(profile.areas ?? []).some((a) => a.active !== false && (() => { const m = metroById(a.metroId); return miles(m.lat, m.lng, l.lat, l.lng) <= Math.min(a.radius, maxRadius) })())) return { ok: false, reason: 'Outside your service radius', cta: 'pricing' }   // the home city or any extra city the hauler added
      return { ok: true }
    },
    [profile, distance, maxRadius, inState, metro],
  )

  const value = useMemo<Ctx>(() => {
    const byId = (id: string) => sref.current.listings.find((l) => l.id === id)
    return {
      state, profile, now, toasts, distance, inReach, maxRadius, gate, toast, refresh: sync, ready,
      acceptTerms: () => {
        dispatch({ t: 'profile', patch: { terms: { at: Date.now(), v: LEGAL_VERSION } } })
        if (REMOTE && !sref.current.profile?.guest) run(market.profile({ terms_version: LEGAL_VERSION }))
      },
      saveChannel: (ch, on, value) => {
        const p = sref.current.profile!
        const consent = { ...p.consent }
        if (on) consent[ch] = consent[ch] ?? { at: Date.now(), v: LEGAL_VERSION }
        else delete consent[ch]
        if (REMOTE && p.guest) { toast('Create a free account first, then turn on alerts', 'warn'); return }
        if (REMOTE) { run(market.channel(ch, on, value), on ? 'Alerts are on' : 'Alerts are off'); return }
        dispatch({ t: 'profile', patch: { channels: { ...p.channels, [ch]: on }, consent, ...(ch === 'sms' ? { phone: value } : { email: value }) } })
      },
      saveDumpster: (d) => {
        dispatch({ t: 'profile', patch: { dumpster: d } })
        toast(d.published ? 'Your page is live in the preview' : 'Page saved as a draft', 'ok')
      },
      submitLead: (l) => {
        dispatch({ t: 'lead', lead: { ...l, id: uid(), at: Date.now() } })
        toast('Request sent. The company will contact you.', 'ok')
      },
      toggleWatch: (id) => {
        const w = sref.current.profile!.watching
        if (REMOTE) run(market.watch(id, !w.includes(id)))
        dispatch({ t: 'profile', patch: { watching: w.includes(id) ? w.filter((x) => x !== id) : [...w, id] } })
      },
      saveSearch: (q) => {
        const p = sref.current.profile!
        if (REMOTE && p.guest) return toast('Create a free account first, then you can save searches', 'warn')
        if (p.searches.length >= 10) return toast('You can save up to 10 searches', 'warn')
        dispatch({ t: 'profile', patch: { searches: [...p.searches, { ...q, id: uid() }] } })
        if (REMOTE) run(market.addSearch({ label: q.label, q: q.q, category: q.cat, metro_id: q.metroId, radius_mi: q.radius }))
        toast(p.role !== 'hauler' ? 'Search saved.' : LAUNCH_FREE ? 'Search saved. Turn on its alert to get an email for new matches.' : 'Search saved. Email alerts for new matches come with Pro.', 'ok')
      },
      toggleSearchAlerts: (id, on) => {
        if (REMOTE) {
          dispatch({ t: 'profile', patch: { searches: sref.current.profile!.searches.map((x) => (x.id === id ? { ...x, alerts: on } : x)) } })
          market.searchAlerts(id, on).then(() => toast(on ? 'We will email you new matches' : 'Alerts off for this search', 'ok')).catch((e) => { dispatch({ t: 'profile', patch: { searches: sref.current.profile!.searches.map((x) => (x.id === id ? { ...x, alerts: !on } : x)) } }); toast(e instanceof ApiFail ? e.message : 'Could not change that. Try again.', 'warn') })
          return
        }
        dispatch({ t: 'profile', patch: { searches: sref.current.profile!.searches.map((x) => (x.id === id ? { ...x, alerts: on } : x)) } })
      },
      removeSearch: (id) => {
        dispatch({ t: 'profile', patch: { searches: sref.current.profile!.searches.filter((x) => x.id !== id) } })
        if (REMOTE) run(market.removeSearch(id))
      },
      markVisit: () => dispatch({ t: 'profile', patch: { lastVisit: Date.now() } }),
      toggleSaved: (id) => {
        if (REMOTE && sref.current.profile?.guest) return toast('Create a free account first, then you can save haulers', 'warn')
        const sv = sref.current.profile!.saved
        dispatch({ t: 'profile', patch: { saved: sv.includes(id) ? sv.filter((x) => x !== id) : [...sv, id] } })
      },
      saveAreas: (areas) => {
        if (REMOTE && sref.current.profile?.guest) { toast('Create a free account first', 'warn'); return }
        if (REMOTE) { run(market.areas(areas.map((a) => ({ metro_id: a.metroId, radius_mi: a.radius }))), 'Cities saved'); return }
        dispatch({ t: 'profile', patch: { areas } })
        toast('Cities saved', 'ok')
      },
      savePub: (pub) => {
        dispatch({ t: 'profile', patch: { pub } })
        if (REMOTE) { run(market.haulerProfile({ ...pub }), 'Public profile saved'); return }
        toast('Public profile saved', 'ok')
      },
      login: (name, role, metroId, email, biz) =>
        dispatch({
          t: 'login',
          profile: { id: 'me', name: name.trim() || 'Hauler', email, company: biz?.company, industry: biz?.industry, dumpster: role === 'dumpster' ? { id: 'me', company: biz?.company || name.trim() || 'My Dumpsters', tagline: '', about: '', phone: '', website: '', metros: [metroId], sizes: defaultSizes(), delivery: 0, extraDay: 15, published: false } : undefined, saved: [], pub: { bio: '', services: [], states: [], insured: false, licensed: false, fleet: '' }, terms: { at: Date.now(), v: LEGAL_VERSION }, channels: { email: false, sms: false }, consent: {}, role, tier: 'free', metroId, radius: 10, phone: '', prefs: { newListings: true, outbid: true, early: true, wins: true }, crew: [], featuredShown: 0, watching: [], searches: [], lastVisit: Date.now() - 6 * 3600000 },
        }),
      logout: () => {
        dispatch({ t: 'logout' })
        // stop this phone getting the next person's alerts, then sign out
        if (REMOTE) run((pushAvailable() ? withLimit(disablePush(), 6000).catch(() => undefined) : Promise.resolve()).then(() => auth.logout()))
      },
      focusJob,
      setRole: (role) => {
        const p = sref.current.profile!
        if (REMOTE) run(market.profile({ role }))
        dispatch({ t: 'profile', patch: { role, ...(role === 'dumpster' && !p.dumpster ? { dumpster: { id: 'me', company: p.company || p.name, tagline: '', about: '', phone: '', website: '', metros: [p.metroId], sizes: defaultSizes(), delivery: 0, extraDay: 15, published: false } } : {}) } })
      },
      setTier: (tier) => {
        if (REMOTE) return toast('Plans open soon. Everyone bids free while we launch.', 'info') // a plan only changes through billing
        dispatch({ t: 'profile', patch: { tier, radius: TIERS[tier].radius } })
      },
      setMetro: (metroId) => {
        dispatch({ t: 'profile', patch: { metroId } })
        // a signed-in person's home city is an account setting with a 30-day lock, saved only from the Account page; a guest just browses a city
        if (REMOTE && sref.current.profile?.guest) guestPick.metroId = metroId
        else if (REMOTE) run(market.profile({ metro_id: metroId }))
      },
      setRadius: (radius) => {
        dispatch({ t: 'profile', patch: { radius } })
        if (REMOTE && sref.current.profile?.guest) guestPick.radius = radius
        else if (REMOTE) run(market.profile({ radius_mi: radius }))
      },
      updatePrefs: (p, phone) => {
        dispatch({ t: 'profile', patch: { prefs: { ...sref.current.profile!.prefs, ...p }, ...(phone !== undefined ? { phone } : {}) } })
        if (REMOTE && phone !== undefined) run(market.profile({ phone }))
      },
      placeBid: (id, amount) => {
        const l = byId(id)
        const p = sref.current.profile
        if (!l || !p) return { ok: false, error: 'Listing not found' }
        const g = gate(l, Date.now())
        if (!g.ok) return { ok: false, error: g.reason }
        if (!Number.isFinite(amount) || amount !== Math.floor(amount)) return { ok: false, error: 'Enter a whole-dollar amount' }
        const low = currentPrice(l)
        if (l.bids.some((b) => b.haulerId === p.id && b.amount === low)) return { ok: false, error: 'You already have the lowest bid' }
        if (amount >= low) return { ok: false, error: `Bid must be under ${'$' + low}` }
        if (amount > maxNextBid(low, l.floor)) return { ok: false, error: `Beat the low bid by at least ${'$' + bidStep(low)} (2%). Bid ${'$' + maxNextBid(low, l.floor)} or less` }
        if (amount < l.floor) return { ok: false, error: `Lowest allowed bid is ${'$' + l.floor}` }
        optimistic({ t: 'bid', id, bid: { id: uid(), haulerId: p.id, haulerName: p.name, rating: 4.7, tier: p.tier, amount, at: Date.now() } })
        if (p.tier === 'crew') dispatch({ t: 'profile', patch: { featuredShown: p.featuredShown + 1 } })
        if (REMOTE) run(market.bid(id, amount), `Bid placed: ${'$' + amount}`)   // say it worked only after the server said so
        else toast(`Bid placed: ${'$' + amount}`, 'ok')
        return { ok: true }
      },
      buyNow: (id) => {
        const l = byId(id)
        if (!l) return { ok: false, error: 'Listing not found' }
        const g = gate(l, Date.now())
        if (!g.ok) return { ok: false, error: g.reason }
        if (l.bids.length) return { ok: false, error: 'Get It Now ended when bidding started' }
        optimistic({ t: 'buy', id, at: Date.now() })
        if (REMOTE) run(market.buy(id), `Job claimed for ${'$' + l.getItNow}`)   // say it worked only after the server said so
        else toast(`Job claimed for ${'$' + l.getItNow}`, 'ok')
        return { ok: true }
      },
      acceptBid: (id, bidId) => {
        optimistic({ t: 'accept', id, bidId, at: Date.now() })
        if (REMOTE) run(market.accept(id, bidId), 'Bid accepted. Hauler notified.')   // say it worked only after the server said so
        else toast('Bid accepted. Hauler notified.', 'ok')
      },
      reportListing: (id, reason, note) => {
        const p = sref.current.profile
        const l = byId(id)
        if (!p || !l) return { ok: false, error: 'Listing not found' }
        if (REMOTE && p.guest) return { ok: false, error: 'Sign in or create a free account to report a listing.' }
        if (l.ownerId === p.id) return { ok: false, error: 'You cannot report your own listing' }
        if (!['prohibited', 'scam', 'wrong_info', 'other'].includes(reason)) return { ok: false, error: 'Pick a reason for the report' }
        if ((p.reported ?? []).length >= 10) return { ok: false, error: 'You have sent a lot of reports. Try again tomorrow' }
        const mark = () => dispatch({ t: 'profile', patch: { reported: [...new Set([...(p.reported ?? []), id])] } })
        // connected: only counts as reported (and thanks the person) once the server has it, and the form stays open if it did not
        if (REMOTE) return { ok: true, done: once('report:' + id, () => run(market.report(id, reason, note).then(() => mark()), 'Thanks. We will review this listing.')) }
        mark()
        toast('Thanks. We will review this listing.', 'ok')
        return { ok: true }
      },
      setPhone: (phone) => {
        const digits = phone.replace(/\D/g, '')
        if (digits.length < 10 || digits.length > 15) return { ok: false, error: 'Enter a phone number with at least 10 digits' }
        dispatch({ t: 'profile', patch: { phone: phone.trim() } })
        if (REMOTE) run(market.profile({ phone: phone.trim() }))
        return { ok: true }
      },
      completeJob: (id, rating, review) => {
        const l = byId(id)
        if (!l || l.ownerId !== sref.current.profile?.id) return { ok: false, error: 'Listing not found' }
        if (!l.winner || (l.winner.status ?? 'hired') !== 'hired') return { ok: false, error: 'This job is not in the hired state' }
        if (!Number.isInteger(rating) || rating < 1 || rating > 5) return { ok: false, error: 'Rating must be 1 to 5' }
        optimistic({ t: 'complete', id, rating, review: review.trim().slice(0, 500) })
        if (REMOTE) return { ok: true, done: once('rate:' + id, () => run(market.outcome(id, { action: 'complete', rating, review: review.trim().slice(0, 500) }), 'Thanks! Your rating was saved')) }
        toast('Thanks! Your rating was saved', 'ok')
        return { ok: true }
      },
      reportNoShow: (id) => {
        const l = byId(id)
        if (!l || l.ownerId !== sref.current.profile?.id) return { ok: false, error: 'Listing not found' }
        if (!l.winner || (l.winner.status ?? 'hired') !== 'hired') return { ok: false, error: 'This job is not in the hired state' }
        if (!noShowOpen(l.pickupOn, l.winner.at, Date.now())) return { ok: false, error: 'You can report a no-show once the pickup day was at least 2 days ago (48 hours after hiring if any day was chosen)' }
        optimistic({ t: 'reopen', id, now: Date.now() })
        if (REMOTE) run(market.outcome(id, { action: 'no_show' }), 'Reported. Your job is open again for 24 hours and the other bids are still there')
        else toast('Reported. Your job is open again for 24 hours and the other bids are still there', 'ok')
        return { ok: true }
      },
      haulerCancel: (id) => {
        const l = byId(id)
        const p = sref.current.profile
        if (!l || !p || l.winner?.haulerId !== p.id || (l.winner.status ?? 'hired') !== 'hired') return { ok: false, error: 'This job is not in the hired state for you' }
        // no strike when the customer refused a price change for a bigger pile
        const late = lateCancel(l.pickupOn, l.winner.at, Date.now()) && l.adjustment?.status !== 'declined'
        optimistic({ t: 'reopen', id, now: Date.now() })
        // connected: the server says whether it was a strike (late, or the fourth drop in 30 days), so the message is never wrong
        if (REMOTE) run(market.outcome(id, { action: 'hauler_cancel' }).then((r: any) => { toast(r?.struck ? 'Cancelled. That counts as a strike' : 'Cancelled with no strike. The job is open again', r?.struck ? 'warn' : 'ok') }))
        if (late && !REMOTE) dispatch({ t: 'profile', patch: { strikes: (p.strikes ?? 0) + 1 } })
        if (!REMOTE) toast(late ? 'Cancelled. That was late, so it counts as a strike' : 'Cancelled with no strike. The job is open again', late ? 'warn' : 'ok')
        return { ok: true }
      },
      requestAdjustment: (id, amount, note) => {
        const l = byId(id)
        const p = sref.current.profile
        if (!l || !p || l.winner?.haulerId !== p.id || (l.winner.status ?? 'hired') !== 'hired') return { ok: false, error: 'This job is not in the hired state for you' }
        if (l.adjustment) return { ok: false, error: 'A price change was already asked for on this job' }
        if (note.trim().length < 10) return { ok: false, error: 'Explain what changed, in at least 10 characters' }
        if (!Number.isFinite(amount) || amount !== Math.floor(amount) || amount < l.winner.amount + OFFER_MIN_OVER || amount > l.winner.amount * 2) return { ok: false, error: `A price change must be at least ${'$' + OFFER_MIN_OVER} more and at most double the hired price` }
        optimistic({ t: 'adjustReq', id, amount, note: note.trim().slice(0, 500), at: Date.now() })
        if (REMOTE) return { ok: true, done: once('adj:' + id, () => run(market.outcome(id, { action: 'adjust_request', amount_cents: Math.round(amount * 100), note: note.trim().slice(0, 500) }), 'Sent. The price only changes if the customer says yes')) }
        toast('Sent. The price only changes if the customer says yes', 'ok')
        return { ok: true }
      },
      answerAdjustment: (id, accept) => {
        const l = byId(id)
        if (!l || l.ownerId !== sref.current.profile?.id) return { ok: false, error: 'Listing not found' }
        if (l.adjustment?.status !== 'pending') return { ok: false, error: 'There is no price change waiting for an answer' }
        optimistic({ t: 'adjustAns', id, accept })
        if (REMOTE) run(market.outcome(id, { action: 'adjust_answer', accept }), accept ? 'Price change accepted' : 'Declined. The hired price stands')
        else toast(accept ? 'Price change accepted' : 'Declined. The hired price stands', 'ok')
        return { ok: true }
      },
      contestNoShow: (id, note) => {
        if (!REMOTE) return { ok: false, error: 'Disputes are sent to the Junk Junkies team once the site is live.' }
        return { ok: true, done: once('contest:' + id, () => run(market.outcome(id, { action: 'contest_no_show', note: note.trim().slice(0, 500) }), 'Sent. The Junk Junkies team will look at it')) }
      },
      reportCustomerNoShow: (id) => {
        const l = byId(id)
        const p = sref.current.profile
        if (!l || !p || l.winner?.haulerId !== p.id || (l.winner.status ?? 'hired') !== 'hired') return { ok: false, error: 'This job is not in the hired state for you' }
        if (!customerNoShowOpen(l.pickupOn, l.winner.at, Date.now())) return { ok: false, error: 'You can report this on the pickup day, or 48 hours after hiring if the customer chose any day' }
        optimistic({ t: 'custNoShow', id })
        if (REMOTE) run(market.outcome(id, { action: 'customer_no_show' }), 'Reported. The customer gets a strike')
        else toast('Reported. The customer gets a strike', 'ok')
        return { ok: true }
      },
      cancelListing: (id) => {
        const l = byId(id)
        if (!l || l.ownerId !== sref.current.profile?.id) return { ok: false, error: 'Listing not found' }
        if (l.status !== 'open') return { ok: false, error: 'This job has already ended' }
        if (l.bids.length) return { ok: false, error: 'Haulers have already bid, so this job cannot be cancelled. You can accept a bid or let it end' }
        optimistic({ t: 'cancel', id })
        if (REMOTE) run(market.cancel(id), 'Job cancelled')
        else toast('Job cancelled', 'ok')
        return { ok: true }
      },
      makeOffer: (id, amount, note) => {
        const l = byId(id)
        const p = sref.current.profile
        if (!l || !p) return { ok: false, error: 'Listing not found' }
        const g = gate(l, Date.now())
        if (!g.ok) return { ok: false, error: g.reason }
        if (l.bids.length) return { ok: false, error: 'Offers are only possible while a job has no bids' }
        if (!Number.isFinite(amount) || amount !== Math.floor(amount)) return { ok: false, error: 'Enter a whole-dollar amount' }
        if (amount < l.getItNow + OFFER_MIN_OVER) return { ok: false, error: `An offer must be at least ${'$' + OFFER_MIN_OVER} above the Get It Now price. At or under ${'$' + l.getItNow}, just bid` }
        if (amount > l.getItNow * OFFER_MAX_MULT) return { ok: false, error: `That is more than ${OFFER_MAX_MULT} times the asking price` }
        const prev = l.offers?.find((o) => o.haulerId === p.id)
        if (prev?.status === 'declined' && amount <= prev.amount) return { ok: false, error: 'The customer declined that offer. Offer a higher amount' }
        optimistic({ t: 'offer', id, offer: { id: uid(), haulerId: p.id, haulerName: p.name, rating: 4.7, tier: p.tier, amount, note: note.trim().slice(0, 280), at: Date.now(), status: 'pending' } })
        if (REMOTE) return { ok: true, done: once('offer:' + id, () => run(market.offer(id, amount, note.trim().slice(0, 280)), `Offer sent: ${'$' + amount}. The customer will be alerted.`)) }   // say it worked only after the server said so
        toast(`Offer sent: ${'$' + amount}. The customer will be alerted.`, 'ok')
        return { ok: true }
      },
      answerOffer: (id, offerId, accept) => {
        optimistic({ t: 'offerAnswer', id, offerId, accept, at: Date.now() })
        const msg = accept ? 'Offer accepted. Hauler notified.' : 'Offer declined. Hauler notified.'
        if (REMOTE) run(market.answerOffer(id, offerId, accept), msg)
        else toast(msg, 'ok')
      },
      raisePrice: (id, price) => {
        const l = byId(id)
        if (!l || l.ownerId !== sref.current.profile?.id) return { ok: false, error: 'Listing not found' }
        if (l.bids.length) return { ok: false, error: 'You cannot change the price after a bid has come in' }
        if (!Number.isFinite(price) || price !== Math.floor(price)) return { ok: false, error: 'Enter a whole-dollar amount' }
        if (price < l.getItNow + OFFER_MIN_OVER) return { ok: false, error: `The new price must be at least ${'$' + OFFER_MIN_OVER} higher` }
        if (price > l.getItNow * RAISE_MAX_MULT) return { ok: false, error: `The new price cannot be more than ${RAISE_MAX_MULT} times the old one` }
        optimistic({ t: 'raise', id, price, now: Date.now() })
        const msg = `Price raised to ${'$' + price}. Haulers have at least 24 more hours.`
        if (REMOTE) return { ok: true, done: once('raise:' + id, () => run(market.raise(id, price), msg)) }
        toast(msg, 'ok')
        return { ok: true }
      },
      postListing: (d) => {
        if (REMOTE) {
          // connected mode: upload the photos, send the job, wait for the real id. Nothing is faked on screen.
          return (async () => {
            if (d.getItNow < MIN_PRICE) throw new Error(`The minimum price is ${'$' + MIN_PRICE}`)
            try {
              if (d.phone) await market.profile({ phone: d.phone })
              const photos = await Promise.all(d.photos.map((u) => (u.startsWith('data:') ? uploadPhoto(u) : Promise.resolve(u))))
              const hours = Math.min(72, Math.max(2, Math.ceil((d.endsAt - Date.now()) / 3600000)))
              const draftKey = JSON.stringify([d.title, d.desc, d.metroId, d.getItNow, d.category, d.size, d.access])
              if (postDraft.key !== draftKey) { postDraft.key = draftKey; postDraft.token = uid() + uid() }   // the same form sent again keeps its token, so a retry cannot post twice
              const out = await market.post({
                client_token: postDraft.token,
                title: d.title, description: d.desc, category: d.category, size: d.size, access: d.access, metro_id: d.metroId,
                get_it_now_cents: Math.round(d.getItNow * 100), hours, photos, special: d.special ?? [],
                pickup_on: d.pickupOn ?? null, auto_accept_cents: d.autoAccept === undefined ? null : Math.round(d.autoAccept * 100), digest: d.digest === true,
                commercial_company: d.commercial?.company ?? null, recurrence: d.commercial?.recurring ?? null,
              })
              postDraft.key = ''
              await sync()
              return out.listing.id
            } catch (e) {
              throw new Error(e instanceof ApiFail ? e.message : 'Something went wrong. Try again.')
            }
          })()
        }
        const m = metroById(d.metroId)
        const p = sref.current.profile!
        if (d.getItNow < MIN_PRICE) throw new Error(`The minimum price is ${'$' + MIN_PRICE}`)
        if (sref.current.listings.filter((x) => x.ownerId === p.id && x.status === 'open').length >= (p.role === 'commercial' ? 50 : MAX_OPEN)) throw new Error('You have too many open jobs. Cancel one with no bids or wait for some to finish')
        const r = Math.random
        const listing: Listing = {
          id: uid(), title: d.title, desc: d.desc, category: d.category, size: d.size, access: d.access, photos: d.photos,
          area: 'Your area', city: m.city, region: m.region, country: m.country,
          lat: m.lat + (r() - 0.5) * 0.08, lng: m.lng + (r() - 0.5) * 0.08,
          createdAt: Date.now(), endsAt: d.endsAt, getItNow: d.getItNow, floor: floorFor(d.getItNow), bids: [], status: 'open',
          ownerId: p.id, ownerName: p.company || p.name, commercial: d.commercial,
          special: d.special, pickupOn: d.pickupOn, autoAccept: d.autoAccept, digest: d.digest,
        }
        dispatch({ t: 'post', listing })
        // a couple of simulated haulers react quickly so the demo feels alive
        const bidFor = (delay: number, frac: number) =>
          setTimeout(() => {
            const h = FAKE_HAULERS[Math.floor(Math.random() * FAKE_HAULERS.length)]
            const amt = Math.max(listing.floor, Math.round((listing.getItNow * frac) / 5) * 5)
            dispatch({ t: 'bid', id: listing.id, bid: { id: uid(), haulerId: h.id, haulerName: h.name, rating: h.rating, tier: h.tier, amount: amt, at: Date.now() } })
            toast(`New bid on "${listing.title}": ${'$' + amt}`, 'info')
          }, delay)
        const want = suggestedPrice(d.size, d.category, d.access)
        if (DEMO && priceVerdict(d.getItNow, want) === 'good') {
          bidFor(9000, 0.88)
          bidFor(22000, 0.76)
        } else if (DEMO) {
          // the price is too low for anyone to bid, so a hauler asks for a fair price instead
          const offerFor = (delay: number, amount: number, note: string) =>
            setTimeout(() => {
              const cur = sref.current.listings.find((x) => x.id === listing.id)
              if (!cur || cur.status !== 'open' || cur.bids.length) return
              const h = FAKE_HAULERS[Math.floor(Math.random() * FAKE_HAULERS.length)]
              dispatch({ t: 'offer', id: listing.id, offer: { id: uid(), haulerId: h.id, haulerName: h.name, rating: h.rating, tier: h.tier, amount, note, at: Date.now(), status: 'pending' } })
              toast(`${h.name} sent an offer on "${listing.title}": ${'$' + amount}`, 'info')
            }, delay)
          offerFor(10000, Math.min(Math.max(d.getItNow + 10, want), d.getItNow * OFFER_MAX_MULT), 'Happy to do it today. This price covers the dump fee and fuel.')
          offerFor(24000, Math.min(Math.max(d.getItNow + 20, Math.round((want * 0.9) / 5) * 5), d.getItNow * OFFER_MAX_MULT), 'Can pick up tomorrow morning, two-person crew.')
        }
        return listing.id
      },
      addCrew: (name, role) => {
        const crew = sref.current.profile!.crew
        if (crew.length >= 5 || !name.trim()) return
        const c: CrewMember = { id: uid(), name: name.trim(), role: role.trim() || 'Hauler', bids: Math.floor(Math.random() * 10), won: Math.floor(Math.random() * 6) }
        dispatch({ t: 'profile', patch: { crew: [...crew, c] } })
      },
      removeCrew: (id) => dispatch({ t: 'profile', patch: { crew: sref.current.profile!.crew.filter((c) => c.id !== id) } }),
      setNote: (id, note) => dispatch({ t: 'note', id, note }),
      resetDemo: () => dispatch({ t: 'reset', now: Date.now() }),
    }
  }, [state, profile, now, toasts, distance, maxRadius, gate, toast, sync, run, focusJob])

  return <C.Provider value={value}>{children}</C.Provider>
}
