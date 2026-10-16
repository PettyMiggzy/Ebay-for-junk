/** Square billing: closed by default, signed webhooks only, card handled by Square, plan follows the subscription, forged or repeated events do nothing. */
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { before, test } from 'node:test'
import { WebhooksHelper } from 'square'
import type { Db } from '../api/_lib/db.js'
import { setDb } from '../api/_lib/db.js'
import { cancelSubscription, changeCard, endUnpaidPlans, handleSquareEvent, mapStatus, setSquareFetch, squarePublicConfig, subscribe, verifySquareSignature } from '../api/_lib/square.js'
import * as webhook from '../api/billing/webhook.js'
import * as svc from '../api/_lib/service.js'
import { err, freshDb } from './helpers.js'

let db: Db
let pg: Awaited<ReturnType<typeof freshDb>>['pg']
const ids: Record<string, string> = {}
const KEY = 'sig_key_test'
const URL_ = 'https://site.test/api/billing/webhook'
const acct = async (k: string, role: string) => { ids[k] = (await pg.query<{ id: string }>('insert into jj.accounts (email,name,role,tier,metro_id) values ($1,$2,$3,$4,$5) returning id', [`${k}@t.dev`, k, role, 'free', 'dal'])).rows[0].id }
const open = (on: boolean) => pg.query("update jj.settings set value=$1 where key='billing_open'", [on ? '1' : '0'])
const tier = async (k: string) => (await pg.query<any>('select tier from jj.accounts where id=$1', [ids[k]])).rows[0].tier
const calls: { url: string; method: string; body?: any }[] = []
let declineCard = false
let subStatus = 'ACTIVE'
let existingSubs: any[] = []   // what Square would list for the customer (a subscription whose creation answer was lost)
let invoices: any[] = []
let hang = false
let cancelFails = false
const subLookup: Record<string, any> = {}   // what Square would say about one subscription

before(async () => {
  ;({ pg, db } = await freshDb())
  setDb(db)
  Object.assign(process.env, { SQUARE_ACCESS_TOKEN: 'tok', SQUARE_APPLICATION_ID: 'sq0idp-app', SQUARE_LOCATION_ID: 'LOC1', SQUARE_WEBHOOK_SIGNATURE_KEY: KEY, SQUARE_WEBHOOK_URL: URL_, SITE_URL: 'https://site.test' })
  await pg.query("update jj.accounts set email_verified_at = now()")
  await acct('h', 'hauler'); await acct('c', 'customer'); await acct('d', 'dumpster'); await acct('h2', 'hauler')
  await pg.query("update jj.accounts set email_verified_at = now()")
  let n = 0
  setSquareFetch((async (url: any, init: any) => {
    const u = String(url); const b = init?.body ? JSON.parse(init.body) : undefined
    calls.push({ url: u, method: init?.method, body: b })
    const ok = (o: unknown) => new Response(JSON.stringify(o), { status: 200 })
    if (u.includes('/v2/catalog/list')) return ok({ objects: [
      { type: 'SUBSCRIPTION_PLAN_VARIATION', id: 'VAR_H', subscription_plan_variation_data: { name: 'Junk Junkies Hauler monthly' } },
      { type: 'SUBSCRIPTION_PLAN_VARIATION', id: 'VAR_P', subscription_plan_variation_data: { name: 'Junk Junkies Pro monthly' } },
      { type: 'SUBSCRIPTION_PLAN_VARIATION', id: 'VAR_C', subscription_plan_variation_data: { name: 'Junk Junkies Crew monthly' } },
      { type: 'SUBSCRIPTION_PLAN_VARIATION', id: 'VAR_D', subscription_plan_variation_data: { name: 'Junk Junkies Dumpster partner monthly' } },
    ] })
    if (u.endsWith('/v2/customers')) return ok({ customer: { id: `CUST_${++n}` } })
    if (u.endsWith('/v2/cards')) return declineCard ? new Response(JSON.stringify({ errors: [{ category: 'PAYMENT_METHOD_ERROR', code: 'CARD_DECLINED' }] }), { status: 402 }) : ok({ card: { id: `CARD_${++n}` } })
    if (u.endsWith('/v2/subscriptions/search')) return ok({ subscriptions: existingSubs })
    if (u.endsWith('/v2/invoices/search')) return ok({ invoices })
    if (hang && u.endsWith('/v2/subscriptions')) { assert.ok(init.signal instanceof AbortSignal, 'every Square call has a time limit'); return new Promise((_, rej) => setTimeout(() => rej(new DOMException('timed out', 'TimeoutError')), 20)) }
    if (u.endsWith('/v2/subscriptions')) return ok({ subscription: { id: `SUB_${++n}`, status: subStatus } })
    if (/\/v2\/subscriptions\/[^/]+\/cancel$/.test(u)) return cancelFails ? new Response('{}', { status: 500 }) : ok({ subscription: { status: 'ACTIVE' } })
    if (/\/v2\/subscriptions\/[^/]+$/.test(u) && init?.method === 'GET') return subLookup[u.split('/').pop()!] ? ok({ subscription: subLookup[u.split('/').pop()!] }) : new Response('{}', { status: 404 })
    if (/\/v2\/subscriptions\/[^/]+$/.test(u) && init?.method === 'PUT') return ok({ subscription: {} })
    return new Response('{}', { status: 404 })
  }) as any)
})

const sign = (raw: string, key = KEY, url = URL_) => createHmac('sha256', key).update(url + raw).digest('base64')
let evn = 0
const ev = (type: string, subscription: unknown, at = new Date(Date.now() + ++evn * 1000).toISOString()) => ({ merchant_id: 'M', type, event_id: `e-${++evn}`, created_at: at, data: { type: 'subscription', id: 'x', object: { subscription } } })

test('closed by default: nothing is sent to Square', async () => {
  const before = calls.length
  assert.match(await err(subscribe(db, ids.h, 'pro', 'cnon:card-nonce-ok')), /not open yet/)
  assert.equal(calls.length, before)
  assert.deepEqual(squarePublicConfig(), { applicationId: 'sq0idp-app', locationId: 'LOC1', sandbox: false })
})

test('signature matches Square’s own helper; forged, tampered and wrong-url requests are refused', async () => {
  const raw = JSON.stringify(ev('subscription.updated', { id: 'S' }))
  assert.equal(verifySquareSignature(raw, sign(raw), KEY, URL_), true)
  assert.equal(await WebhooksHelper.verifySignature({ requestBody: raw, signatureHeader: sign(raw), signatureKey: KEY, notificationUrl: URL_ }), true, 'same answer as the vendor helper')
  assert.equal(verifySquareSignature(raw, sign(raw, 'other'), KEY, URL_), false)
  assert.equal(verifySquareSignature(raw + ' ', sign(raw), KEY, URL_), false)
  assert.equal(verifySquareSignature(raw, sign(raw, KEY, 'https://evil.test/hook'), KEY, URL_), false)
  assert.equal(verifySquareSignature(raw, null, KEY, URL_), false)
  assert.equal(verifySquareSignature(raw, 'zz', KEY, URL_), false)
  assert.equal(verifySquareSignature(raw, sign(raw), undefined, URL_), false)
  const post = (r: string, h?: string) => webhook.POST(new Request('http://x/api/billing/webhook', { method: 'POST', body: r, headers: h === undefined ? {} : { 'x-square-hmacsha256-signature': h } }))
  assert.equal((await post(raw)).status, 400)
  assert.equal((await post(raw, 'forged')).status, 400)
  assert.equal((await post(raw, sign(raw))).status, 200)
})

test('practice mode: only accounts in BILLING_TEST_EMAILS can pay while plans are closed', async () => {
  await open(false)
  process.env.BILLING_TEST_EMAILS = ' Tester@T.dev , other@x.com '
  await acct('tester', 'hauler'); await pg.query("update jj.accounts set email_verified_at = now() where id=$1", [ids.tester])
  assert.match(await err(subscribe(db, ids.h, 'hauler', 'cnon:card-nonce-ok')), /not open yet/, 'everyone else is still refused')
  assert.equal(((await svc.getMe(db, ids.tester)) as any).billing_test, true)
  assert.equal(((await svc.getMe(db, ids.h)) as any).billing_test, false)
  assert.equal((await subscribe(db, ids.tester, 'hauler', 'cnon:card-nonce-ok')).plan, 'hauler')
  delete process.env.BILLING_TEST_EMAILS
  await pg.query('delete from jj.subscriptions where account_id=$1', [ids.tester]); await pg.query('select jj.set_tier($1,$2)', [ids.tester, 'free'])
  await open(true)
})

test('subscribe: right plan for the right account, card saved on the Square customer, plan on only after Square says active', async () => {
  await open(true)
  for (const bad of [undefined, 'enterprise', '', 5, null]) assert.notEqual(await err(subscribe(db, ids.h, bad, 'cnon:card-nonce-ok')), 'NO_ERROR', String(bad))
  for (const bad of [undefined, '', 'x', 'a b c d e f g h', 5, 'cnon:' + 'x'.repeat(300)]) assert.match(await err(subscribe(db, ids.h, 'pro', bad)), /card details/)
  assert.match(await err(subscribe(db, ids.c, 'pro', 'cnon:card-nonce-ok')), /hauler accounts/)
  assert.match(await err(subscribe(db, ids.h, 'partner', 'cnon:card-nonce-ok')), /dumpster rental accounts/)
  declineCard = true
  assert.match(await err(subscribe(db, ids.h, 'pro', 'cnon:card-nonce-ok')), /declined/)
  assert.equal(await tier('h'), 'free', 'a declined card gives nothing')
  declineCard = false
  subStatus = 'PENDING'
  assert.equal((await subscribe(db, ids.h, 'pro', 'cnon:card-nonce-ok')).status, 'pending')
  assert.equal(await tier('h'), 'free', 'pending is not paid')
  const subId = (await pg.query<any>('select stripe_subscription_id s from jj.subscriptions where account_id=$1', [ids.h])).rows[0].s
  const cust = (await pg.query<any>('select stripe_customer_id c from jj.billing_customers where account_id=$1', [ids.h])).rows[0].c
  const create = calls.find((c) => c.url.endsWith('/v2/customers') && c.body?.reference_id === ids.h)!
  assert.equal(create.body.reference_id, ids.h, 'the Square customer is tied to our account')
  const subCall = calls.filter((c) => c.url.endsWith('/v2/subscriptions') && c.method === 'POST').at(-1)!
  assert.equal(subCall.body.plan_variation_id, 'VAR_P'); assert.equal(subCall.body.location_id, 'LOC1'); assert.match(subCall.body.card_id, /^CARD_/)
  // Square then reports it active
  assert.match(await handleSquareEvent(db, ev('subscription.updated', { id: subId, customer_id: cust, status: 'ACTIVE' })), /plan pro active/)
  assert.equal(await tier('h'), 'pro')
  assert.match(await err(subscribe(db, ids.h, 'crew', 'cnon:card-nonce-ok')), /already have a plan/)
})

test('plan follows Square: cancel, repeat, out-of-order, unknown subscription, someone else’s customer', async () => {
  const row = (await pg.query<any>('select stripe_subscription_id s, stripe_customer_id c from jj.subscriptions where account_id=$1', [ids.h])).rows[0]
  const e1 = ev('subscription.updated', { id: row.s, customer_id: row.c, status: 'ACTIVE' }, '2030-01-01T00:00:00.000Z')
  await handleSquareEvent(db, e1)
  assert.equal(await handleSquareEvent(db, e1), 'duplicate')
  await handleSquareEvent(db, ev('subscription.updated', { id: row.s, customer_id: row.c, status: 'CANCELED' }, '2030-01-03T00:00:00.000Z'))
  assert.equal(await tier('h'), 'free')
  assert.match(await handleSquareEvent(db, ev('subscription.updated', { id: row.s, customer_id: row.c, status: 'ACTIVE' }, '2030-01-02T00:00:00.000Z')), /older event/)
  assert.equal(await tier('h'), 'free', 'a late active does not bring a canceled plan back')
  assert.match(await handleSquareEvent(db, ev('subscription.updated', { id: 'SUB_UNKNOWN', customer_id: 'X', status: 'ACTIVE' })), /unknown subscription/)
  assert.match(await handleSquareEvent(db, ev('subscription.updated', { id: row.s, customer_id: 'CUST_ATTACKER', status: 'ACTIVE' })), /customer mismatch/)
  assert.equal(await handleSquareEvent(db, ev('invoice.payment_made', {})), 'ignored')
  assert.equal(await tier('h'), 'free')
  for (const [sq, ours] of [['ACTIVE', 'active'], ['PENDING', 'pending'], ['PAUSED', 'paused'], ['CANCELED', 'canceled'], ['DEACTIVATED', 'canceled'], ['COMPLETED', 'canceled'], [undefined, 'canceled']] as const) assert.equal(mapStatus(sq), ours)
})

test('a failed attempt is retried: the event is remembered only after it worked', async () => {
  subStatus = 'ACTIVE'
  assert.equal((await subscribe(db, ids.h2, 'hauler', 'cnon:card-nonce-ok')).status, 'active')
  assert.equal(await tier('h2'), 'hauler')
  const row = (await pg.query<any>('select stripe_subscription_id s, stripe_customer_id c from jj.subscriptions where account_id=$1', [ids.h2])).rows[0]
  const e = ev('subscription.updated', { id: row.s, customer_id: row.c, status: 'CANCELED' })
  const real = db.query
  ;(db as any).query = async (t: string, p?: unknown[]) => { if (/apply_subscription/.test(t)) throw new Error('db hiccup'); return real(t, p) }
  assert.match(await err(handleSquareEvent(db, e)), /db hiccup/)
  ;(db as any).query = real
  assert.match(await handleSquareEvent(db, e), /canceled/)
  assert.equal(await tier('h2'), 'free')
})

test('cancel and change card: only for the account’s own live Square subscription', async () => {
  const before = calls.length
  assert.match(await err(cancelSubscription(db, ids.c)), /no subscription/)
  assert.match(await err(changeCard(db, ids.c, 'cnon:card-nonce-ok')), /no subscription/)
  assert.equal(calls.length, before)
  subStatus = 'ACTIVE'
  await pg.query("delete from jj.subscriptions where account_id=$1", [ids.h2]); await pg.query('select jj.set_tier($1,$2)', [ids.h2, 'free'])
  await subscribe(db, ids.h2, 'crew', 'cnon:card-nonce-ok')
  assert.deepEqual(await cancelSubscription(db, ids.h2), { ok: true })
  assert.ok(calls.some((c) => /\/cancel$/.test(c.url)))
  assert.match(await err(changeCard(db, ids.h2, 'bad token')), /card details/)
  assert.deepEqual(await changeCard(db, ids.h2, 'cnon:card-nonce-ok'), { ok: true })
  assert.ok(calls.some((c) => c.method === 'PUT' && c.body?.subscription?.card_id))
})

test('dumpster partner subscription via Square lets a company publish and show its phone after the launch', async () => {
  await pg.query("update jj.settings set value='0' where key='launch_free'")
  const page = { company: 'Pay Co', metro_ids: ['dal'], sizes: [{ yards: 20, price_cents: 35000, rental_days: 7, included_tons: 2 }], phone: '2145550188', published: true, discount_pct: 0 }
  assert.equal(await err(svc.saveDumpster(db, ids.d, page)), 'dumpster_plan_required')
  subStatus = 'ACTIVE'
  assert.equal((await subscribe(db, ids.d, 'partner', 'cnon:card-nonce-ok')).status, 'active')
  assert.equal(await tier('d'), 'free', 'partner is not a hauler plan')
  assert.equal(await err(svc.saveDumpster(db, ids.d, page)), 'NO_ERROR')
  assert.equal(((await svc.getDumpster(db, ids.d)) as any).phone, '2145550188')
})

test('two sign-ups racing for different plans: one plan is kept and the extra Square subscription is cancelled', async () => {
  await open(true)
  try {
    await acct('racer', 'hauler')
    await pg.query('update jj.accounts set email_verified_at = now() where id = $1', [ids.racer])
    const before = calls.length
    const results = await Promise.allSettled([subscribe(db, ids.racer, 'pro', 'cnon:card-nonce-ok'), subscribe(db, ids.racer, 'crew', 'cnon:card-nonce-ok')])
    const ok = results.filter((r) => r.status === 'fulfilled').length
    assert.equal(ok, 1, 'exactly one of the two succeeds')
    const lost = results.find((r) => r.status === 'rejected') as PromiseRejectedResult
    assert.match(String(lost.reason?.message), /already have a plan/)
    // either the second sign-up was stopped before Square (no extra subscription), or it reached Square and was cancelled: never left billing
    const made = calls.slice(before).filter((c) => c.method === 'POST' && /\/v2\/subscriptions$/.test(c.url)).length
    const cancels = calls.slice(before).filter((c) => /\/cancel$/.test(c.url)).length
    assert.equal(cancels, made - 1, 'every extra Square subscription was cancelled')
    assert.equal((await pg.query<any>("select count(*)::int n from jj.subscriptions where account_id=$1 and status='active'", [ids.racer])).rows[0].n, 1)
  } finally { await open(false) }
})

test('a lost answer from Square: the next try takes over the subscription Square already made instead of billing twice', async () => {
  await open(true)
  try {
    await acct('lost', 'hauler')
    await pg.query('update jj.accounts set email_verified_at = now() where id = $1', [ids.lost])
    // 1) Square hangs: the request is given up on, a plain error comes back, nothing is granted
    hang = true
    const t0 = Date.now()
    assert.match(await err(subscribe(db, ids.lost, 'pro', 'cnon:card-nonce-ok')), /payment service had a problem/)
    hang = false
    assert.equal(await tier('lost'), 'free')
    // 2) Square did create it (we never heard): a retry with a new card finds it and creates nothing new
    const cust = (await pg.query<any>('select stripe_customer_id c from jj.billing_customers where account_id=$1', [ids.lost])).rows[0].c
    existingSubs = [{ id: 'SUB_LOST', status: 'ACTIVE', customer_id: cust, plan_variation_id: 'VAR_P' }]
    const made = () => calls.filter((c) => c.method === 'POST' && /\/v2\/subscriptions$/.test(c.url)).length
    const before = made()
    assert.deepEqual(await subscribe(db, ids.lost, 'pro', 'cnon:another-card-nonce'), { plan: 'pro', status: 'active' })
    assert.equal(made(), before, 'no second subscription')
    assert.equal(await tier('lost'), 'pro')
    // someone else's subscription or a plan that is not ours is not taken over
    existingSubs = []
    // 3) or the webhook arrives first for a subscription we have no row for, but the customer and plan are ours
    await acct('lost2', 'hauler')
    await pg.query('update jj.accounts set email_verified_at = now() where id = $1', [ids.lost2])
    await pg.query("insert into jj.billing_customers (account_id, stripe_customer_id, provider) values ($1,'CUST_LOST2','square')", [ids.lost2])
    assert.match(await handleSquareEvent(db, ev('subscription.created', { id: 'SUB_L2', customer_id: 'CUST_LOST2', status: 'ACTIVE', plan_variation_id: 'VAR_C' })), /plan crew active \(linked\)/)
    assert.equal(await tier('lost2'), 'crew')
    assert.match(await handleSquareEvent(db, ev('subscription.created', { id: 'SUB_L3', customer_id: 'CUST_LOST2', status: 'ACTIVE', plan_variation_id: 'VAR_D' })), /unknown subscription|ignored/, 'a dumpster plan does not fit a hauler')
    assert.match(await handleSquareEvent(db, ev('subscription.created', { id: 'SUB_L4', customer_id: 'CUST_STRANGER', status: 'ACTIVE', plan_variation_id: 'VAR_C' })), /unknown subscription/)
    assert.match(await handleSquareEvent(db, ev('subscription.created', { id: 'SUB_L5', customer_id: 'CUST_LOST2', status: 'ACTIVE', plan_variation_id: 'VAR_NOT_OURS' })), /unknown subscription/)
    assert.ok(Date.now() - t0 < 30_000)
  } finally { existingSubs = []; hang = false; await open(false) }
})

test('a card that keeps failing ends the plan after the grace days; Square keeping the subscription ACTIVE does not bring it back', async () => {
  await open(true)
  try {
    const row = async () => (await pg.query<any>('select status, stripe_subscription_id s, stripe_customer_id c from jj.subscriptions where account_id=$1', [ids.lost2])).rows[0]
    const { s, c } = await row()
    const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10)
    const inv = (status: string, due: string, sub = s) => ({ id: 'INV', subscription_id: sub, status, payment_requests: [{ due_date: due }] })
    // paid, recent unpaid, someone else's subscription, bad dates: nothing happens
    for (const list of [[inv('PAID', day(-40))], [inv('UNPAID', day(-2))], [inv('UNPAID', day(-60), 'SUB_OTHER')], [inv('CANCELED', day(-60))], [{ ...inv('UNPAID', 'not a date') }], []]) {
      invoices = list
      assert.deepEqual((await endUnpaidPlans(db)).ended, 0)
      assert.equal(await tier('lost2'), 'crew')
    }
    // a Square outage on the check changes nothing
    const keep = calls.length
    invoices = [inv('UNPAID', day(-10))]
    await open(false)
    assert.deepEqual(await endUnpaidPlans(db), { checked: 0, ended: 0 }, 'closed billing: nothing checked')
    await open(true)
    assert.deepEqual((await endUnpaidPlans(db)).ended, 1)
    assert.equal(await tier('lost2'), 'free')
    assert.equal((await row()).status, 'unpaid')
    assert.ok(calls.slice(keep).some((x) => x.url.endsWith(`/v2/subscriptions/${s}/cancel`)), 'Square is told to stop billing')
    // Square still says ACTIVE until the end of the period: the plan stays off
    assert.match(await handleSquareEvent(db, ev('subscription.updated', { id: s, customer_id: c, status: 'ACTIVE' })), /ended for non-payment/)
    assert.equal(await tier('lost2'), 'free')
    // running it again does nothing more, and the person can sign up again with a good card
    assert.deepEqual((await endUnpaidPlans(db)).ended, 0)
    invoices = []
    assert.equal((await subscribe(db, ids.lost2, 'hauler', 'cnon:good-card-nonce')).status, 'active')
    assert.equal(await tier('lost2'), 'hauler')
  } finally { invoices = []; await open(false) }
})

test('a subscription already being cancelled is never taken over, and a deleted account is never brought back by Square', async () => {
  await open(true)
  try {
    await acct('again', 'hauler')
    await pg.query('update jj.accounts set email_verified_at = now() where id = $1', [ids.again])
    assert.equal((await subscribe(db, ids.again, 'hauler', 'cnon:first-card-nonce')).status, 'active')
    const { s, c } = (await pg.query<any>('select stripe_subscription_id s, stripe_customer_id c from jj.subscriptions where account_id=$1', [ids.again])).rows[0]
    invoices = [{ id: 'I', subscription_id: s, status: 'UNPAID', payment_requests: [{ due_date: new Date(Date.now() - 10 * 86_400_000).toISOString().slice(0, 10) }] }]
    assert.equal((await endUnpaidPlans(db)).ended, 1)
    invoices = []
    // Square still lists it as ACTIVE until the cancel date: signing up again must make a NEW subscription with the NEW card
    existingSubs = [{ id: s, status: 'ACTIVE', customer_id: c, plan_variation_id: 'VAR_H', canceled_date: '2030-02-01' }]
    const cards = () => calls.filter((x) => x.url.endsWith('/v2/cards')).length
    const before = cards()
    assert.deepEqual(await subscribe(db, ids.again, 'crew', 'cnon:second-card-nonce'), { plan: 'crew', status: 'active' })
    assert.equal(cards(), before + 1, 'the new card was saved')
    assert.equal(await tier('again'), 'crew')
    // the webhook does not link a cancel-pending subscription to an account that has no row for it
    await acct('again2', 'hauler')
    await pg.query("insert into jj.billing_customers (account_id, stripe_customer_id, provider) values ($1,'CUST_AGAIN2','square')", [ids.again2])
    assert.match(await handleSquareEvent(db, ev('subscription.updated', { id: 'SUB_CP', customer_id: 'CUST_AGAIN2', status: 'ACTIVE', plan_variation_id: 'VAR_H', canceled_date: '2030-02-01' })), /unknown subscription/)
    assert.equal(await tier('again2'), 'free')
    // a deleted account stays deleted: a late ACTIVE from Square changes nothing
    await pg.query("update jj.accounts set deleted_at = now() where id = $1", [ids.again])
    const row = (await pg.query<any>('select stripe_subscription_id s, stripe_customer_id c from jj.subscriptions where account_id=$1', [ids.again])).rows[0]
    assert.match(await handleSquareEvent(db, ev('subscription.updated', { id: row.s, customer_id: row.c, status: 'ACTIVE' })), /account deleted/)
  } finally { existingSubs = []; invoices = []; await open(false) }
})

test('if Square cannot be told to stop billing, the plan is NOT marked ended (the next sweep tries again); already-cancelling is fine', async () => {
  await open(true)
  try {
    await acct('stuck', 'hauler')
    await pg.query('update jj.accounts set email_verified_at = now() where id = $1', [ids.stuck])
    await subscribe(db, ids.stuck, 'hauler', 'cnon:stuck-card-nonce')
    const { s } = (await pg.query<any>('select stripe_subscription_id s from jj.subscriptions where account_id=$1', [ids.stuck])).rows[0]
    invoices = [{ id: 'I', subscription_id: s, status: 'UNPAID', payment_requests: [{ due_date: new Date(Date.now() - 10 * 86_400_000).toISOString().slice(0, 10) }] }]
    cancelFails = true
    assert.equal((await endUnpaidPlans(db)).ended, 0, 'cancel failed: not ended')
    assert.equal(await tier('stuck'), 'hauler')
    assert.equal((await pg.query<any>('select status from jj.subscriptions where account_id=$1', [ids.stuck])).rows[0].status, 'active')
    assert.match(await err(cancelSubscription(db, ids.stuck)), /payment service had a problem/, 'a failed cancel is shown to the person, not hidden')
    cancelFails = false
    assert.equal((await endUnpaidPlans(db)).ended, 1, 'Square back: the next sweep ends it')
    assert.equal(await tier('stuck'), 'free')
    // a subscription that is already being cancelled needs no second cancel (so deleting an account after pressing Cancel works)
    await acct('twice', 'hauler')
    await pg.query('update jj.accounts set email_verified_at = now() where id = $1', [ids.twice])
    await subscribe(db, ids.twice, 'hauler', 'cnon:twice-card-nonce')
    const t = (await pg.query<any>('select stripe_subscription_id s from jj.subscriptions where account_id=$1', [ids.twice])).rows[0].s
    subLookup[t] = { id: t, status: 'ACTIVE', canceled_date: '2030-02-01' }
    cancelFails = true   // a second cancel would fail
    assert.deepEqual(await cancelSubscription(db, ids.twice), { ok: true })
  } finally { cancelFails = false; invoices = []; await open(false) }
})
