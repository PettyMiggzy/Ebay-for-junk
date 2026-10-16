/**
 * Client for the Junk Junkies server (the /api routes). The site only talks to it when built with VITE_REMOTE=1.
 * Without that it keeps running on the local demo data, so the preview and the ad video are not affected.
 */
import { EMAIL_CONSENT } from './legal'
export const REMOTE = import.meta.env?.VITE_REMOTE === '1'

export type ServerAccount = { id: string; email: string; name: string; role: string }

export type ServerDumpster = { id: string; company: string; tagline: string; about: string; phone: string; website: string; metro_ids: string[]; delivery_cents: number; extra_day_cents: number; discount_ok: boolean; discount_pct: number; photo_url: string | null; gallery?: string[]; published?: boolean; sizes: { yards: number; price_cents: number; rental_days: number; included_tons: number }[] }
export type ServerLead = { id: string; name: string; phone: string | null; email: string | null; metro_id: string; yards: number | null; needed_by: string | null; message: string | null; created_at: string }

export class ApiFail extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message)
  }
}

/**
 * A time limit that works on every phone: the browser's built-in timeout shortcut only exists from iOS 16 / Safari 16, and the iPhone app supports iOS 15.
 * Call clear() once the whole answer has been read, so a slow body is cut off too.
 */
export function timeLimit(ms: number): { signal: AbortSignal; clear: () => void } {
  const c = new AbortController()
  const t = setTimeout(() => c.abort(), ms)
  return { signal: c.signal, clear: () => clearTimeout(t) }
}

/** Call the server. Sends the sign-in cookie, and turns the server's error JSON into an ApiFail with its plain-English message. */
async function call<T>(path: string, method: 'GET' | 'POST' | 'PUT' | 'DELETE', payload?: unknown): Promise<T> {
  const tm = timeLimit(20000)   // a stalled connection ends with a plain message instead of waiting forever
  try {
  let res: Response
  try {
    res = await fetch('/api' + path, {
      method,
      credentials: 'same-origin',
      headers: payload === undefined ? undefined : { 'content-type': 'application/json' },
      body: payload === undefined ? undefined : JSON.stringify(payload),
      signal: tm.signal,
    })
  } catch {
    throw new ApiFail(0, 'offline', 'Could not reach the server. Check your connection and try again.')
  }
  let parsed = true
  const data = await res.json().catch(() => { parsed = false; return {} })
  // a body that stalled or was cut off is a failed request, not an empty success
  if (res.ok && !parsed) throw new ApiFail(0, 'offline', 'Could not reach the server. Check your connection and try again.')
  if (!res.ok) throw new ApiFail(res.status, typeof data?.error === 'string' ? data.error : 'error', data?.message ?? 'Something went wrong. Try again.')
  return data as T
  } finally { tm.clear() }
}

export const auth = {
  status: () => call<{ enabled: boolean; signedIn: boolean }>('/auth/status', 'GET'),
  login: (email: string, password: string) => call<{ account: ServerAccount }>('/auth/login', 'POST', { email, password }),
  signup: (b: { email: string; password: string; name: string; role: 'customer' | 'hauler' | 'commercial' | 'dumpster'; metro_id: string; radius_mi?: number; alerts: boolean; terms_version: string }) =>
    call<{ account: ServerAccount }>('/auth/signup', 'POST', { ...b, terms: true }),
  verify: (token: string) => call<{ verified: boolean }>('/auth/verify', 'POST', { token }),
  resend: () => call<{ sent: boolean }>('/auth/resend', 'POST', {}),
  forgot: (email: string) => call<{ message: string }>('/auth/forgot', 'POST', { email }),
  reset: (token: string, password: string) => call<{ ok: boolean }>('/auth/reset', 'POST', { token, password }),
  changePassword: (current: string, next: string) => call<{ ok: boolean }>('/auth/password', 'POST', { current, next }),
  deleteAccount: (password: string) => call<{ ok: boolean }>('/me/delete', 'POST', { password, confirm: 'DELETE' }),
  logout: () => call<{ ok: boolean }>('/auth/logout', 'POST', {}),
}

/** The wording shown beside the email box; the server stores it with the consent record. */
const ALERT_TEXT = EMAIL_CONSENT
const cents = (dollars: number) => Math.round(dollars * 100)
export interface ServerAutoBid { listing_id: string; floor_cents: number; active: boolean; note: string | null; title: string; ends_at: string; low_cents: number | null; leading: boolean }
export type ServerPriceGuide = { enough: false } | { enough: true; jobs: number; median_cents: number; low_cents: number; high_cents: number; category: string; city: string }
export const job = (id: string) => `/listings/${encodeURIComponent(id)}`

/** Calls for the signed-in marketplace. Money goes to the server in whole cents. */
export const market = {
  view: (job?: string | null) => call<{ signedIn: boolean; me: any; listings: any[] }>('/view' + (job ? `?job=${encodeURIComponent(job)}` : ''), 'GET'),
  bid: (id: string, dollars: number) => call(job(id) + '/bids', 'POST', { amount_cents: cents(dollars) }),
  buy: (id: string) => call(job(id) + '/buy', 'POST', {}),
  accept: (id: string, bidId: string) => call(job(id) + '/accept', 'POST', { bid_id: bidId }),
  cancel: (id: string) => call(job(id) + '/cancel', 'POST', {}),
  offer: (id: string, dollars: number, note: string) => call(job(id) + '/offers', 'POST', { amount_cents: cents(dollars), note }),
  answerOffer: (id: string, offerId: string, accept: boolean) => call(job(id) + `/offers/${encodeURIComponent(offerId)}`, 'PUT', { action: accept ? 'accept' : 'decline' }),
  raise: (id: string, dollars: number) => call(job(id) + '/price', 'PUT', { price_cents: cents(dollars) }),
  outcome: (id: string, body: Record<string, unknown>) => call(job(id) + '/outcome', 'POST', body),
  report: (id: string, reason: string, note: string) => call(job(id) + '/report', 'POST', { reason, note }),
  watch: (id: string, on: boolean) => call(`/watch/${encodeURIComponent(id)}`, on ? 'PUT' : 'DELETE', on ? {} : undefined),
  profile: (b: Record<string, unknown>) => call('/me', 'PUT', b),
  contact: (id: string) => call<{ contact: { counterpart: string; name: string; phone: string | null; email: string | null } }>(job(id) + '/contact', 'GET'),
  haulerProfile: (b: Record<string, unknown>) => call('/me/hauler', 'PUT', b),
  dumpsters: (q: { metro?: string; yards?: number } = {}) => call<{ companies: ServerDumpster[] }>('/dumpsters' + (q.metro || q.yards ? `?${new URLSearchParams({ ...(q.metro ? { metro: q.metro } : {}), ...(q.yards ? { yards: String(q.yards) } : {}) })}` : ''), 'GET'),
  dumpster: (id: string) => call<{ company: ServerDumpster }>(`/dumpsters/${id}`, 'GET'),
  dumpsterLead: (id: string, b: { name: string; phone: string; email: string; metro_id: string; yards: number; needed_by: string | null; message: string }) => call(`/dumpsters/${id}/leads`, 'POST', b),
  myDumpster: () => call<{ company: ServerDumpster | null; leads: ServerLead[] }>('/me/dumpster', 'GET'),
  saveMyDumpster: (b: unknown) => call<{ company: ServerDumpster | null; leads: ServerLead[] }>('/me/dumpster', 'PUT', b),
  billingConfig: () => call<{ applicationId: string; locationId: string; sandbox: boolean }>('/billing/config', 'GET'),
  subscribe: (plan: 'hauler' | 'pro' | 'crew' | 'partner', source_id: string, verification_token?: string) => call<{ plan: string; status: string }>('/billing/subscribe', 'POST', { plan, source_id, verification_token }),
  cancelPlan: () => call<{ ok: true }>('/billing/cancel', 'POST', {}),
  changeCard: (source_id: string, verification_token?: string) => call<{ ok: true }>('/billing/card', 'POST', { source_id, verification_token }),
  checkout: (plan: 'hauler' | 'pro' | 'crew' | 'partner') => call<{ url: string }>('/billing/checkout', 'POST', { plan }),
  portal: () => call<{ url: string }>('/billing/portal', 'POST', {}),
  reportPage: (kind: 'hauler' | 'dumpster', id: string, reason: string, note: string) => call(`/${kind === 'hauler' ? 'haulers' : 'dumpsters'}/${encodeURIComponent(id)}/report`, 'POST', { reason, note }),
  block: (b: { account_id?: string; listing_id?: string }) => call('/me/blocks', 'POST', b),
  blocks: () => call<{ blocks: { id: string; name: string; created_at: string }[] }>('/me/blocks', 'GET'),
  unblock: (id: string) => call(`/me/blocks/${encodeURIComponent(id)}`, 'DELETE'),
  autoBids: () => call<{ autobids: ServerAutoBid[] }>('/me/autobids', 'GET'),
  priceGuide: (id: string) => call<{ guide: ServerPriceGuide }>(job(id) + '/priceguide', 'GET'),
  setAutoBid: (id: string, floorDollars: number) => call(job(id) + '/autobid', 'PUT', { floor_cents: cents(floorDollars) }),
  clearAutoBid: (id: string) => call(job(id) + '/autobid', 'DELETE'),
  areas: (areas: { metro_id: string; radius_mi: number }[]) => call('/me/areas', 'PUT', { areas }),
  channel: (channel: 'email' | 'sms', enabled: boolean, address: string) => call('/me/channels', 'PUT', { channel, enabled, address, consent_text: ALERT_TEXT }),
  addSearch: (b: Record<string, unknown>) => call('/me/searches', 'POST', b),
  searchAlerts: (id: string, alerts: boolean) => call(`/me/searches/${encodeURIComponent(id)}`, 'PUT', { alerts }),
  removeSearch: (id: string) => call(`/me/searches/${encodeURIComponent(id)}`, 'DELETE'),
  post: (b: Record<string, unknown>) => call<{ listing: { id: string } }>('/listings', 'POST', b),
}

/** Send one shrunk photo to the server and get back the address to store on the job. */
export async function uploadPhoto(dataUrl: string): Promise<string> {
  const blob = await (await fetch(dataUrl)).blob()
  const tm = timeLimit(45000)   // a stalled upload ends with a message; the form and photos stay
  try {
    let res: Response
    try {
      res = await fetch('/api/uploads', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': blob.type || 'image/jpeg' }, body: blob, signal: tm.signal })
    } catch {
      throw new ApiFail(0, 'offline', 'Could not reach the server. Check your connection and try again.')
    }
    const data = await res.json().catch(() => ({}))
    if (!res.ok || typeof data.url !== 'string') throw new ApiFail(res.status, 'upload_failed', data?.message ?? 'The photo could not be uploaded. Try a smaller one.')
    return data.url
  } finally { tm.clear() }
}
