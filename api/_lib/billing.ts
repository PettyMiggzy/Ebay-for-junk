/**
 * Stripe billing: checkout, customer portal and the webhook. Nothing here charges anyone until the owner sets
 * the billing_open setting (node scripts/billing.mjs on) AND puts the Stripe keys in the server settings.
 * It talks to Stripe's REST API directly (no extra package). Keys come from the environment only:
 *   STRIPE_SECRET_KEY      a restricted key (Checkout Sessions, Customers, Customer portal, Prices: write; Subscriptions: read)
 *   STRIPE_WEBHOOK_SECRET  the signing secret of the webhook endpoint (whsec_...)
 *   SITE_URL               https://junkjunkiesmarket.online (return links; never taken from the request)
 */
import { createHmac, timingSafeEqual } from 'node:crypto'
import type { Db } from './db.js'
import { ApiError } from './errors.js'

export type Plan = 'hauler' | 'pro' | 'crew' | 'partner'
export const PLANS: Record<Plan, { lookup: string; role: string[] }> = {
  hauler: { lookup: 'jj_hauler_monthly', role: ['hauler'] },
  pro: { lookup: 'jj_pro_monthly', role: ['hauler'] },
  crew: { lookup: 'jj_crew_monthly', role: ['hauler'] },
  partner: { lookup: 'jj_partner_monthly', role: ['dumpster'] },
}
const PLAN_BY_LOOKUP = Object.fromEntries(Object.entries(PLANS).map(([k, v]) => [v.lookup, k as Plan]))

type Fetch = typeof fetch
let fetcher: Fetch = (...a) => fetch(...a)
/** Tests replace the network with a fake Stripe. */
export const setStripeFetch = (f: Fetch | null) => { fetcher = f ?? ((...a) => fetch(...a)) }

async function stripe<T>(path: string, method: 'GET' | 'POST', params?: Record<string, unknown>): Promise<T> {
  const key = process.env.STRIPE_SECRET_KEY
  if (!key) throw new ApiError(501, 'billing_not_configured', 'Payments are not set up yet.')
  const qs = params && method === 'GET' ? '?' + flat(params).join('&') : ''
  const res = await fetcher('https://api.stripe.com/v1' + path + qs, {
    method,
    headers: { authorization: `Bearer ${key}`, ...(method === 'POST' ? { 'content-type': 'application/x-www-form-urlencoded' } : {}) },
    body: method === 'POST' && params ? flat(params).join('&') : undefined,
  })
  const data = (await res.json().catch(() => ({}))) as any
  if (!res.ok) {
    console.error('stripe error', res.status, data?.error?.type, data?.error?.code, data?.error?.message)
    throw new ApiError(502, 'billing_error', 'The payment service had a problem. Try again in a minute.')
  }
  return data as T
}
/** Stripe's nested form encoding: a[b][0]=c */
function flat(o: unknown, prefix = ''): string[] {
  if (o === null || o === undefined) return []
  if (typeof o !== 'object') return [`${prefix}=${encodeURIComponent(String(o))}`]
  return Object.entries(o as Record<string, unknown>).flatMap(([k, v]) => flat(v, prefix ? `${prefix}[${k}]` : k))
}

export const billingOpen = async (db: Db) => (await db.query<{ value: string }>("select value from jj.settings where key = 'billing_open'"))[0]?.value === '1'

function siteUrl(): string {
  const s = process.env.SITE_URL
  if (!s || !/^https?:\/\/[^\s/]+$/.test(s)) throw new ApiError(501, 'billing_not_configured', 'Payments are not set up yet.')
  return s
}

/** Start a Stripe Checkout for a plan. Refused while billing is closed, for the wrong kind of account, or unconfirmed email. */
export async function startCheckout(db: Db, accountId: string, plan: unknown): Promise<{ url: string }> {
  if (!(await billingOpen(db))) throw new ApiError(403, 'billing_not_open', 'Paid plans are not open yet. Everything is free while we launch.')
  if (typeof plan !== 'string' || !Object.hasOwn(PLANS, plan)) throw new ApiError(400, 'bad_plan', 'Choose a plan.')
  const p = PLANS[plan as Plan]
  const acct = (await db.query<{ email: string; role: string; name: string }>('select email, role, name from jj.accounts where id = $1', [accountId]))[0]
  if (!acct) throw new ApiError(404, 'account_not_found', 'Account not found.')
  if (!p.role.includes(acct.role)) throw new ApiError(400, 'wrong_account_type', plan === 'partner' ? 'The partner listing is for dumpster rental accounts.' : 'Plans are for hauler accounts.')
  const { requireVerified } = await import('./localauth.js')
  await requireVerified(db, accountId)
  const existing = (await db.query<{ tier: string; status: string }>("select tier, status from jj.subscriptions where account_id = $1 and status in ('active','trialing','past_due')", [accountId]))[0]
  if (existing) throw new ApiError(409, 'already_subscribed', 'You already have a plan. Use Manage subscription to change it.')
  const prices = await stripe<{ data: { id: string }[] }>('/prices', 'GET', { 'lookup_keys': [p.lookup], active: 'true', limit: 1 })
  const price = prices.data[0]?.id
  if (!price) throw new ApiError(502, 'billing_error', 'That plan is not available right now.')
  let customer = (await db.query<{ stripe_customer_id: string }>('select stripe_customer_id from jj.billing_customers where account_id = $1', [accountId]))[0]?.stripe_customer_id
  if (!customer) {
    const c = await stripe<{ id: string }>('/customers', 'POST', { email: acct.email, name: acct.name, metadata: { account_id: accountId } })
    customer = c.id
    await db.query('insert into jj.billing_customers (account_id, stripe_customer_id) values ($1,$2) on conflict (account_id) do nothing', [accountId, customer])
    customer = (await db.query<{ stripe_customer_id: string }>('select stripe_customer_id from jj.billing_customers where account_id = $1', [accountId]))[0].stripe_customer_id
  }
  const site = siteUrl()
  const s = await stripe<{ url: string }>('/checkout/sessions', 'POST', {
    mode: 'subscription', customer, client_reference_id: accountId,
    line_items: { 0: { price, quantity: 1 } },
    success_url: `${site}/account?billing=ok`, cancel_url: `${site}/pricing?billing=cancelled`,
    metadata: { account_id: accountId, plan }, subscription_data: { metadata: { account_id: accountId, plan } },
  })
  if (!s.url) throw new ApiError(502, 'billing_error', 'The payment service had a problem. Try again in a minute.')
  return { url: s.url }
}

/** A link to Stripe's customer portal (change card, cancel). */
export async function startPortal(db: Db, accountId: string): Promise<{ url: string }> {
  const c = (await db.query<{ stripe_customer_id: string }>('select stripe_customer_id from jj.billing_customers where account_id = $1', [accountId]))[0]
  if (!c) throw new ApiError(404, 'no_subscription', 'You have no subscription to manage.')
  const s = await stripe<{ url: string }>('/billing_portal/sessions', 'POST', { customer: c.stripe_customer_id, return_url: `${siteUrl()}/account` })
  return { url: s.url }
}

/** Check Stripe's signature on the raw body: t=timestamp,v1=hmac. Rejects tampering, the wrong secret and replays older than 5 minutes. */
export function verifySignature(raw: string, header: string | null, secret: string | undefined, nowMs = Date.now()): boolean {
  if (!secret || !header) return false
  const parts = Object.fromEntries(header.split(',').map((p) => { const i = p.indexOf('='); return [p.slice(0, i), p.slice(i + 1)] }))
  const t = Number(parts.t)
  if (!Number.isFinite(t) || Math.abs(nowMs / 1000 - t) > 300) return false
  const want = createHmac('sha256', secret).update(`${t}.${raw}`).digest('hex')
  return header.split(',').filter((p) => p.startsWith('v1=')).some((p) => {
    const got = p.slice(3)
    return got.length === want.length && timingSafeEqual(Buffer.from(got), Buffer.from(want))
  })
}

/** Handle one verified Stripe event. Safe to receive twice. Returns what was done, for the logs and tests. */
export async function handleEvent(db: Db, ev: { id: string; type: string; created?: number; data: { object: any } }): Promise<string> {
  // Remember the event only AFTER it worked, so a failed attempt is retried by Stripe instead of being skipped as a duplicate.
  if ((await db.query('select 1 from jj.stripe_events where id = $1', [ev.id])).length) return 'duplicate'
  const result = await processEvent(db, ev)
  await db.query('insert into jj.stripe_events (id, type) values ($1,$2) on conflict (id) do nothing', [ev.id, ev.type])
  return result
}

async function processEvent(db: Db, ev: { id: string; type: string; created?: number; data: { object: any } }): Promise<string> {
  const o = ev.data.object
  if (ev.type === 'checkout.session.completed' && o.mode === 'subscription' && o.customer && typeof o.metadata?.account_id === 'string') {
    // remember the customer; the subscription events below set the plan
    await db.query('insert into jj.billing_customers (account_id, stripe_customer_id) select id, $2 from jj.accounts where id::text = $1 on conflict do nothing', [o.metadata.account_id, o.customer])
    return 'customer linked'
  }
  if (ev.type === 'customer.subscription.created' || ev.type === 'customer.subscription.updated' || ev.type === 'customer.subscription.deleted') {
    const accountId = o.metadata?.account_id
    if (typeof accountId !== 'string' || !/^[0-9a-f-]{36}$/i.test(accountId)) return 'ignored: no account'
    const lookup = o.items?.data?.[0]?.price?.lookup_key
    const plan = PLAN_BY_LOOKUP[lookup]
    if (!plan) return 'ignored: unknown price'
    const status = ev.type === 'customer.subscription.deleted' ? 'canceled' : String(o.status)
    // the account must really be the customer Stripe says (blocks a forged metadata account id on someone else's customer)
    const cust = (await db.query<{ stripe_customer_id: string }>('select stripe_customer_id from jj.billing_customers where account_id = $1', [accountId]))[0]
    if (cust && cust.stripe_customer_id !== o.customer) return 'ignored: customer mismatch'
    const periodEnd = o.current_period_end ?? o.items?.data?.[0]?.current_period_end
    const r = (await db.query<{ r: string }>('select jj.apply_subscription($1,$2,$3,$4,$5,$6,$7) as r', [accountId, plan, status, String(o.customer), String(o.id), periodEnd ? new Date(Number(periodEnd) * 1000).toISOString() : null, Number.isFinite(ev.created) ? Number(ev.created) : 0]))[0].r
    if (r.startsWith('ignored')) {
      if (r === 'ignored: other subscription') console.error('billing: a second live subscription for account', accountId, 'subscription', o.id, '- check Stripe and refund the duplicate')
      return r
    }
    return `plan ${plan} ${status}`
  }
  return 'ignored'
}
