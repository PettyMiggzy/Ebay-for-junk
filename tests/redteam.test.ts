/**
 * Red-team tests: each one tries to break a rule on purpose (bad numbers, wrong user, wrong time, races,
 * injection) and checks the system holds. Add a test here whenever a new rule is added.
 */
import assert from 'node:assert/strict'
import { before, test } from 'node:test'
import type { Db } from '../api/_lib/db.js'
import * as svc from '../api/_lib/service.js'
import { err, freshDb } from './helpers.js'

let db: Db
let pg: Awaited<ReturnType<typeof freshDb>>['pg']
const ids: Record<string, string> = {}
const acct = async (key: string, tier: string, role = 'hauler') => {
  const r = await pg.query<{ id: string }>('insert into jj.accounts (email,name,role,tier,metro_id,radius_mi) values ($1,$2,$3,$4,$5,$6) returning id', [`${key}@t.dev`, key, role, tier, 'dal', 25])
  ids[key] = r.rows[0].id
}
const base = { title: 'Old couch at curb', description: 'Three seat couch, no stairs.', category: 'Furniture', size: 'A few items', access: 'Curbside', metro_id: 'dal', get_it_now_cents: 20000, hours: 48, photos: ['https://e.com/a.jpg'] }
// tests create lots of jobs, so retire old ones before the 10-open-jobs cap bites (the cap has its own test)
const post = async (extra: Record<string, unknown> = {}, owner = 'owner') => {
  if (owner === 'owner') await pg.query("update jj.listings set status='expired' where owner_id=$1 and status='open'", [ids.owner])
  return svc.createListing(db, ids[owner], { ...base, ...extra })
}
const open = async (id: string) => { await pg.query("update jj.listings set early_until = now() - interval '1 minute' where id = $1", [id]) }
const mk = async (extra: Record<string, unknown> = {}, owner = 'owner') => { const l = (await post(extra, owner)) as any; await open(l.id); return l.id as string }
const status = async (id: string) => (await pg.query<{ status: string }>('select status from jj.listings where id=$1', [id])).rows[0].status
const queue = async (kind: string) => (await pg.query<{ account_id: string; payload: any }>('select account_id, payload from jj.notification_queue where kind=$1', [kind])).rows
const day = (offset: number) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10)

before(async () => {
  ;({ pg, db } = await freshDb())
  await acct('owner', 'free', 'customer'); await acct('other', 'free', 'customer'); await acct('biz', 'free', 'commercial')
  await acct('h1', 'pro'); await acct('h2', 'pro'); await acct('h3', 'hauler')
  for (const k of ['owner', 'h1', 'h2']) await pg.query("insert into jj.channels (account_id, channel, address, enabled) values ($1,'email',$2,true)", [ids[k], `${k}@t.dev`])
})

test('minimum price is $50 no matter how it is sent', async () => {
  for (const bad of [0, 1, 500, 4999, -5000, 5000.5, '5000', null, NaN, 1e12, '1e4', ' 6000 '] as unknown[]) {
    assert.notEqual(await err(post({ get_it_now_cents: bad })), 'NO_ERROR', `price ${String(bad)} must be rejected`)
  }
  assert.equal(await err(post({ get_it_now_cents: 5000 })), 'NO_ERROR')
  // straight at the table, skipping the API
  assert.notEqual(await err(pg.query("update jj.listings set get_it_now_cents = 4999 where id = (select id from jj.listings limit 1)")), 'NO_ERROR')
})

test('auto-hire: first bid at or under the price wins instantly, nobody can bid after', async () => {
  const id = await mk({ get_it_now_cents: 20000, auto_accept_cents: 15000 })
  await svc.placeBid(db, ids.h1, id, 18000)                    // above the auto price: just a bid
  assert.equal(await status(id), 'open')
  const b = await svc.placeBid(db, ids.h2, id, 14000) as any   // at or under: hired
  assert.equal(await status(id), 'awarded')
  const a = (await pg.query<any>('select * from jj.awards where listing_id=$1', [id])).rows
  assert.equal(a.length, 1); assert.equal(a[0].via, 'auto'); assert.equal(a[0].hauler_id, ids.h2); assert.equal(a[0].amount_cents, b.amount_cents)
  assert.equal(await err(svc.placeBid(db, ids.h1, id, 13000)), 'auction_closed')
  assert.equal(await err(svc.buyNow(db, ids.h1, id)), 'auction_closed')
  assert.equal(await err(svc.makeOffer(db, ids.h1, id, { amount_cents: 30000 })), 'auction_closed')
  assert.ok((await queue('won')).some((r) => r.account_id === ids.h2 && r.payload.listing_id === id))
  assert.ok((await queue('awarded')).some((r) => r.account_id === ids.owner && r.payload.listing_id === id))
})

test('auto-hire: two bidders racing at the same moment produce exactly one winner', async () => {
  const id = await mk({ get_it_now_cents: 20000, auto_accept_cents: 20000 })
  const res = await Promise.allSettled([svc.placeBid(db, ids.h1, id, 15000), svc.placeBid(db, ids.h2, id, 15000)])
  assert.equal(res.filter((r) => r.status === 'fulfilled').length, 1)
  assert.equal((await pg.query<any>('select count(*)::int n from jj.awards where listing_id=$1', [id])).rows[0].n, 1)
})

test('auto-hire price cannot be nonsense', async () => {
  assert.equal(await err(post({ get_it_now_cents: 20000, auto_accept_cents: 20001 })), 'bad_auto')   // above the ceiling
  assert.equal(await err(post({ get_it_now_cents: 20000, auto_accept_cents: 3000 })), 'bad_auto')    // below anything biddable (floor is $70)
  assert.notEqual(await err(post({ auto_accept_cents: -5 })), 'NO_ERROR')
  assert.notEqual(await err(post({ auto_accept_cents: 'cheap' })), 'NO_ERROR')
  assert.equal(await err(post({ get_it_now_cents: 20000, auto_accept_cents: 20000 })), 'NO_ERROR')   // equal to the ceiling is fine
})

test('raising the price drops an auto-hire price that can no longer be reached', async () => {
  const id = await mk({ get_it_now_cents: 10000, auto_accept_cents: 5000 })
  await svc.raisePrice(db, ids.owner, id, 30000)  // new floor $105 is above the old auto-hire $50
  assert.equal((await pg.query<any>('select auto_accept_cents a from jj.listings where id=$1', [id])).rows[0].a, null)
  const keep = await mk({ get_it_now_cents: 10000, auto_accept_cents: 9000 })
  await svc.raisePrice(db, ids.owner, keep, 12000)
  assert.equal((await pg.query<any>('select auto_accept_cents a from jj.listings where id=$1', [keep])).rows[0].a, 9000)
})

test('pickup day: bad dates, auctions that outlast the pickup day, and valid combinations', async () => {
  assert.equal(await err(post({ pickup_on: day(-5) })), 'bad_pickup')
  assert.equal(await err(post({ pickup_on: day(45) })), 'bad_pickup')
  assert.notEqual(await err(post({ pickup_on: '2026-13-45' })), 'NO_ERROR')
  assert.notEqual(await err(post({ pickup_on: "2026-10-09'; drop table jj.listings;--" })), 'NO_ERROR')
  assert.equal(await err(post({ pickup_on: day(0), hours: 72 })), 'auction_too_long')              // cannot bid for 3 days if it must go today
  assert.equal(await err(post({ pickup_on: day(0), hours: 2 })), 'NO_ERROR')
  assert.equal(await err(post({ pickup_on: day(1), hours: 24 })), 'NO_ERROR')
  assert.equal(await err(post({ pickup_on: day(10), hours: 72 })), 'NO_ERROR')
  assert.equal(await err(post({})), 'NO_ERROR')                                                     // any day
})

test('digest: top 3 lowest bids, once per 24 hours, only when asked, only to the owner', async () => {
  const on = await mk({ get_it_now_cents: 40000, digest: true })
  const offRow = (await svc.createListing(db, ids.owner, { ...base, get_it_now_cents: 40000 })) as any
  await open(offRow.id)
  const off = offRow.id as string
  await db.query('select jj.close_expired()')
  assert.equal((await queue('digest')).filter((r) => r.payload.listing_id === on).length, 0)          // no bids yet, nothing to send
  for (const [k, amt] of [['h1', 36000], ['h2', 32000], ['h3', 28000], ['h1', 24000]] as const) { await svc.placeBid(db, ids[k], on, amt); await svc.placeBid(db, ids[k], off, amt) }
  await db.query('select jj.close_expired()')
  await db.query('select jj.close_expired()')
  const sent = (await queue('digest')).filter((r) => r.payload.listing_id === on)
  assert.equal(sent.length, 1)                                                                          // once, even though the cron ran twice
  assert.equal(sent[0].account_id, ids.owner)
  assert.deepEqual(sent[0].payload.lowest.map((x: any) => x.amount_cents), [24000, 28000, 32000])
  assert.equal((await queue('digest')).filter((r) => r.payload.listing_id === off).length, 0)
  await pg.query("update jj.listings set digest_at = now() - interval '25 hours' where id = $1", [on])
  await db.query('select jj.close_expired()')
  assert.equal((await queue('digest')).filter((r) => r.payload.listing_id === on).length, 2)          // next day, again
})

test('cancel: owner only, only before any bid, then it is gone for everyone', async () => {
  const id = await mk()
  await svc.makeOffer(db, ids.h1, id, { amount_cents: 30000 })
  assert.equal(await err(svc.cancelListing(db, ids.other, id)), 'not_owner')                           // someone else's job
  assert.equal(await err(svc.cancelListing(db, ids.h1, id)), 'not_owner')
  await svc.cancelListing(db, ids.owner, id)
  assert.equal(await status(id), 'cancelled')
  assert.equal((await svc.listOffers(db, ids.owner, id) as any[])[0].status, 'lapsed')
  assert.equal(await err(svc.cancelListing(db, ids.owner, id)), 'auction_closed')                      // twice
  assert.equal(await err(svc.placeBid(db, ids.h1, id, 15000)), 'auction_closed')
  assert.equal(await err(svc.buyNow(db, ids.h1, id)), 'auction_closed')
  assert.equal(await err(svc.makeOffer(db, ids.h2, id, { amount_cents: 31000 })), 'auction_closed')
  assert.equal(await err(svc.raisePrice(db, ids.owner, id, 30000)), 'auction_closed')
  const list = await svc.listListings(db, {}) as any
  assert.ok(!list.listings.some((l: any) => l.id === id))
  const bid = await mk(); await svc.placeBid(db, ids.h1, bid, 15000)
  assert.equal(await err(svc.cancelListing(db, ids.owner, bid)), 'listing_has_bids')                   // haulers already committed
  const won = await mk(); await svc.buyNow(db, ids.h1, won)
  assert.equal(await err(svc.cancelListing(db, ids.owner, won)), 'auction_closed')
})

test('open-job cap stops spam: 10 for customers, 50 for businesses, cancelling frees a slot', async () => {
  await pg.query("update jj.listings set status='cancelled' where owner_id=$1", [ids.other])
  const made: string[] = []
  for (let i = 0; i < 10; i++) made.push(((await post({}, 'other')) as any).id)
  assert.equal(await err(post({}, 'other')), 'too_many_listings')
  await svc.cancelListing(db, ids.other, made[0])
  assert.equal(await err(post({}, 'other')), 'NO_ERROR')
  for (let i = 0; i < 50; i++) await post({}, 'biz')
  assert.equal(await err(post({}, 'biz')), 'too_many_listings')
})

test('bad bids: zero, negative, fractional, text, huge, below the floor, on an ended auction', async () => {
  const id = await mk({ get_it_now_cents: 20000 })
  for (const bad of [0, -100, 150.5, 'abc', '1e3', null, undefined, 1e15, NaN, Infinity] as unknown[]) {
    assert.notEqual(await err(svc.placeBid(db, ids.h1, id, bad)), 'NO_ERROR', `bid ${String(bad)} must be rejected`)
  }
  assert.equal(await err(svc.placeBid(db, ids.h1, id, 100)), 'below_floor')
  await pg.query("update jj.listings set ends_at = now() - interval '1 second' where id = $1", [id])
  assert.equal(await err(svc.placeBid(db, ids.h1, id, 15000)), 'auction_closed')                       // even before the cron closes it
})

test('wrong people cannot act: owner accepting for others, double accept, bidding on your own job', async () => {
  const id = await mk()
  const b = await svc.placeBid(db, ids.h1, id, 15000) as any
  assert.equal(await err(svc.acceptBid(db, ids.other, id, b.id)), 'not_owner')
  assert.equal(await err(svc.placeBid(db, ids.owner, id, 14000)), 'own_listing')
  assert.equal(await err(svc.acceptBid(db, ids.owner, id, b.id)), 'NO_ERROR')
  assert.equal(await err(svc.acceptBid(db, ids.owner, id, b.id)), 'auction_closed')                    // second accept
  assert.equal((await pg.query<any>('select count(*)::int n from jj.awards where listing_id=$1', [id])).rows[0].n, 1)
})

test('injection: SQL in search, title and notes is treated as plain text', async () => {
  const evil = "x'; drop table jj.listings; --"
  await svc.listListings(db, { q: evil })
  await svc.listListings(db, { q: '%_\\', state: evil, category: evil, metro: evil } as any)
  const l = (await post({ title: "Robert'); DROP TABLE jj.bids;--" })) as any
  assert.equal(l.title, "Robert'); DROP TABLE jj.bids;--")
  const id = await mk()
  await svc.makeOffer(db, ids.h1, id, { amount_cents: 30000, note: "<img src=x onerror=alert(1)>'; delete from jj.offers;--" })
  assert.equal((await svc.listOffers(db, ids.owner, id) as any[]).length, 1)
  assert.equal((await pg.query<any>('select count(*)::int n from jj.listings')).rows[0].n > 0, true)
})

test('mass assignment: extra fields in a request cannot set owner, status, tier or id', async () => {
  const l = (await svc.createListing(db, ids.owner, { ...base, owner_id: ids.other, status: 'awarded', id: '00000000-0000-0000-0000-000000000000', tier: 'crew', floor_cents: 2500, early_until: '2000-01-01' })) as any
  assert.equal(l.owner_id, ids.owner); assert.equal(l.status, 'open'); assert.notEqual(l.id, '00000000-0000-0000-0000-000000000000')
  assert.ok(l.floor_cents > 2500 || l.get_it_now_cents <= 7500)
  assert.ok(new Date(l.early_until).getTime() > Date.now())
})

test('a hauler cannot outbid themselves to spam the customer', async () => {
  const id = await mk({ get_it_now_cents: 40000 })
  await svc.placeBid(db, ids.h1, id, 30000)
  assert.equal(await err(svc.placeBid(db, ids.h1, id, 20000)), 'already_low')
  await svc.placeBid(db, ids.h2, id, 25000)
  assert.equal(await err(svc.placeBid(db, ids.h1, id, 20000)), 'NO_ERROR')   // fine again once someone else is lower
  const n = (await queue('new_bid')).filter((r) => r.payload.listing_id === id && r.account_id === ids.owner).length
  assert.equal(n, 3)
})

test('changing an offer over and over alerts the customer once per 10 minutes, and offers are capped at 20', async () => {
  const id = await mk({ get_it_now_cents: 10000 })
  for (let a = 20000; a < 20000 + 10 * 500; a += 500) await svc.makeOffer(db, ids.h1, id, { amount_cents: a })
  assert.equal((await queue('new_offer')).filter((r) => r.payload.listing_id === id).length, 1)
  await pg.query("update jj.offers set created_at = now() - interval '11 minutes' where listing_id = $1", [id])
  await svc.makeOffer(db, ids.h1, id, { amount_cents: 29000 })
  assert.equal((await queue('new_offer')).filter((r) => r.payload.listing_id === id).length, 2)
  const crowded = await mk({ get_it_now_cents: 10000 })
  for (let i = 0; i < 20; i++) {
    const r = await pg.query<{ id: string }>("insert into jj.accounts (email,name,role,tier,metro_id,radius_mi) values ($1,'x','hauler','pro','dal',25) returning id", [`spam${i}@t.dev`])
    await svc.makeOffer(db, r.rows[0].id, crowded, { amount_cents: 15000 })
  }
  assert.equal(await err(svc.makeOffer(db, ids.h2, crowded, { amount_cents: 15000 })), 'too_many_offers')
  assert.equal(await err(svc.makeOffer(db, ids.h1, crowded, { amount_cents: 16000 })), 'too_many_offers')
})

test('the public job page hides the owner id and private settings', async () => {
  const id = await mk({ digest: true, auto_accept_cents: 15000 })
  const j = (await svc.getListing(db, id)) as Record<string, unknown>
  for (const k of ['owner_id', 'digest', 'digest_at', 'nudged_at']) assert.equal(k in j, false, `${k} must not be public`)
  assert.equal(j.auto_accept_cents, 15000)   // haulers should see the instant-hire price
  const list = (await svc.listListings(db, {})) as any
  for (const row of list.listings) for (const k of ['owner_id', 'digest', 'nudged_at']) assert.equal(k in row, false)
})

test('the home-state rule compares country too, so a same-code province cannot slip through', async () => {
  await pg.query("insert into jj.metros (id, city, region, country, lat, lng) values ('xx1','Faketon','TX','CA',32.8,-96.8)")
  await pg.query("insert into jj.accounts (id, email, name, role, tier, metro_id, radius_mi) values (gen_random_uuid(), 'canada@t.dev', 'canada', 'hauler', 'pro', 'xx1', 25)")
  const c = (await pg.query<{ id: string }>("select id from jj.accounts where email='canada@t.dev'")).rows[0].id
  const id = await mk()
  assert.equal(await err(svc.placeBid(db, c, id, 15000)), 'outside_state')
})
