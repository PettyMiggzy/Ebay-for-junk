/** Auto-bid: keeps a hauler in the lead with ordinary bids, never below their floor, and cannot be used to break the bidding rules. */
import assert from 'node:assert/strict'
import { before, test } from 'node:test'
import type { Db } from '../api/_lib/db.js'
import { setDb } from '../api/_lib/db.js'
import * as svc from '../api/_lib/service.js'
import * as autobidRoute from '../api/listings/[id]/autobid.js'
import { err, freshDb } from './helpers.js'

let db: Db
let pg: Awaited<ReturnType<typeof freshDb>>['pg']
const ids: Record<string, string> = {}
const acct = async (k: string, o: { role?: string; tier?: string; metro?: string } = {}) => {
  ids[k] = (await pg.query<{ id: string }>('insert into jj.accounts (email,name,role,tier,metro_id,email_verified_at) values ($1,$2,$3,$4,$5,now()) returning id', [`${k}@t.dev`, k, o.role ?? 'hauler', o.tier ?? 'free', o.metro ?? 'dal'])).rows[0].id
}
const free = (on: boolean) => pg.query("update jj.settings set value=$1 where key='launch_free'", [on ? '1' : '0'])
const base = { title: 'Old couch at curb', description: 'Three seat couch, no stairs.', category: 'Furniture', size: 'A few items', access: 'Curbside', metro_id: 'dal', get_it_now_cents: 20000, hours: 48, photos: ['https://e.com/a.jpg'] }
// one customer may have 10 jobs open, so retire the oldest ones when the tests post many
const mk = async (extra: Record<string, unknown> = {}) => {
  await pg.query("update jj.listings set status='expired' where id in (select id from jj.listings where owner_id=$1 and status='open' order by created_at desc offset 8)", [ids.owner])
  return ((await svc.createListing(db, ids.owner, { ...base, ...extra })) as any).id as string
}
const bids = async (l: string) => (await pg.query<any>('select hauler_id, amount_cents from jj.bids where listing_id=$1 order by created_at, amount_cents desc', [l])).rows
const low = async (l: string) => (await pg.query<any>('select min(amount_cents) m from jj.bids where listing_id=$1', [l])).rows[0].m as number

before(async () => {
  ;({ pg, db } = await freshDb())
  setDb(db)
  await free(true)
  await acct('owner', { role: 'customer' })
  for (const k of ['a', 'b', 'c']) await acct(k)
  await acct('far', { metro: 'hou' })
})

const step = (low: number) => Math.max(500, Math.ceil((low * 0.02) / 100) * 100)

test('auto-bid places the first bid one step under Get It Now, answers a rival, and stops at the floor', async () => {
  const l = await mk()
  const ab = (await svc.setAutoBid(db, ids.a, l, { floor_cents: 15000 })) as any
  assert.equal(ab.active, true)
  assert.equal(await low(l), 19500)
  await svc.placeBid(db, ids.b, l, 19000)
  assert.equal(await low(l), 18500)                                  // a answered with the smallest allowed step
  assert.equal((await bids(l)).at(-1).hauler_id, ids.a)
  await svc.placeBid(db, ids.b, l, 15200)                            // too low for a's floor of $150
  assert.equal(await low(l), 15200)
  assert.equal((await bids(l)).at(-1).hauler_id, ids.b)
})

test('two auto-bids duel by the normal steps; the lower floor wins and no step breaks the 2% / $5 rule', async () => {
  const l = await mk()
  await svc.setAutoBid(db, ids.a, l, { floor_cents: 16000 })
  await svc.setAutoBid(db, ids.b, l, { floor_cents: 17000 })
  const all = await bids(l)
  assert.ok(all.length >= 5)
  for (let i = 1; i < all.length; i++) assert.ok(all[i - 1].amount_cents - all[i].amount_cents >= step(all[i - 1].amount_cents), `step ${i}`)
  assert.equal(await low(l), 16500)
  assert.equal(all.at(-1).hauler_id, ids.a)
  assert.ok(all.every((b: any) => b.hauler_id !== ids.b || b.amount_cents >= 17000), 'b never went under its floor')
  assert.ok(all.every((b: any) => b.hauler_id !== ids.a || b.amount_cents >= 16000), 'a never went under its floor')
})

test('an auto-bid never goes under the customer minimum', async () => {
  const l = await mk()
  const fl = (await pg.query<any>('select floor_cents f from jj.listings where id=$1', [l])).rows[0].f
  await svc.setAutoBid(db, ids.a, l, { floor_cents: 100 })
  await svc.placeBid(db, ids.b, l, fl + 600)
  assert.equal(await low(l), Math.max(fl, fl + 600 - step(fl + 600)))
  assert.ok((await low(l)) >= fl)
  await svc.placeBid(db, ids.b, l, fl)                               // b takes the minimum; a cannot go under it
  assert.equal(await low(l), fl)
  assert.equal((await bids(l)).at(-1).hauler_id, ids.b)
})

test('an auto-bid that reaches the customer\'s instant-hire price hires that hauler and the auction closes', async () => {
  const l = await mk({ auto_accept_cents: 18000 })
  await svc.setAutoBid(db, ids.a, l, { floor_cents: 15000 })
  await svc.placeBid(db, ids.b, l, 18500)
  const aw = (await pg.query<any>('select hauler_id, amount_cents, via from jj.awards where listing_id=$1', [l])).rows
  assert.deepEqual(aw, [{ hauler_id: ids.a, amount_cents: 18000, via: 'auto' }])
  assert.equal(await err(svc.placeBid(db, ids.c, l, 10000)), 'auction_closed')
})

test('who may use it: haulers only, on jobs they could bid on, with a floor that can actually bid', async () => {
  const l = await mk()
  assert.equal(await err(svc.setAutoBid(db, ids.owner, l, { floor_cents: 15000 })), 'not_hauler')
  assert.equal(await err(svc.setAutoBid(db, ids.far, l, { floor_cents: 15000 })), 'outside_radius')
  assert.equal(await err(svc.setAutoBid(db, ids.a, l, { floor_cents: 19600 })), 'auto_floor_too_high')   // the next bid would be $195
  for (const bad of [undefined, -5, 0, 99, 'abc', 1e9, null, {}]) assert.notEqual(await err(svc.setAutoBid(db, ids.a, l, { floor_cents: bad })), 'NO_ERROR', String(bad))
  assert.equal(await err(svc.setAutoBid(db, ids.a, '00000000-0000-4000-8000-000000000000', { floor_cents: 15000 })), 'listing_not_found')
  assert.equal(await err(svc.setAutoBid(db, ids.a, l, { floor_cents: 19500 })), 'NO_ERROR')
  await pg.query("update jj.listings set status='cancelled' where id=$1", [l])
  assert.equal(await err(svc.setAutoBid(db, ids.b, l, { floor_cents: 15000 })), 'auction_closed')
  assert.equal(await err(svc.setAutoBid(db, ids.b, (await mk({ hours: 2 })), { floor_cents: 100 })), 'NO_ERROR')
  assert.equal((await pg.query<any>("select count(*)::int n from jj.bids where hauler_id=$1 and amount_cents<100", [ids.b])).rows[0].n, 0)
})

test('suspended or blocked haulers cannot use it, and cancelling someone else\'s auto-bid does nothing', async () => {
  const l = await mk()
  await acct('banned'); await pg.query('update jj.accounts set strikes=3 where id=$1', [ids.banned])
  assert.equal(await err(svc.setAutoBid(db, ids.banned, l, { floor_cents: 15000 })), 'suspended')
  await svc.setAutoBid(db, ids.a, l, { floor_cents: 15000 })
  await svc.removeAutoBid(db, ids.b, l)
  assert.equal((await pg.query<any>('select count(*)::int n from jj.auto_bids where listing_id=$1 and hauler_id=$2', [l, ids.a])).rows[0].n, 1)
  await svc.removeAutoBid(db, ids.a, l)
  assert.equal((await pg.query<any>('select count(*)::int n from jj.auto_bids where listing_id=$1', [l])).rows[0].n, 0)
  await svc.placeBid(db, ids.b, l, 15000)
  assert.equal((await bids(l)).at(-1).hauler_id, ids.b, 'a cancelled auto-bid does not answer')
})

test('at most 20 open jobs at once per hauler, but changing an existing floor is always fine', async () => {
  await acct('o1', { role: 'customer' }); await acct('o2', { role: 'customer' }); await acct('o3', { role: 'customer' })
  await acct('many')
  const made: string[] = []
  for (let i = 0; i < 21; i++) made.push(((await svc.createListing(db, ids[['o1', 'o2', 'o3'][i % 3]], base)) as any).id)
  for (let i = 0; i < 20; i++) await svc.setAutoBid(db, ids.many, made[i], { floor_cents: 15000 })
  assert.equal(await err(svc.setAutoBid(db, ids.many, made[20], { floor_cents: 15000 })), 'too_many_auto_bids')
  assert.equal(await err(svc.setAutoBid(db, ids.many, made[0], { floor_cents: 16000 })), 'NO_ERROR')
  assert.equal(((await svc.listAutoBids(db, ids.many)) as any[]).length, 20)
  assert.ok(((await svc.listAutoBids(db, ids.many)) as any[]).every((r) => r.leading === true))
})

test('paid-plan mode: free accounts cannot turn it on; Pro can; a lapsed plan switches it off instead of bidding', async (t) => {
  t.after(() => free(true))
  const l = await mk()
  await svc.setAutoBid(db, ids.a, l, { floor_cents: 15000 })
  await acct('pro', { tier: 'pro' })
  await free(false)
  assert.equal(await err(svc.setAutoBid(db, ids.c, await mk(), { floor_cents: 15000 })), 'autobid_not_in_plan')
  await acct('hplan', { tier: 'hauler' })
  assert.equal(await err(svc.setAutoBid(db, ids.hplan, await mk(), { floor_cents: 15000 })), 'autobid_not_in_plan')
  assert.equal(await err(svc.setAutoBid(db, ids.pro, await mk(), { floor_cents: 15000 })), 'NO_ERROR')
  // a's plan ended with the launch: a rival's bid must not make a bid for them
  const before = (await bids(l)).length
  await svc.placeBid(db, ids.pro, l, 17000)
  assert.equal((await bids(l)).length, before + 1)
  const row = (await pg.query<any>('select active, note from jj.auto_bids where listing_id=$1 and hauler_id=$2', [l, ids.a])).rows[0]
  assert.equal(row.active, false)
  assert.match(row.note, /autobid_not_in_plan|subscription_required/)
  await free(true)
})

test('deleting an account removes its auto-bids and bids on open jobs', async () => {
  await acct('gone')
  const l = await mk()
  await svc.setAutoBid(db, ids.gone, l, { floor_cents: 15000 })
  await pg.query('select jj.delete_account($1)', [ids.gone])
  assert.equal((await pg.query<any>('select count(*)::int n from jj.auto_bids where hauler_id=$1', [ids.gone])).rows[0].n, 0)
  assert.equal((await pg.query<any>('select count(*)::int n from jj.bids where hauler_id=$1', [ids.gone])).rows[0].n, 0)
  await svc.placeBid(db, ids.b, l, 15000)
  assert.equal((await bids(l)).every((b: any) => b.hauler_id !== ids.gone), true)
})

test('the route needs a signed-in user', async () => {
  const id = await mk()
  for (const method of ['PUT', 'DELETE'] as const) {
    const r = await (autobidRoute as any)[method](new Request(`http://x/api/listings/${id}/autobid`, { method, headers: { 'content-type': 'application/json' }, body: method === 'PUT' ? JSON.stringify({ floor_cents: 15000 }) : undefined }))
    assert.equal(r.status, 401, method)
  }
  assert.equal((await pg.query<any>('select count(*)::int n from jj.auto_bids where listing_id=$1', [id])).rows[0].n, 0)
})
