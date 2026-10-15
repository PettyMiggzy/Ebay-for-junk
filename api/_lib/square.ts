/**
 * Square billing: subscriptions through the Square Subscriptions API. Nothing here charges anyone until the owner sets
 * billing_open (node scripts/billing.mjs on) AND puts the Square settings in the server .env:
 *   SQUARE_ACCESS_TOKEN           production access token of the Square application
 *   SQUARE_APPLICATION_ID         the application id (public; the card form needs it)
 *   SQUARE_LOCATION_ID            the seller location the subscriptions belong to
 *   SQUARE_WEBHOOK_SIGNATURE_KEY  signature key of the webhook subscription
 *   SQUARE_WEBHOOK_URL            the exact webhook address registered in Square (default SITE_URL/api/billing/webhook)
 *   SQUARE_ENV                    "sandbox" for testing, otherwise production
 * Flow (chosen because Square's hosted payment link cannot be tagged with our user): the browser tokenizes the card with
 * Square's Web Payments SDK (card details never touch our server), we create the Square customer (reference_id = our
 * account id), save the card on file, and create the subscription. Square charges the card monthly.
 * Plans are found by name in the Square catalog, so no ids go in settings.
 */
import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import type { Db } from './db.js'
import { ApiError } from './errors.js'
import { billingOpen, type Plan } from './billing.js'

export const SQUARE_PLANS: Record<Plan, { variation: string; role: string[] }> = {
  hauler: { variation: 'Junk Junkies Hauler monthly', role: ['hauler'] },
  pro: { variation: 'Junk Junkies Pro monthly', role: ['hauler'] },
  crew: { variation: 'Junk Junkies Crew monthly', role: ['hauler'] },
  partner: { variation: 'Junk Junkies Dumpster partner monthly', role: ['dumpster'] },
}

type Fetch = typeof fetch
let fetcher: Fetch = (...a) => fetch(...a)
/** Tests replace the network with a fake Square. */
export const setSquareFetch = (f: Fetch | null) => { fetcher = f ?? ((...a) => fetch(...a)) }

const base = () => process.env.SQUARE_API_BASE || (process.env.SQUARE_ENV === 'sandbox' ? 'https://connect.squareupsandbox.com' : 'https://connect.squareup.com')
export const squareConfigured = () => !!(process.env.SQUARE_ACCESS_TOKEN && process.env.SQUARE_LOCATION_ID && process.env.SQUARE_APPLICATION_ID)

async function square<T>(path: string, method: 'GET' | 'POST' | 'PUT', body?: unknown): Promise<T> {
  const token = process.env.SQUARE_ACCESS_TOKEN
  if (!token) throw new ApiError(501, 'billing_not_configured', 'Payments are not set up yet.')
  const res = await fetcher(base() + path, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const data = (await res.json().catch(() => ({}))) as any
  if (!res.ok) {
    const first = data?.errors?.[0]
    console.error('square error', res.status, first?.category, first?.code, first?.detail)
    // card problems are the customer's to fix: say so plainly, nothing else is passed on
    if (first?.category === 'PAYMENT_METHOD_ERROR') throw new ApiError(402, 'card_declined', 'Your card was declined. Try another card.')
    throw new ApiError(502, 'billing_error', 'The payment service had a problem. Try again in a minute.')
  }
  return data as T
}

const key = (...parts: string[]) => createHash('sha256').update(parts.join('|')).digest('hex').slice(0, 40)

/** What the browser card form needs. The application id and location id are public values. */
export function squarePublicConfig() {
  if (!squareConfigured()) throw new ApiError(501, 'billing_not_configured', 'Payments are not set up yet.')
  return { applicationId: process.env.SQUARE_APPLICATION_ID!, locationId: process.env.SQUARE_LOCATION_ID!, sandbox: process.env.SQUARE_ENV === 'sandbox' }
}

let variationCache: { at: number; byName: Record<string, string> } | null = null
async function variationId(plan: Plan): Promise<string> {
  if (!variationCache || Date.now() - variationCache.at > 600_000) {
    const byName: Record<string, string> = {}
    let cursor: string | undefined
    for (let i = 0; i < 10; i++) {
      const r = await square<{ objects?: any[]; cursor?: string }>(`/v2/catalog/list?types=SUBSCRIPTION_PLAN_VARIATION${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`, 'GET')
      for (const o of r.objects ?? []) if (!o.is_deleted && o.subscription_plan_variation_data?.name) byName[o.subscription_plan_variation_data.name] = o.id
      cursor = r.cursor
      if (!cursor) break
    }
    variationCache = { at: Date.now(), byName }
  }
  const id = variationCache.byName[SQUARE_PLANS[plan].variation]
  if (!id) { variationCache = null; throw new ApiError(502, 'billing_error', 'That plan is not available right now.') }
  return id
}

/** Square's subscription status in the words apply_subscription uses. Only ACTIVE counts as paid. */
export const mapStatus = (s: unknown) => ({ ACTIVE: 'active', PENDING: 'pending', PAUSED: 'paused' } as Record<string, string>)[String(s)] ?? 'canceled'

async function accountEmailName(db: Db, accountId: string) {
  const a = (await db.query<{ email: string; name: string; role: string }>('select email, name, role from jj.accounts where id = $1', [accountId]))[0]
  if (!a) throw new ApiError(404, 'account_not_found', 'Account not found.')
  return a
}

async function ensureCustomer(db: Db, accountId: string, a: { email: string; name: string }): Promise<string> {
  const have = (await db.query<{ stripe_customer_id: string }>("select stripe_customer_id from jj.billing_customers where account_id = $1 and provider = 'square'", [accountId]))[0]
  if (have) return have.stripe_customer_id
  const c = await square<{ customer?: { id: string } }>('/v2/customers', 'POST', { idempotency_key: key('customer', accountId), given_name: a.name.slice(0, 60), email_address: a.email, reference_id: accountId })
  if (!c.customer?.id) throw new ApiError(502, 'billing_error', 'The payment service had a problem. Try again in a minute.')
  await db.query("insert into jj.billing_customers (account_id, stripe_customer_id, provider) values ($1,$2,'square') on conflict (account_id) do nothing", [accountId, c.customer.id])
  return (await db.query<{ stripe_customer_id: string }>('select stripe_customer_id from jj.billing_customers where account_id = $1', [accountId]))[0].stripe_customer_id
}

const tokenOk = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9:_\-.]{8,200}$/.test(v)

async function saveCard(customerId: string, sourceId: string, verification: unknown): Promise<string> {
  const r = await square<{ card?: { id: string } }>('/v2/cards', 'POST', {
    idempotency_key: key('card', sourceId), source_id: sourceId, card: { customer_id: customerId },
    ...(tokenOk(verification) ? { verification_token: verification } : {}),
  })
  if (!r.card?.id) throw new ApiError(502, 'billing_error', 'The payment service had a problem. Try again in a minute.')
  return r.card.id
}

/** Practice mode: accounts listed in BILLING_TEST_EMAILS (comma separated) can try paying while paid plans are still closed for everyone else. */
export const isBillingTester = (email: string) => (process.env.BILLING_TEST_EMAILS ?? '').toLowerCase().split(',').map((s) => s.trim()).filter(Boolean).includes(email.toLowerCase())

/** Subscribe the signed-in account to a plan with a card the browser tokenized. */
export async function subscribe(db: Db, accountId: string, plan: unknown, sourceId: unknown, verification?: unknown): Promise<{ plan: string; status: string }> {
  const a = await accountEmailName(db, accountId)
  if (!(await billingOpen(db)) && !isBillingTester(a.email)) throw new ApiError(403, 'billing_not_open', 'Paid plans are not open yet. Everything is free while we launch.')
  if (typeof plan !== 'string' || !Object.hasOwn(SQUARE_PLANS, plan)) throw new ApiError(400, 'bad_plan', 'Choose a plan.')
  if (!tokenOk(sourceId)) throw new ApiError(400, 'bad_card', 'The card details were not accepted. Try again.')
  const p = SQUARE_PLANS[plan as Plan]
  if (!p.role.includes(a.role)) throw new ApiError(400, 'wrong_account_type', plan === 'partner' ? 'The partner listing is for dumpster rental accounts.' : 'Plans are for hauler accounts.')
  const { requireVerified } = await import('./localauth.js')
  await requireVerified(db, accountId)
  const live = (await db.query("select 1 from jj.subscriptions where account_id = $1 and status in ('active','trialing','past_due')", [accountId]))[0]
  if (live) throw new ApiError(409, 'already_subscribed', 'You already have a plan. Cancel it first to pick another.')
  const variation = await variationId(plan as Plan)
  const customer = await ensureCustomer(db, accountId, a)
  const card = await saveCard(customer, sourceId, verification)
  const day = new Date().toISOString().slice(0, 10)
  const s = await square<{ subscription?: { id: string; status: string; charged_through_date?: string } }>('/v2/subscriptions', 'POST', {
    idempotency_key: key('sub', accountId, plan, day), location_id: process.env.SQUARE_LOCATION_ID, plan_variation_id: variation,
    customer_id: customer, card_id: card, source: { name: 'Junk Junkies' },
  })
  if (!s.subscription?.id) throw new ApiError(502, 'billing_error', 'The payment service had a problem. Try again in a minute.')
  const status = mapStatus(s.subscription.status)
  await db.query("update jj.billing_customers set provider = 'square' where account_id = $1", [accountId])
  const r = (await db.query<{ r: string }>('select jj.apply_subscription($1,$2,$3,$4,$5,$6,$7) as r', [accountId, plan, status, customer, s.subscription.id, null, 0]))[0].r
  await db.query("update jj.subscriptions set provider = 'square' where account_id = $1", [accountId])
  if (typeof r === 'string' && r.startsWith('ignored')) {
    // a second sign-up raced the first (two taps, two tabs): the account already has a plan, so stop the extra subscription instead of billing it
    await square(`/v2/subscriptions/${encodeURIComponent(s.subscription.id)}/cancel`, 'POST', {}).catch(() => undefined)
    throw new ApiError(409, 'already_subscribed', 'You already have a plan. Cancel it first to pick another.')
  }
  return { plan, status }
}

async function mySub(db: Db, accountId: string) {
  const s = (await db.query<{ stripe_subscription_id: string; provider: string; stripe_customer_id: string }>("select stripe_subscription_id, provider, stripe_customer_id from jj.subscriptions where account_id = $1 and status in ('active','trialing','past_due') and provider = 'square'", [accountId]))[0]
  if (!s) throw new ApiError(404, 'no_subscription', 'You have no subscription to manage.')
  return s
}

/** Cancel at the end of the paid month. The plan stays until Square reports the subscription has ended. */
export async function cancelSubscription(db: Db, accountId: string): Promise<{ ok: true }> {
  const s = await mySub(db, accountId)
  await square(`/v2/subscriptions/${encodeURIComponent(s.stripe_subscription_id)}/cancel`, 'POST', {})
  return { ok: true }
}

/** Put a new card on the subscription. */
export async function changeCard(db: Db, accountId: string, sourceId: unknown, verification?: unknown): Promise<{ ok: true }> {
  if (!tokenOk(sourceId)) throw new ApiError(400, 'bad_card', 'The card details were not accepted. Try again.')
  const s = await mySub(db, accountId)
  const card = await saveCard(s.stripe_customer_id, sourceId, verification)
  await square(`/v2/subscriptions/${encodeURIComponent(s.stripe_subscription_id)}`, 'PUT', { subscription: { card_id: card } })
  return { ok: true }
}

/** Square signs notificationUrl + raw body with HMAC-SHA256 and sends it base64 in x-square-hmacsha256-signature (same method as Square's own SDK helper). */
export function verifySquareSignature(raw: string, header: string | null, signatureKey: string | undefined, url: string | undefined): boolean {
  if (!signatureKey || !url || !header) return false
  const want = createHmac('sha256', signatureKey).update(url + raw).digest('base64')
  return want.length === header.length && timingSafeEqual(Buffer.from(want), Buffer.from(header))
}

export const squareWebhookUrl = () => process.env.SQUARE_WEBHOOK_URL || (process.env.SITE_URL ? `${process.env.SITE_URL}/api/billing/webhook` : undefined)

/** One verified Square event. Remembered only after it worked, so a failure is retried. */
export async function handleSquareEvent(db: Db, ev: { event_id?: string; type?: string; created_at?: string; data?: { object?: { subscription?: any } } }): Promise<string> {
  if (typeof ev.event_id !== 'string' || typeof ev.type !== 'string') return 'ignored'
  if ((await db.query('select 1 from jj.stripe_events where id = $1', [ev.event_id])).length) return 'duplicate'
  let result = 'ignored'
  const sub = ev.data?.object?.subscription
  if ((ev.type === 'subscription.created' || ev.type === 'subscription.updated') && sub && typeof sub.id === 'string') {
    // only subscriptions this site created are known; anything else in the Square account is not ours to touch
    const mine = (await db.query<{ account_id: string; tier: string; stripe_customer_id: string }>("select account_id, tier, stripe_customer_id from jj.subscriptions where stripe_subscription_id = $1 and provider = 'square'", [sub.id]))[0]
    if (!mine) result = 'ignored: unknown subscription'
    else if (sub.customer_id !== mine.stripe_customer_id) result = 'ignored: customer mismatch'
    else {
      const at = Date.parse(String(ev.created_at))
      const r = (await db.query<{ r: string }>('select jj.apply_subscription($1,$2,$3,$4,$5,$6,$7) as r', [mine.account_id, mine.tier, mapStatus(sub.status), mine.stripe_customer_id, sub.id, null, Number.isFinite(at) ? Math.floor(at / 1000) : 0]))[0].r
      await db.query("update jj.subscriptions set provider = 'square' where account_id = $1", [mine.account_id])
      result = r.startsWith('ignored') ? r : `plan ${mine.tier} ${mapStatus(sub.status)}`
    }
  }
  await db.query('insert into jj.stripe_events (id, type) values ($1,$2) on conflict (id) do nothing', [ev.event_id, ev.type])
  return result
}
