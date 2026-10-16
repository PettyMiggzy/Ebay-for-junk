/** Stripe billing: closed by default, signed webhooks only, plans follow the subscription, forged or repeated events do nothing. */
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { before, test } from 'node:test'
import type { Db } from '../api/_lib/db.js'
import { setDb } from '../api/_lib/db.js'
import { handleEvent, setStripeFetch, startCheckout, startPortal, verifySignature } from '../api/_lib/billing.js'
import * as webhook from '../api/billing/webhook.js'
import { err, freshDb } from './helpers.js'

let db: Db
let pg: Awaited<ReturnType<typeof freshDb>>['pg']
const ids: Record<string, string> = {}
const SECRET = 'whsec_test_secret'
const acct = async (k: string, role: string) => { ids[k] = (await pg.query<{ id: string }>('insert into jj.accounts (email,name,role,tier,metro_id) values ($1,$2,$3,$4,$5) returning id', [`${k}@t.dev`, k, role, 'free', 'dal'])).rows[0].id }
const open = (on: boolean) => pg.query("update jj.settings set value=$1 where key='billing_open'", [on ? '1' : '0'])
const tier = async (k: string) => (await pg.query<any>('select tier from jj.accounts where id=$1', [ids[k]])).rows[0].tier
const calls: { url: string; body?: string }[] = []

before(async () => {
  ;({ pg, db } = await freshDb())
  setDb(db)
  process.env.STRIPE_SECRET_KEY = 'rk_test_x'; process.env.STRIPE_WEBHOOK_SECRET = SECRET; process.env.SITE_URL = 'https://site.test'
  await acct('h', 'hauler'); await acct('c', 'customer'); await acct('d', 'dumpster'); await acct('h2', 'hauler')
  setStripeFetch((async (url: any, init: any) => {
    calls.push({ url: String(url), body: init?.body })
    const u = String(url)
    const ok = (o: unknown) => new Response(JSON.stringify(o), { status: 200 })
    if (u.includes('/prices')) return ok({ data: [{ id: 'price_x' }] })
    if (u.includes('/customers')) return ok({ id: 'cus_1' + calls.length })
    if (u.includes('/checkout/sessions')) return ok({ url: 'https://checkout.stripe.test/s1' })
    if (u.includes('/billing_portal')) return ok({ url: 'https://portal.stripe.test/p1' })
    return new Response('{}', { status: 404 })
  }) as any)
})

const sign = (raw: string, secret = SECRET, t = Math.floor(Date.now() / 1000)) => `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${raw}`).digest('hex')}`
const sub = (account: string, plan: string, status = 'active', customer = 'cus_h', id = 'sub_1') => ({ id, customer, status, metadata: { account_id: account }, current_period_end: 1893456000, items: { data: [{ price: { lookup_key: `jj_${plan}_monthly` } }] } })
let n = 0
const ev = (type: string, object: unknown, created = 1000 + n) => ({ id: `evt_${++n}`, type, created, data: { object } })

test('checkout is closed by default and starts nothing', async () => {
  const before = calls.length
  assert.equal(await err(startCheckout(db, ids.h, 'pro')), 'Paid plans are not open yet.')
  assert.equal(calls.length, before, 'no call to Stripe while closed')
})

test('checkout: right plan for the right account, confirmed email, returns the Stripe address, nothing is taken from the request but the plan name', async () => {
  await open(true)
  for (const bad of [undefined, 'enterprise', '', 5, null, 'pro; drop table', { a: 1 }]) assert.notEqual(await err(startCheckout(db, ids.h, bad)), 'NO_ERROR', String(JSON.stringify(bad)))
  assert.match(await err(startCheckout(db, ids.c, 'pro')), /hauler accounts/)
  assert.match(await err(startCheckout(db, ids.h, 'partner')), /dumpster rental accounts/)
  assert.match(await err(startCheckout(db, ids.d, 'crew')), /hauler accounts/)
  const r = await startCheckout(db, ids.h, 'pro')
  assert.equal(r.url, 'https://checkout.stripe.test/s1')
  const body = decodeURIComponent(calls.find((c) => c.url.includes('/checkout/sessions'))!.body!)
  assert.match(body, /mode=subscription/); assert.match(body, /success_url=https:\/\/site\.test\/account\?billing=ok/); assert.match(body, new RegExp(`client_reference_id=${ids.h}`))
  assert.match(body, /line_items\[0\]\[price\]=price_x/)
  assert.equal(await err(startCheckout(db, ids.d, 'partner')), 'NO_ERROR')
  // the fake Stripe customer ids become the ones the later events name
  await pg.query("update jj.billing_customers set stripe_customer_id='cus_h' where account_id=$1", [ids.h])
  await pg.query("update jj.billing_customers set stripe_customer_id='cus_d' where account_id=$1", [ids.d])
})

test('webhook signature: forged, wrong secret, tampered body, old timestamp and missing header are all refused', async () => {
  const raw = JSON.stringify(ev('customer.subscription.created', sub(ids.h, 'pro')))
  assert.equal(verifySignature(raw, sign(raw), SECRET), true)
  assert.equal(verifySignature(raw, sign(raw, 'whsec_other'), SECRET), false)
  assert.equal(verifySignature(raw + ' ', sign(raw), SECRET), false)
  assert.equal(verifySignature(raw, sign(raw, SECRET, Math.floor(Date.now() / 1000) - 3600), SECRET), false)
  assert.equal(verifySignature(raw, null, SECRET), false)
  assert.equal(verifySignature(raw, 'garbage', SECRET), false)
  assert.equal(verifySignature(raw, sign(raw), undefined), false, 'no secret configured means nothing passes')
  const post = (r: string, h: string | null) => webhook.POST(new Request('http://x/api/billing/webhook', { method: 'POST', body: r, headers: h ? { 'stripe-signature': h } : {} }))
  assert.equal((await post(raw, null)).status, 400)
  assert.equal((await post(raw, sign(raw, 'whsec_other'))).status, 400)
  assert.equal(await tier('h'), 'free', 'a refused call changes nothing')
  assert.equal((await post(raw, sign(raw))).status, 200)
  assert.equal(await tier('h'), 'pro')
})

test('plan follows the subscription: upgrade, cancel, past due keeps it, and a repeated event does nothing', async () => {
  await handleEvent(db, ev('customer.subscription.updated', sub(ids.h, 'crew')))
  assert.equal(await tier('h'), 'crew')
  const e = ev('customer.subscription.updated', sub(ids.h, 'pro', 'past_due'))
  assert.equal(await handleEvent(db, e), 'plan pro past_due'); assert.equal(await tier('h'), 'pro', 'Stripe is still retrying the card')
  assert.equal(await handleEvent(db, e), 'duplicate')
  await handleEvent(db, ev('customer.subscription.deleted', sub(ids.h, 'pro')))
  assert.equal(await tier('h'), 'free')
  for (const s of ['unpaid', 'incomplete_expired', 'canceled']) { await handleEvent(db, ev('customer.subscription.updated', sub(ids.h, 'crew', 'active'))); await handleEvent(db, ev('customer.subscription.updated', sub(ids.h, 'crew', s))); assert.equal(await tier('h'), 'free', s) }
})

test('events that should do nothing: unknown price, no account, bad account id, someone else’s customer, unrelated types', async () => {
  const before = await tier('h2')
  assert.match(await handleEvent(db, ev('customer.subscription.created', { ...sub(ids.h2, 'pro'), items: { data: [{ price: { lookup_key: 'something_else' } }] } })), /unknown price/)
  assert.match(await handleEvent(db, ev('customer.subscription.created', { id: 's', customer: 'c', status: 'active', metadata: {}, items: { data: [] } })), /no account/)
  assert.match(await handleEvent(db, ev('customer.subscription.created', sub("'; drop table jj.accounts;--", 'pro'))), /no account/)
  assert.equal(await handleEvent(db, ev('invoice.paid', {})), 'ignored')
  assert.equal(await tier('h2'), before)
  // h2 is tied to its own Stripe customer; an event naming h2 on another customer is refused
  await pg.query("insert into jj.billing_customers (account_id, stripe_customer_id) values ($1,'cus_mine')", [ids.h2])
  assert.match(await handleEvent(db, ev('customer.subscription.created', sub(ids.h2, 'crew', 'active', 'cus_attacker'))), /customer mismatch/)
  assert.equal(await tier('h2'), 'free')
  assert.match(await handleEvent(db, ev('customer.subscription.created', sub(ids.h2, 'crew', 'active', 'cus_mine'))), /plan crew active/)
  assert.equal(await tier('h2'), 'crew')
})

test('a partner subscription lets a dumpster company show its phone and publish after the launch, without touching its plan', async () => {
  await pg.query("update jj.settings set value='0' where key='launch_free'")
  const svc = await import('../api/_lib/service.js')
  const page = { company: 'Pay Co', metro_ids: ['dal'], sizes: [{ yards: 20, price_cents: 35000, rental_days: 7, included_tons: 2 }], phone: '2145550188', published: true, discount_pct: 0 }
  assert.equal(await err(svc.saveDumpster(db, ids.d, page)), 'dumpster_plan_required', 'no discount, no payment, after the launch')
  await handleEvent(db, ev('customer.subscription.created', sub(ids.d, 'partner', 'active', 'cus_d', 'sub_d')))
  assert.equal(await tier('d'), 'free', 'partner is not a hauler plan')
  assert.equal(await err(svc.saveDumpster(db, ids.d, page)), 'NO_ERROR')
  assert.equal(((await svc.getDumpster(db, ids.d)) as any).phone, '2145550188')
  await handleEvent(db, ev('customer.subscription.deleted', sub(ids.d, 'partner', 'canceled', 'cus_d', 'sub_d')))
  assert.equal(((await svc.listDumpsters(db, {})) as any[]).some((c) => c.id === ids.d), false, 'the page drops out of the list when payment stops')
})

test('portal needs an existing customer', async () => {
  assert.equal((await startPortal(db, ids.h2)).url, 'https://portal.stripe.test/p1')
  assert.match(await err(startPortal(db, ids.c)), /no subscription/)
})

test('a failed attempt is retried, not skipped: the event is remembered only after it worked', async () => {
  await acct('r1', 'hauler')
  const e = ev('customer.subscription.created', sub(ids.r1, 'pro', 'active', 'cus_r1', 'sub_r1'))
  const real = db.query
  let boom = true
  ;(db as any).query = async (t: string, p?: unknown[]) => { if (boom && /apply_subscription/.test(t)) throw new Error('db hiccup'); return real(t, p) }
  assert.match(await err(handleEvent(db, e)), /db hiccup/)
  ;(db as any).query = real; boom = false
  assert.equal(await handleEvent(db, e), 'plan pro active', 'Stripe retries the same event and now it is applied')
  assert.equal(await tier('r1'), 'pro')
  assert.equal(await handleEvent(db, e), 'duplicate')
})

test('events out of order and a second subscription cannot undo or hijack a paid plan', async () => {
  await acct('o1', 'hauler')
  await handleEvent(db, ev('customer.subscription.created', sub(ids.o1, 'pro', 'active', 'cus_o1', 'sub_a'), 2000))
  await handleEvent(db, ev('customer.subscription.deleted', sub(ids.o1, 'pro', 'canceled', 'cus_o1', 'sub_a'), 3000))
  assert.equal(await tier('o1'), 'free')
  assert.match(await handleEvent(db, ev('customer.subscription.updated', sub(ids.o1, 'pro', 'active', 'cus_o1', 'sub_a'), 2500)), /older event/)
  assert.equal(await tier('o1'), 'free', 'a late active does not bring a canceled plan back')
  // two live subscriptions: the first one stays, and cancelling the extra one does not downgrade the account
  await handleEvent(db, ev('customer.subscription.created', sub(ids.o1, 'crew', 'active', 'cus_o1', 'sub_b'), 4000))
  assert.equal(await tier('o1'), 'crew')
  assert.match(await handleEvent(db, ev('customer.subscription.created', sub(ids.o1, 'pro', 'active', 'cus_o1', 'sub_c'), 4100)), /other subscription/)
  assert.equal(await tier('o1'), 'crew')
  await handleEvent(db, ev('customer.subscription.deleted', sub(ids.o1, 'pro', 'canceled', 'cus_o1', 'sub_c'), 4200))
  assert.equal(await tier('o1'), 'crew', 'cancelling the duplicate leaves the real plan alone')
})

test('messages that only appear when the free launch is OFF never say things are free', async () => {
  const { readFileSync } = await import('node:fs')
  const errors = readFileSync(new URL('../api/_lib/errors.ts', import.meta.url), 'utf8')
  for (const line of errors.split('\n').filter((l) => /_not_in_plan|billing_not_open/.test(l))) assert.doesNotMatch(line, /free while we launch|free during/i, line.trim())
  for (const f of ['billing.ts', 'square.ts']) assert.doesNotMatch(readFileSync(new URL(`../api/_lib/${f}`, import.meta.url), 'utf8'), /Everything is free while we launch/, f)
})
