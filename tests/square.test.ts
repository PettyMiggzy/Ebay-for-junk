/** Square billing: closed by default, signed webhooks only, card handled by Square, plan follows the subscription, forged or repeated events do nothing. */
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { before, test } from 'node:test'
import { WebhooksHelper } from 'square'
import type { Db } from '../api/_lib/db.js'
import { setDb } from '../api/_lib/db.js'
import { cancelSubscription, changeCard, handleSquareEvent, mapStatus, setSquareFetch, squarePublicConfig, subscribe, verifySquareSignature } from '../api/_lib/square.js'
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
    if (u.endsWith('/v2/subscriptions')) return ok({ subscription: { id: `SUB_${++n}`, status: subStatus } })
    if (/\/v2\/subscriptions\/[^/]+\/cancel$/.test(u)) return ok({ subscription: { status: 'ACTIVE' } })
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
