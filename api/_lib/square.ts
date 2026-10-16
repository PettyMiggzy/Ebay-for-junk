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
  // a hung Square call must not hang the sign-up forever (the answer may then be lost: subscribe() looks for such a subscription before creating another)
  const res = await fetcher(base() + path, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  }).catch((e) => {
    console.error('square request failed', path, e instanceof Error ? e.name : e)
    throw new ApiError(502, 'billing_error', 'The payment service had a problem. Try again in a minute.')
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
async function variationNames(): Promise<Record<string, string>> {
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
  return variationCache.byName
}
async function variationId(plan: Plan): Promise<string> {
  const id = (await variationNames())[SQUARE_PLANS[plan].variation]
  if (!id) { variationCache = null; throw new ApiError(502, 'billing_error', 'That plan is not available right now.') }
  return id
}
/** Which of our plans a Square plan variation is, or null for anything that is not ours. */
async function planForVariation(variation: unknown): Promise<Plan | null> {
  if (typeof variation !== 'string') return null
  const names = await variationNames()
  return (Object.keys(SQUARE_PLANS) as Plan[]).find((p) => names[SQUARE_PLANS[p].variation] === variation) ?? null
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
  if (!(await billingOpen(db)) && !isBillingTester(a.email)) throw new ApiError(403, 'billing_not_open', 'Paid plans are not open yet.')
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
  // An earlier attempt may have created the subscription at Square but the answer never reached us (timeout, restart). Take that one over instead of billing a second time.
  const found = await square<{ subscriptions?: any[] }>('/v2/subscriptions/search', 'POST', { query: { filter: { customer_ids: [customer], location_ids: [process.env.SQUARE_LOCATION_ID] } } })
  for (const old of found.subscriptions ?? []) {
    if (!old || typeof old.id !== 'string' || !['ACTIVE', 'PENDING', 'PAUSED'].includes(old.status) || old.canceled_date) continue   // one that is already being cancelled (for example ended for non-payment) is not a plan to take over
    const oldPlan = await planForVariation(old.plan_variation_id)
    if (!oldPlan || !SQUARE_PLANS[oldPlan].role.includes(a.role)) continue
    const st = mapStatus(old.status)
    const r0 = (await db.query<{ r: string }>('select jj.apply_subscription($1,$2,$3,$4,$5,$6,$7) as r', [accountId, oldPlan, st, customer, old.id, null, 0]))[0].r
    await db.query("update jj.subscriptions set provider = 'square' where account_id = $1", [accountId])
    if (typeof r0 === 'string' && r0.startsWith('ignored')) throw new ApiError(409, 'already_subscribed', 'You already have a plan. Cancel it first to pick another.')
    return { plan: oldPlan, status: st }
  }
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
    await stopSubscription(s.subscription.id).catch((e) => console.error('SQUARE EXTRA SUBSCRIPTION NOT CANCELLED, cancel it by hand in the Square dashboard:', s.subscription!.id, e instanceof Error ? e.message : e))
    throw new ApiError(409, 'already_subscribed', 'You already have a plan. Cancel it first to pick another.')
  }
  return { plan, status }
}

/** Make sure Square will stop billing a subscription. Already cancelling (canceled_date set) or no longer running counts as done; a failure to cancel is thrown, never swallowed. */
async function stopSubscription(id: string): Promise<void> {
  const cur = await square<{ subscription?: { status?: string; canceled_date?: string } }>(`/v2/subscriptions/${encodeURIComponent(id)}`, 'GET').catch(() => null)
  const sub = cur?.subscription
  if (sub && (sub.canceled_date || (sub.status && !['ACTIVE', 'PENDING', 'PAUSED'].includes(sub.status)))) return
  await square(`/v2/subscriptions/${encodeURIComponent(id)}/cancel`, 'POST', {})
}

async function mySub(db: Db, accountId: string) {
  const s = (await db.query<{ stripe_subscription_id: string; provider: string; stripe_customer_id: string }>("select stripe_subscription_id, provider, stripe_customer_id from jj.subscriptions where account_id = $1 and status in ('active','trialing','past_due') and provider = 'square'", [accountId]))[0]
  if (!s) throw new ApiError(404, 'no_subscription', 'You have no subscription to manage.')
  return s
}

/** Cancel at the end of the paid month. The plan stays until Square reports the subscription has ended. */
export async function cancelSubscription(db: Db, accountId: string): Promise<{ ok: true }> {
  const s = await mySub(db, accountId)
  await stopSubscription(s.stripe_subscription_id)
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

async function deletedAccount(db: Db, id: string) { return !!(await db.query('select 1 from jj.accounts where id = $1 and deleted_at is not null', [id])).length }

/** One verified Square event. Remembered only after it worked, so a failure is retried. */
export async function handleSquareEvent(db: Db, ev: { event_id?: string; type?: string; created_at?: string; data?: { object?: { subscription?: any } } }): Promise<string> {
  if (typeof ev.event_id !== 'string' || typeof ev.type !== 'string') return 'ignored'
  if ((await db.query('select 1 from jj.stripe_events where id = $1', [ev.event_id])).length) return 'duplicate'
  let result = 'ignored'
  const sub = ev.data?.object?.subscription
  if ((ev.type === 'subscription.created' || ev.type === 'subscription.updated') && sub && typeof sub.id === 'string') {
    // only subscriptions this site created are known; anything else in the Square account is not ours to touch
    const mine = (await db.query<{ account_id: string; tier: string; stripe_customer_id: string; status: string }>("select account_id, tier, stripe_customer_id, status from jj.subscriptions where stripe_subscription_id = $1 and provider = 'square'", [sub.id]))[0]
    if (!mine) {
      // a subscription we created at Square whose answer never reached us: the customer id is one of ours, the plan is one of ours
      const owner = typeof sub.customer_id === 'string' ? (await db.query<{ account_id: string }>("select account_id from jj.billing_customers where stripe_customer_id = $1 and provider = 'square'", [sub.customer_id]))[0] : undefined
      const plan = owner ? await planForVariation(sub.plan_variation_id) : null
      const acc = owner ? (await db.query<{ role: string; deleted_at: string | null }>('select role, deleted_at from jj.accounts where id = $1', [owner.account_id]))[0] : undefined
      if (!owner || !plan || !acc || acc.deleted_at || sub.canceled_date || !SQUARE_PLANS[plan].role.includes(acc.role)) result = 'ignored: unknown subscription'
      else {
        const at = Date.parse(String(ev.created_at))
        const r = (await db.query<{ r: string }>('select jj.apply_subscription($1,$2,$3,$4,$5,$6,$7) as r', [owner.account_id, plan, mapStatus(sub.status), sub.customer_id, sub.id, null, Number.isFinite(at) ? Math.floor(at / 1000) : 0]))[0].r
        await db.query("update jj.subscriptions set provider = 'square' where account_id = $1", [owner.account_id])
        result = r.startsWith('ignored') ? r : `plan ${plan} ${mapStatus(sub.status)} (linked)`
      }
    }
    else if (sub.customer_id !== mine.stripe_customer_id) result = 'ignored: customer mismatch'
    else if (await deletedAccount(db, mine.account_id)) result = 'ignored: account deleted'
    else if (mine.status === 'unpaid') result = 'ignored: ended for non-payment'   // Square keeps such a subscription ACTIVE until the cancel date; it must not give the plan back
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

/**
 * Square does not end a subscription whose card keeps failing: it emails the customer an invoice and the subscription stays ACTIVE
 * ("As long as the subscription's status is ACTIVE, Square sends invoices regardless of whether the customer paid",
 * developer.squareup.com/docs/subscriptions-api/subscription-billing). So once an invoice of the subscription has been overdue for
 * UNPAID_GRACE_DAYS, the plan is ended here and the Square subscription is cancelled so it stops billing. Run about once an hour.
 * Invoice fields (subscription_id, status UNPAID / PARTIALLY_PAID, payment_requests[].due_date as YYYY-MM-DD) are from Square's Invoices API reference.
 */
export const UNPAID_GRACE_DAYS = 5
export async function endUnpaidPlans(db: Db, now = new Date()): Promise<{ checked: number; ended: number }> {
  if (!squareConfigured() || !(await billingOpen(db))) return { checked: 0, ended: 0 }
  const rows = await db.query<{ account_id: string; tier: string; stripe_customer_id: string; stripe_subscription_id: string }>("select account_id, tier, stripe_customer_id, stripe_subscription_id from jj.subscriptions where provider = 'square' and status in ('active','trialing','past_due')")
  const cutoff = new Date(now.getTime() - UNPAID_GRACE_DAYS * 86_400_000).toISOString().slice(0, 10)
  let ended = 0
  for (const r of rows) {
    try {
      let overdue = false
      let cursor: string | undefined
      for (let i = 0; i < 5 && !overdue; i++) {
        const res = await square<{ invoices?: any[]; cursor?: string }>('/v2/invoices/search', 'POST', { query: { filter: { location_ids: [process.env.SQUARE_LOCATION_ID], customer_ids: [r.stripe_customer_id] }, sort: { field: 'INVOICE_SORT_DATE', order: 'DESC' } }, limit: 100, ...(cursor ? { cursor } : {}) })
        for (const inv of res.invoices ?? []) {
          if (inv?.subscription_id !== r.stripe_subscription_id || !['UNPAID', 'PARTIALLY_PAID'].includes(inv.status)) continue
          if ((inv.payment_requests ?? []).some((p: any) => typeof p?.due_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.due_date) && p.due_date < cutoff)) overdue = true
        }
        cursor = res.cursor
        if (!cursor) break
      }
      if (!overdue) continue
      await stopSubscription(r.stripe_subscription_id)   // if Square cannot be told, the plan is left as it is and the next sweep tries again: never "ended" here while Square keeps billing
      await db.query('select jj.apply_subscription($1,$2,$3,$4,$5,$6,$7)', [r.account_id, r.tier, 'unpaid', r.stripe_customer_id, r.stripe_subscription_id, null, 0])
      await db.query("update jj.subscriptions set provider = 'square' where account_id = $1", [r.account_id])
      ended++
    } catch (e) {
      console.error('unpaid check failed for one plan', e instanceof Error ? e.message : e)   // one bad account must not stop the others
    }
  }
  return { checked: rows.length, ended }
}
