/** Price guide: real hired prices only, never from too few jobs or too few haulers, and only for haulers on a plan that includes it. */
import assert from 'node:assert/strict'
import { before, test } from 'node:test'
import type { Db } from '../api/_lib/db.js'
import { setDb } from '../api/_lib/db.js'
import * as svc from '../api/_lib/service.js'
import * as guideRoute from '../api/listings/[id]/priceguide.js'
import { err, freshDb } from './helpers.js'

let db: Db
let pg: Awaited<ReturnType<typeof freshDb>>['pg']
const ids: Record<string, string> = {}
const acct = async (k: string, o: { role?: string; tier?: string } = {}) => {
  ids[k] = (await pg.query<{ id: string }>('insert into jj.accounts (email,name,role,tier,metro_id,email_verified_at) values ($1,$2,$3,$4,$5,now()) returning id', [`${k}@t.dev`, k, o.role ?? 'hauler', o.tier ?? 'free', 'dal'])).rows[0].id
}
const free = (on: boolean) => pg.query("update jj.settings set value=$1 where key='launch_free'", [on ? '1' : '0'])
const base = { title: 'Old couch at curb', description: 'Three seat couch, no stairs.', category: 'Furniture', size: 'A few items', access: 'Curbside', metro_id: 'dal', get_it_now_cents: 30000, hours: 48, photos: ['https://e.com/a.jpg'] }
let owners = 0
/** a finished sale: a customer, a job in the given city and category, hired at this price by this hauler */
const sale = async (hauler: string, cents: number, o: { via?: string; cat?: string; metro?: string; daysAgo?: number; status?: string; original?: number } = {}) => {
  const c = (await pg.query<{ id: string }>('insert into jj.accounts (email,name,role,tier,metro_id,email_verified_at) values ($1,$2,$3,$4,$5,now()) returning id', [`c${++owners}@t.dev`, 'c', 'customer', 'free', 'dal'])).rows[0].id
  const l = (await svc.createListing(db, c, { ...base, category: o.cat ?? 'Furniture', metro_id: o.metro ?? 'dal' })) as any
  await pg.query("insert into jj.awards (listing_id, hauler_id, amount_cents, via, at, status, original_cents) values ($1,$2,$3,$4, now() - make_interval(days => $5), $6, $7)", [l.id, ids[hauler], cents, o.via ?? 'bid', o.daysAgo ?? 3, o.status ?? 'completed', o.original ?? null])
  await pg.query("update jj.listings set status='closed' where id=$1", [l.id])
}
const guide = async (k: string, listing: string) => (await svc.priceGuide(db, ids[k], listing)) as any
let target: string
const fresh = async () => {
  await pg.query("update jj.listings set status='expired' where owner_id=$1 and status='open'", [ids.cust])
  return ((await svc.createListing(db, ids.cust, base)) as any).id as string
}

before(async () => {
  ;({ pg, db } = await freshDb())
  setDb(db)
  await free(true)
  for (const k of ['h1', 'h2', 'h3', 'pro']) await acct(k, k === 'pro' ? { tier: 'pro' } : {})
  await acct('cust', { role: 'customer' })
  target = await fresh()
})

test('not enough jobs: no number is shown', async () => {
  for (const c of [20000, 21000, 22000, 23000]) await sale('h1', c)
  assert.deepEqual(await guide('h2', target), { enough: false })
})

test('five jobs but only two haulers: still no number (one pair of accounts could set the price)', async () => {
  await sale('h2', 24000)
  assert.deepEqual(await guide('h3', target), { enough: false })
})

test('six jobs from three haulers: middle price and typical range, rounded to whole dollars', async () => {
  await sale('h3', 25000)
  const g = await guide('h1', target)
  assert.deepEqual(g, { enough: true, jobs: 6, median_cents: 22500, low_cents: 21300, high_cents: 23800, category: 'Furniture', city: 'Dallas' })
})

test('only real competition counts: Get It Now, offers, old jobs, other cities and categories, and no-shows are left out', async () => {
  const before = await guide('h1', target)
  await sale('h1', 99900, { via: 'buy' }); await sale('h2', 99900, { via: 'offer' }); await sale('h3', 99900, { daysAgo: 200 })
  await sale('h1', 99900, { cat: 'Appliances' }); await sale('h2', 99900, { metro: 'hou' }); await sale('h3', 99900, { status: 'customer_no_show' })
  assert.deepEqual(await guide('h1', target), before)
  await sale('h1', 99900, { via: 'accepted', original: 26000 })                       // the hiring price is used, not a later change
  const after = await guide('h1', target)
  assert.equal(after.jobs, 7)
  assert.ok(after.high_cents < 99900)
})

test('who can ask: haulers only, on a real visible job, and on the plan that includes it', async () => {
  assert.equal(await err(svc.priceGuide(db, ids.cust, target)), 'not_hauler')
  assert.equal(await err(svc.priceGuide(db, ids.h1, '00000000-0000-4000-8000-000000000000')), 'listing_not_found')
  await pg.query('update jj.listings set hidden=true where id=$1', [target])
  assert.equal(await err(svc.priceGuide(db, ids.h1, target)), 'listing_not_found')
  await pg.query('update jj.listings set hidden=false where id=$1', [target])
  await free(false)
  try {
    assert.equal(await err(svc.priceGuide(db, ids.h1, target)), 'priceguide_not_in_plan')
    assert.equal((await guide('pro', target)).enough, true)
  } finally { await free(true) }
})

test('the route needs a signed-in user', async () => {
  const r = await guideRoute.GET(new Request(`http://x/api/listings/${target}/priceguide`))
  assert.equal(r.status, 401)
})
