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
  await pg.query("update jj.accounts set phone = '2145550100'")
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
    const r = await pg.query<{ id: string }>("insert into jj.accounts (email,name,role,tier,metro_id,radius_mi,phone) values ($1,'x','hauler','pro','dal',25,'2145550101') returning id", [`spam${i}@t.dev`])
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
  await pg.query("insert into jj.accounts (id, email, name, role, tier, metro_id, radius_mi, phone) values (gen_random_uuid(), 'canada@t.dev', 'canada', 'hauler', 'pro', 'xx1', 25, '2145550102')")
  const c = (await pg.query<{ id: string }>("select id from jj.accounts where email='canada@t.dev'")).rows[0].id
  const id = await mk()
  assert.equal(await err(svc.placeBid(db, c, id, 15000)), 'outside_state')
})

// ---------- after the award: contact, completion, no-shows ----------
const hire = async (extra: Record<string, unknown> = {}, bidder = 'h1', amount = 15000) => {
  const id = await mk(extra)
  const b = (await svc.placeBid(db, ids[bidder], id, amount)) as any
  await svc.acceptBid(db, ids.owner, id, b.id)
  return id
}
const strikes = async (k: string) => (await pg.query<{ s: number }>('select strikes s from jj.accounts where id=$1', [ids[k]])).rows[0].s

test('phone is optional: no phone can still post, bid, offer and buy; a bad phone is still refused and stored as digits', async () => {
  const r = await pg.query<{ id: string }>("insert into jj.accounts (email,name,role,tier,metro_id,radius_mi) values ('nophone@t.dev','np','hauler','pro','dal',25) returning id")
  const np = r.rows[0].id
  const o = await pg.query<{ id: string }>("insert into jj.accounts (email,name,role,tier,metro_id,radius_mi) values ('nophoneo@t.dev','npo','customer','free','dal',25) returning id")
  const id = await mk()
  assert.equal(await err(svc.makeOffer(db, np, id, { amount_cents: 30000 })), 'NO_ERROR')
  assert.equal(await err(svc.placeBid(db, np, await mk(), 15000)), 'NO_ERROR')
  assert.equal(await err(svc.buyNow(db, np, await mk())), 'NO_ERROR')
  assert.equal(await err(svc.createListing(db, o.rows[0].id, base)), 'NO_ERROR')
  for (const bad of ['123', '12345', 'call me']) {
    assert.notEqual(await err(svc.updateMe(db, np, { phone: bad })), 'NO_ERROR', `phone ${JSON.stringify(bad)} must be rejected`)
  }
  assert.equal((await svc.updateMe(db, np, { phone: '+1 (214) 555-0177' }) as any).phone, '12145550177')
})

test('a hired customer with no phone is reachable by email, and only the two parties get it', async () => {
  const c = (await pg.query<{ id: string }>("insert into jj.accounts (email,name,role,tier,metro_id,radius_mi) values ('mailonly@t.dev','mo','customer','free','dal',25) returning id")).rows[0].id
  const l = (await svc.createListing(db, c, base)) as any
  await open(l.id)
  const b = (await svc.placeBid(db, ids.h1, l.id, 15000)) as any
  assert.equal(await err(svc.jobContact(db, ids.h1, l.id)), 'no_contact_yet', 'nothing before the hire, not even the email')
  await svc.acceptBid(db, c, l.id, b.id)
  const forHauler = (await svc.jobContact(db, ids.h1, l.id)) as any
  assert.equal(forHauler.email, 'mailonly@t.dev'); assert.equal(forHauler.phone, null)
  assert.equal(await err(svc.jobContact(db, ids.h2, l.id)), 'not_party')
})

test('contact details appear only for the customer and the hired hauler, and only while hired', async () => {
  const id = await mk()
  await svc.placeBid(db, ids.h1, id, 15000)
  assert.equal(await err(svc.jobContact(db, ids.owner, id)), 'no_contact_yet')              // nothing hired yet
  const bid = (await pg.query<any>('select id from jj.bids where listing_id=$1', [id])).rows[0].id
  await svc.acceptBid(db, ids.owner, id, bid)
  const forOwner = (await svc.jobContact(db, ids.owner, id)) as any
  const forHauler = (await svc.jobContact(db, ids.h1, id)) as any
  assert.equal(forOwner.counterpart, 'hauler'); assert.equal(forOwner.name, 'h1'); assert.equal(forOwner.phone, '2145550100')
  assert.equal(forHauler.counterpart, 'customer'); assert.equal(forHauler.name, 'owner')
  assert.equal(await err(svc.jobContact(db, ids.h2, id)), 'not_party')                       // a losing hauler
  assert.equal(await err(svc.jobContact(db, ids.other, id)), 'not_party')                    // a stranger
  // no phone number is ever in the public data
  const pub = JSON.stringify([await svc.getListing(db, id), await svc.listListings(db, {}), await svc.listOffers(db, ids.h2, id), await svc.listHaulers(db, {} as any)])
  assert.equal(pub.includes('2145550100'), false)
})

test('completing a job: only the customer, only once, rating 1 to 5, hauler rating updates', async () => {
  const id = await hire()
  assert.equal(await err(svc.jobOutcome(db, ids.h1, id, { action: 'complete', rating: 5 })), 'not_owner')
  assert.equal(await err(svc.jobOutcome(db, ids.other, id, { action: 'complete', rating: 5 })), 'not_owner')
  for (const bad of [0, 6, -1, 2.5, 'five', null]) assert.notEqual(await err(svc.jobOutcome(db, ids.owner, id, { action: 'complete', rating: bad })), 'NO_ERROR', `rating ${String(bad)}`)
  await svc.jobOutcome(db, ids.owner, id, { action: 'complete', rating: 4, review: 'On time' })
  assert.equal(await err(svc.jobOutcome(db, ids.owner, id, { action: 'complete', rating: 1 })), 'not_hired')   // cannot change the rating
  const hp = (await pg.query<any>('select rating, review_count, jobs_completed from jj.hauler_profiles where account_id=$1', [ids.h1])).rows[0]
  assert.equal(hp.review_count, 1); assert.equal(Number(hp.rating), 4); assert.equal(hp.jobs_completed, 1)
  const id2 = await hire({}, 'h1', 14000)
  await svc.jobOutcome(db, ids.owner, id2, { action: 'complete', rating: 5 })
  assert.equal(Number((await pg.query<any>('select rating from jj.hauler_profiles where account_id=$1', [ids.h1])).rows[0].rating), 4.5)
  assert.equal(await err(svc.jobOutcome(db, ids.owner, await mk(), { action: 'complete', rating: 5 })), 'not_hired')  // nobody hired
  assert.match(await err(svc.jobOutcome(db, ids.owner, id, { action: 'delete' })), /Action must be/)
})

test('no-show: only after the pickup day, strikes the hauler, reopens the job, other bids survive', async () => {
  const id = await mk({ get_it_now_cents: 40000 })
  await svc.placeBid(db, ids.h2, id, 30000)
  const mine = (await svc.placeBid(db, ids.h1, id, 20000)) as any
  await svc.acceptBid(db, ids.owner, id, mine.id)
  assert.equal(await err(svc.jobOutcome(db, ids.owner, id, { action: 'no_show' })), 'too_early')          // right after hiring
  assert.equal(await err(svc.jobOutcome(db, ids.h1, id, { action: 'no_show' })), 'not_owner')             // the hauler cannot report themselves away
  assert.equal(await err(svc.jobOutcome(db, ids.other, id, { action: 'no_show' })), 'not_owner')
  await pg.query("update jj.listings set pickup_on = current_date - 1 where id = $1", [id])
  assert.equal(await err(svc.jobOutcome(db, ids.owner, id, { action: 'no_show' })), 'too_early')          // yesterday may still be the pickup day somewhere in the world (a job can be posted for it)
  await pg.query("update jj.listings set pickup_on = current_date - 2 where id = $1", [id])
  await pg.query("update jj.awards set at = now() - interval '3 days' where listing_id = $1", [id])     // hired before the pickup day, as normal
  const before = await strikes('h1')
  await svc.jobOutcome(db, ids.owner, id, { action: 'no_show' })
  assert.equal(await strikes('h1'), before + 1)
  assert.equal(await status(id), 'open')
  assert.equal((await pg.query<any>('select count(*)::int n from jj.awards where listing_id=$1', [id])).rows[0].n, 0)
  assert.equal((await pg.query<any>("select count(*)::int n from jj.award_log where listing_id=$1 and outcome='no_show'", [id])).rows[0].n, 1)
  const left = (await pg.query<any>('select hauler_id from jj.bids where listing_id=$1', [id])).rows.map((r) => r.hauler_id)
  assert.deepEqual(left, [ids.h2])                                                                          // next-lowest bid is still there
  assert.equal(await err(svc.placeBid(db, ids.h1, id, 10000)), 'blocked_from_job')                          // cannot come back
  assert.equal(await err(svc.makeOffer(db, ids.h1, id, { amount_cents: 90000 })), 'blocked_from_job')
  assert.equal(await err(svc.jobOutcome(db, ids.owner, id, { action: 'no_show' })), 'not_hired')            // cannot report twice
  assert.equal(await err(svc.jobContact(db, ids.owner, id)), 'no_contact_yet')                              // contact closes with the award
  const again = (await pg.query<any>('select id from jj.bids where listing_id=$1', [id])).rows[0].id
  assert.equal(await err(svc.acceptBid(db, ids.owner, id, again)), 'NO_ERROR')                              // hire the runner-up right away
})

test('no-show with any-day pickup needs 48 hours', async () => {
  const id = await hire()
  await pg.query("update jj.awards set at = now() - interval '47 hours' where listing_id=$1", [id])
  assert.equal(await err(svc.jobOutcome(db, ids.owner, id, { action: 'no_show' })), 'too_early')
  await pg.query("update jj.awards set at = now() - interval '49 hours' where listing_id=$1", [id])
  assert.equal(await err(svc.jobOutcome(db, ids.owner, id, { action: 'no_show' })), 'NO_ERROR')
})

test('hauler cancel: free when early, a strike when late, only the hired hauler, job reopens without them', async () => {
  const early = await hire({ pickup_on: day(5), hours: 72 })
  assert.equal(await err(svc.jobOutcome(db, ids.h2, early, { action: 'hauler_cancel' })), 'not_hired')     // someone else's job
  assert.equal(await err(svc.jobOutcome(db, ids.owner, early, { action: 'hauler_cancel' })), 'not_hired')
  const s0 = await strikes('h1')
  await svc.jobOutcome(db, ids.h1, early, { action: 'hauler_cancel' })
  assert.equal(await strikes('h1'), s0)                                                                      // days ahead: no strike
  assert.equal(await status(early), 'open')
  assert.equal(await err(svc.placeBid(db, ids.h1, early, 10000)), 'blocked_from_job')
  // the server judges by Hawaii's calendar (the westernmost zone served), so no hauler is struck for a cancel their own screen calls free
  const hi = async () => (await pg.query<any>("select to_char((now() at time zone 'Pacific/Honolulu')::date, 'YYYY-MM-DD') d")).rows[0].d as string
  const hiDay = async (n: number) => { const d = new Date(`${await hi()}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
  const farther = await hire({ pickup_on: day(5), hours: 24 }, 'h1', 14000)
  await pg.query('update jj.listings set pickup_on = $2 where id = $1', [farther, await hiDay(2)])
  await svc.jobOutcome(db, ids.h1, farther, { action: 'hauler_cancel' })
  assert.equal(await strikes('h1'), s0)                                                                      // two days ahead by the westernmost calendar: free everywhere
  const late = await hire({ pickup_on: day(5), hours: 24 }, 'h1', 14000)
  await pg.query('update jj.listings set pickup_on = $2 where id = $1', [late, await hiDay(1)])
  await svc.jobOutcome(db, ids.h1, late, { action: 'hauler_cancel' })
  assert.equal(await strikes('h1'), s0 + 1)                                                                  // the day before (westernmost calendar): strike
})

test("customer no-show: only the hired hauler can report it, only after the day, and it strikes the customer", async () => {
  await pg.query('update jj.accounts set strikes = 0')                                                       // earlier tests handed out strikes
  const id = await hire({ pickup_on: day(0), hours: 2 })
  assert.equal(await err(svc.jobOutcome(db, ids.h2, id, { action: 'customer_no_show' })), 'not_hired')
  assert.equal(await err(svc.jobOutcome(db, ids.owner, id, { action: 'customer_no_show' })), 'not_hired')
  const s0 = await strikes('owner')
  assert.equal(await err(svc.jobOutcome(db, ids.h1, id, { action: 'customer_no_show' })), 'too_early')       // the pickup day is today: wait until it has passed everywhere
  await pg.query("update jj.listings set pickup_on = current_date - 2 where id = $1", [id])
  await pg.query("update jj.awards set at = now() - interval '3 days' where listing_id = $1", [id])
  await svc.jobOutcome(db, ids.h1, id, { action: 'customer_no_show' })
  assert.equal(await strikes('owner'), s0 + 1)
  assert.equal(await err(svc.jobContact(db, ids.h1, id)), 'no_contact_yet')
  assert.equal(await err(svc.jobOutcome(db, ids.h1, id, { action: 'customer_no_show' })), 'not_hired')
  const anyDay = await hire({}, 'h1', 13000)
  assert.equal(await err(svc.jobOutcome(db, ids.h1, anyDay, { action: 'customer_no_show' })), 'too_early')
})

test('three strikes suspend an account from bidding, offering and posting', async () => {
  await pg.query("update jj.accounts set strikes = 3 where id = $1", [ids.h3])
  await pg.query("update jj.accounts set strikes = 3 where id = $1", [ids.other])
  const id = await mk()
  assert.equal(await err(svc.placeBid(db, ids.h3, id, 15000)), 'suspended')
  assert.equal(await err(svc.buyNow(db, ids.h3, id)), 'suspended')
  assert.equal(await err(svc.makeOffer(db, ids.h3, id, { amount_cents: 30000 })), 'suspended')
  assert.equal(await err(svc.createListing(db, ids.other, base)), 'suspended')
  await pg.query("update jj.accounts set strikes = 2 where id = $1", [ids.h3])
  assert.equal(await err(svc.placeBid(db, ids.h3, id, 15000)), 'NO_ERROR')                                   // two is still fine
})

test('a user cannot clear their own strikes or change their plan through the profile endpoint', async () => {
  const s = await svc.updateMe(db, ids.h3, { strikes: 0, tier: 'crew', phone: '2145550188' } as any) as any
  assert.equal(s.strikes, 2); assert.equal(s.tier, 'hauler')
})

// ---------- reports and takedowns ----------
test('reports: need an account, not your own listing, a real reason; one report per person; 10 a day', async () => {
  const id = await mk()
  await pg.query("update jj.accounts set created_at = now() - interval '3 days'")
  assert.equal(await err(svc.reportListing(db, ids.owner, id, { reason: 'scam' })), 'own_listing')
  for (const bad of ['', 'spam', "scam'; drop table jj.reports;--", 5, null, undefined]) assert.equal(await err(svc.reportListing(db, ids.h1, id, { reason: bad })), 'bad_reason', String(bad))
  assert.equal(await err(svc.reportListing(db, ids.h1, '00000000-0000-0000-0000-000000000000', { reason: 'scam' })), 'listing_not_found')
  await svc.reportListing(db, ids.h1, id, { reason: 'scam', note: 'x'.repeat(2000) })
  await svc.reportListing(db, ids.h1, id, { reason: 'wrong_info' })                                  // the same person again changes their report, it does not count twice
  assert.equal((await pg.query<any>('select count(*)::int n from jj.reports where listing_id=$1', [id])).rows[0].n, 1)
  assert.equal((await pg.query<any>('select length(note) n from jj.reports where listing_id=$1', [id])).rows[0].n, 0)
  const many: string[] = []
  for (let i = 0; i < 11; i++) many.push(await mk())
  let last = ''
  for (const m of many) last = await err(svc.reportListing(db, ids.h2, m, { reason: 'other' }))
  assert.equal(last, 'too_many_reports')
})

test('reports: three different established accounts hide a listing; new accounts and other reasons cannot', async () => {
  await pg.query('delete from jj.reports')                                                           // the daily limit has its own test above
  await pg.query("update jj.accounts set created_at = now() - interval '3 days', email_verified_at = now()")
  const id = await mk({ get_it_now_cents: 30000 })
  await svc.reportListing(db, ids.h1, id, { reason: 'prohibited' })
  await svc.reportListing(db, ids.h2, id, { reason: 'scam' })
  assert.equal(((await pg.query<any>('select hidden from jj.listings where id=$1', [id])).rows[0]).hidden, false)   // two is not enough
  // a brand-new account cannot be the third
  const fresh = (await pg.query<any>("insert into jj.accounts (email,name,role,tier,metro_id,phone) values ('fresh@t.dev','fresh','hauler','pro','dal','2145550100') returning id")).rows[0].id
  await svc.reportListing(db, fresh, id, { reason: 'scam' })
  assert.equal(((await pg.query<any>('select hidden from jj.listings where id=$1', [id])).rows[0]).hidden, false)
  // reports that are only "wrong info" do not count toward a takedown
  await svc.reportListing(db, ids.other, id, { reason: 'wrong_info' })
  assert.equal(((await pg.query<any>('select hidden from jj.listings where id=$1', [id])).rows[0]).hidden, false)
  await svc.reportListing(db, ids.other, id, { reason: 'prohibited' })                                // the third established reporter
  assert.equal(((await pg.query<any>('select hidden from jj.listings where id=$1', [id])).rows[0]).hidden, true)
  // hidden means gone for everyone: not listed, not viewable, no bids, no offers, no Get It Now
  assert.ok(!((await svc.listListings(db, {})) as any).listings.some((l: any) => l.id === id))
  assert.equal(await err(svc.getListing(db, id)), 'Listing not found.')
  assert.equal(await err(svc.placeBid(db, ids.h3, id, 20000)), 'listing_hidden')
  assert.equal(await err(svc.buyNow(db, ids.h3, id)), 'listing_hidden')
  assert.equal(await err(svc.makeOffer(db, ids.h3, id, { amount_cents: 40000 })), 'listing_hidden')
})

// ---------- the customer chooses after the auction; price changes after hiring ----------
const endAuction = async (id: string) => { await pg.query("update jj.listings set ends_at = now() - interval '1 second' where id=$1", [id]); await db.query('select jj.close_expired()') }
const listingRow = async (id: string) => (await pg.query<any>('select status, pick_until, ends_at, created_at from jj.listings where id=$1', [id])).rows[0]

test('after the auction the customer chooses; nobody can bid; if they do not choose the lowest bid wins', async () => {
  await pg.query('update jj.accounts set strikes = 0')
  const id = await mk({ get_it_now_cents: 40000 })
  await svc.placeBid(db, ids.h2, id, 30000)
  const high = (await svc.placeBid(db, ids.h1, id, 20000)) as any   // the lowest
  await svc.placeBid(db, ids.h3, id, 15000)
  const bids = (await pg.query<any>('select id, hauler_id, amount_cents from jj.bids where listing_id=$1 order by amount_cents', [id])).rows
  await endAuction(id)
  const r = await listingRow(id)
  assert.equal(r.status, 'choosing')
  const window = (new Date(r.pick_until).getTime() - new Date(r.ends_at).getTime()) / 3600000
  assert.ok(window >= 0.5 && window <= 24, `window ${window}h`)                                      // 48h auction: a quarter is 12h
  assert.ok((await queue('choose')).some((q) => q.account_id === ids.owner && q.payload.listing_id === id))
  assert.equal(await err(svc.placeBid(db, ids.h2, id, 10000)), 'auction_closed')                       // bidding is over
  assert.equal(await err(svc.buyNow(db, ids.h2, id)), 'auction_closed')
  assert.equal(await err(svc.makeOffer(db, ids.h2, id, { amount_cents: 90000 })), 'auction_closed')
  assert.equal(await err(svc.cancelListing(db, ids.owner, id)), 'auction_closed')
  assert.equal(await err(svc.raisePrice(db, ids.owner, id, 50000)), 'auction_closed')
  assert.equal(await err(svc.acceptBid(db, ids.other, id, high.id)), 'not_owner')                      // only the owner chooses
  assert.ok(!((await svc.listListings(db, {})) as any).listings.some((l: any) => l.id === id))        // not shown as an open job
  // the customer picks the middle bid, not the lowest
  const pick = bids[1]
  await svc.acceptBid(db, ids.owner, id, pick.id)
  const aw = (await pg.query<any>('select hauler_id, amount_cents, via from jj.awards where listing_id=$1', [id])).rows[0]
  assert.equal(aw.hauler_id, pick.hauler_id); assert.equal(aw.amount_cents, 20000); assert.equal(aw.via, 'accepted')
  assert.equal(await err(svc.acceptBid(db, ids.owner, id, bids[0].id)), 'auction_closed')              // cannot choose twice
  await pg.query("update jj.listings set pick_until = now() - interval '1 second' where id=$1", [id])
  await db.query('select jj.close_expired()')
  assert.equal((await pg.query<any>('select count(*)::int n from jj.awards where listing_id=$1', [id])).rows[0].n, 1)   // the timer does not award a second time
})

test('a customer who never chooses gets the lowest bid, earliest first on a tie; short auctions get short windows', async () => {
  const id = await mk({ get_it_now_cents: 40000, hours: 2 })
  await svc.placeBid(db, ids.h1, id, 30000)
  await svc.placeBid(db, ids.h2, id, 25000)
  await endAuction(id)
  const r = await listingRow(id)
  assert.equal(Math.round((new Date(r.pick_until).getTime() - new Date(r.ends_at).getTime()) / 60000), 30)   // 2 hours / 4 = 30 minutes
  await pg.query("update jj.listings set pick_until = now() - interval '1 second' where id=$1", [id])
  await db.query('select jj.close_expired()')
  const aw = (await pg.query<any>('select hauler_id, via from jj.awards where listing_id=$1', [id])).rows[0]
  assert.equal(aw.hauler_id, ids.h2); assert.equal(aw.via, 'bid')
  assert.equal(await status(id), 'closed')
  const long = await mk({ get_it_now_cents: 40000, hours: 72 })
  await svc.placeBid(db, ids.h1, long, 30000)
  await pg.query("update jj.listings set created_at = now() - interval '72 hours' where id=$1", [long])   // as if it really ran for 72 hours
  await endAuction(long)
  const lr = await listingRow(long)
  assert.equal(Math.round((new Date(lr.pick_until).getTime() - new Date(lr.ends_at).getTime()) / 3600000), 18)   // 72 / 4
})

test('price lock: a price change needs a reason, a sensible amount, the hired hauler, one request, and the customer to say yes', async () => {
  await pg.query('update jj.accounts set strikes = 0')
  const id = await hire({ get_it_now_cents: 30000, pickup_on: day(0), hours: 2 }, 'h1', 20000)
  assert.equal(await err(svc.jobOutcome(db, ids.h2, id, { action: 'adjust_request', amount_cents: 25000, note: 'The pile is twice the size' })), 'not_hired')   // not the hired hauler
  assert.equal(await err(svc.jobOutcome(db, ids.owner, id, { action: 'adjust_request', amount_cents: 25000, note: 'The pile is twice the size' })), 'not_hired')
  assert.equal(await err(svc.jobOutcome(db, ids.h1, id, { action: 'adjust_request', amount_cents: 25000, note: 'big' })), 'note_required')
  for (const bad of [20000, 20400, 100, 40001, -5, 0, 'lots', null, 25000.5]) assert.notEqual(await err(svc.jobOutcome(db, ids.h1, id, { action: 'adjust_request', amount_cents: bad, note: 'The pile is twice the size' })), 'NO_ERROR', String(bad))
  await svc.jobOutcome(db, ids.h1, id, { action: 'adjust_request', amount_cents: 28000, note: 'The pile is twice the size of the photos' })
  assert.ok((await queue('adjustment_request')).some((q) => q.account_id === ids.owner))
  assert.equal(await err(svc.jobOutcome(db, ids.h1, id, { action: 'adjust_request', amount_cents: 29000, note: 'Trying a second time here' })), 'adjustment_used')
  // nothing changes until the customer agrees, and only they can answer
  assert.equal((await pg.query<any>('select amount_cents from jj.awards where listing_id=$1', [id])).rows[0].amount_cents, 20000)
  assert.equal(await err(svc.jobOutcome(db, ids.h1, id, { action: 'adjust_answer', accept: true })), 'not_owner')   // the hauler cannot approve their own request
  assert.equal(await err(svc.jobOutcome(db, ids.other, id, { action: 'adjust_answer', accept: true })), 'not_owner')
  assert.notEqual(await err(svc.jobOutcome(db, ids.owner, id, { action: 'adjust_answer', accept: 'yes' })), 'NO_ERROR')
  // seen only by the two sides
  assert.equal(((await svc.getAdjustment(db, ids.owner, id)) as any).amount_cents, 28000)
  assert.equal(((await svc.getAdjustment(db, ids.h1, id)) as any).status, 'pending')
  assert.equal(await svc.getAdjustment(db, ids.h2, id), null)
  await svc.jobOutcome(db, ids.owner, id, { action: 'adjust_answer', accept: true })
  const aw = (await pg.query<any>('select amount_cents, original_cents from jj.awards where listing_id=$1', [id])).rows[0]
  assert.equal(aw.amount_cents, 28000); assert.equal(aw.original_cents, 20000)
  assert.ok((await queue('adjustment_answer')).some((q) => q.account_id === ids.h1 && q.payload.accepted === true))
  assert.equal(await err(svc.jobOutcome(db, ids.owner, id, { action: 'adjust_answer', accept: false })), 'adjustment_not_found')   // already answered
})

test('if the customer declines a price change the hauler may still do the job, or leave without a strike', async () => {
  await pg.query('update jj.accounts set strikes = 0')
  const id = await hire({ get_it_now_cents: 30000, pickup_on: day(0), hours: 2 }, 'h1', 20000)
  await svc.jobOutcome(db, ids.h1, id, { action: 'adjust_request', amount_cents: 26000, note: 'There are two extra mattresses in the garage' })
  await svc.jobOutcome(db, ids.owner, id, { action: 'adjust_answer', accept: false })
  assert.equal((await pg.query<any>('select amount_cents from jj.awards where listing_id=$1', [id])).rows[0].amount_cents, 20000)   // the price held
  assert.equal(((await pg.query<any>('select strikes from jj.accounts where id=$1', [ids.h1])).rows[0]).strikes, 0)
  await svc.jobOutcome(db, ids.h1, id, { action: 'hauler_cancel' })                                    // pickup is today, which is normally a strike
  assert.equal(((await pg.query<any>('select strikes from jj.accounts where id=$1', [ids.h1])).rows[0]).strikes, 0)
  assert.equal(await status(id), 'open')
  // without a declined request, the same late cancel still costs a strike
  const id2 = await hire({ get_it_now_cents: 30000, pickup_on: day(0), hours: 2 }, 'h1', 19000)
  await svc.jobOutcome(db, ids.h1, id2, { action: 'hauler_cancel' })
  assert.equal(((await pg.query<any>('select strikes from jj.accounts where id=$1', [ids.h1])).rows[0]).strikes, 1)
})

test('Verified badge: off by default, a hauler cannot give it to themselves, only the owner can set it, and re-applying the schema keeps it', async () => {
  const dir = async () => (await svc.listHaulers(db, {})) as any[]
  await pg.query('insert into jj.hauler_profiles (account_id) values ($1) on conflict do nothing', [ids.h1])
  assert.equal((await dir()).find((h) => h.id === ids.h1).verified, false)
  // every way a signed-in hauler can write to their own account ignores or rejects a verified field
  for (const attack of [{ verified: true }, { verified_at: new Date().toISOString() }, { name: 'x', verified: true }, { bio: "x'; update jj.hauler_profiles set verified_at = now(); --" }]) {
    await err(svc.updateMe(db, ids.h1, attack as any))
  }
  assert.equal((await dir()).find((h) => h.id === ids.h1).verified, false)
  assert.equal(((await svc.getMe(db, ids.h1)) as any).hauler_profile.verified, false)
  // the owner sets it by hand (this is what scripts/verify-hauler.mjs does)
  await pg.query('update jj.hauler_profiles set verified_at = now() where account_id = $1', [ids.h1])
  assert.equal((await dir()).find((h) => h.id === ids.h1).verified, true)
  assert.equal((await dir()).find((h) => h.id === ids.h2)?.verified ?? false, false)
  // running the schema again on a live database does not lose it
  const { readFileSync } = await import('node:fs')
  await pg.exec(readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf8'))
  assert.equal((await dir()).find((h) => h.id === ids.h1).verified, true)
  // taking it away works
  await pg.query('update jj.hauler_profiles set verified_at = null where account_id = $1', [ids.h1])
  assert.equal((await dir()).find((h) => h.id === ids.h1).verified, false)
})

test('free launch: new jobs have no early-access wait for plain haulers; paid mode keeps it', async () => {
  await pg.query("update jj.settings set value = '1' where key = 'launch_free'")
  const free = (await post({ title: 'Free launch couch' })) as any
  assert.equal(await err(svc.placeBid(db, ids.h3, free.id, 17000)), 'NO_ERROR', 'a plain hauler can bid at once while launch is free')
  await pg.query("update jj.settings set value = '0' where key = 'launch_free'")
  const paid = (await post({ title: 'Paid mode couch' })) as any
  assert.notEqual(await err(svc.placeBid(db, ids.h3, paid.id, 17000)), 'NO_ERROR', 'in paid mode the first 15 minutes stay Pro and Crew only')
})

test('hauler profile edits: only haulers, text is trimmed and capped, and rating, jobs and the Verified badge cannot be set', async () => {
  assert.notEqual(await err(svc.updateHaulerProfile(db, ids.owner, { bio: 'hi' })), 'NO_ERROR', 'customers have no hauler profile')
  const out = (await svc.updateHaulerProfile(db, ids.h3, { bio: '  Fast and fair  '.padEnd(5000, 'x'), services: ['Debris removal', 'Debris removal', 7, '', 'y'.repeat(500)], states: ['tx', 'ga'], insured: 'yes', licensed: true, fleet: 'f'.repeat(900), rating: 5, review_count: 999, jobs_completed: 999, verified: true, verified_at: '2020-01-01' } as any)) as any
  assert.equal(out.bio.length, 600); assert.equal(out.services.length, 2); assert.deepEqual(out.states, ['TX', 'GA'])
  assert.equal(out.insured, false, 'only a real true counts'); assert.equal(out.licensed, true); assert.equal(out.fleet.length, 200); assert.equal(out.verified, false)
  const row = (await pg.query<any>('select rating, review_count, jobs_completed, verified_at from jj.hauler_profiles where account_id = $1', [ids.h3])).rows[0]
  assert.equal(Number(row.rating), 0); assert.equal(row.review_count, 0); assert.equal(row.jobs_completed, 0); assert.equal(row.verified_at, null)
  await pg.query('update jj.hauler_profiles set verified_at = now() where account_id = $1', [ids.h3])
  assert.equal(((await svc.updateHaulerProfile(db, ids.h3, { bio: 'again' })) as any).verified, true, 'editing the profile keeps an earned badge')
})

test('alert email: only the account address, no lists or headers; and the home city cannot be hopped to chase jobs', async () => {
  await pg.query("update jj.settings set value = '1' where key = 'launch_free'")
  const ch = (address: string) => svc.setChannel(db, ids.h3, { channel: 'email', enabled: true, address, consent_text: 'I agree' })
  for (const bad of ['victim@x.com', 'h3@t.dev,victim@x.com', 'h3@t.dev;victim@x.com', 'a <h3@t.dev>', 'h3@t.dev\nBcc: v@x.com']) assert.notEqual(await err(ch(bad)), 'NO_ERROR', `address ${JSON.stringify(bad)} must be refused`)
  assert.equal(await err(ch('H3@T.dev')), 'NO_ERROR', 'own address works whatever the case')
  // home city: the first change is free, then one change per 30 days, so nobody can hop to chase jobs
  const id = await mk({ title: 'City hop' })
  assert.equal(await err(svc.updateMe(db, ids.h3, { metro_id: 'hou' })), 'NO_ERROR')
  assert.equal(await err(svc.updateMe(db, ids.h3, { metro_id: 'tor' })), 'city_change_cooldown')
  assert.equal(await err(svc.updateMe(db, ids.h3, { metro_id: 'hou' })), 'NO_ERROR', 'saving the same city is fine')
  assert.equal(await err(svc.placeBid(db, ids.h3, id, 17000)), 'outside_radius', 'Houston is not within reach of a Dallas job')
  await pg.query("update jj.accounts set metro_changed_at = now() - interval '31 days' where id = $1", [ids.h3])
  assert.equal(await err(svc.updateMe(db, ids.h3, { metro_id: 'dal' })), 'NO_ERROR', 'allowed again after 30 days')
  await pg.query("update jj.settings set value = '0' where key = 'launch_free'")
})

test('emails show cents instead of rounding a $150.50 bid to $151', async () => {
  const { render } = await import('../api/_lib/mail.js')
  const m = render('outbid', { listing_id: 'x', title: 't', new_low_cents: 15050 }, { site: 'https://s.test', name: 'JJ' })!
  assert.match(m.text, /\$150\.50/)
  assert.match(render('outbid', { listing_id: 'x', title: 't', new_low_cents: 15000 }, { site: 'https://s.test', name: 'JJ' })!.text, /\$150(?!\.)/)
})

test('every error code the database raises for the new rules has a plain message, not a generic 500', async () => {
  const src = (await import('node:fs')).readFileSync(new URL('../api/_lib/errors.ts', import.meta.url), 'utf8')
  for (const code of ['email_must_match_account', 'city_change_cooldown']) assert.match(src, new RegExp(`${code}: \\[`), code)
})

test('a new hauler starts with the 25 mile radius, so a job 20 miles away is reachable', async () => {
  const a = (await pg.query<any>("insert into jj.accounts (email,name,role,tier,metro_id) values ('defrad@t.dev','dr','hauler','free','dal') returning radius_mi")).rows[0]
  assert.equal(a.radius_mi, 25)
})

test('extra service cities: bid and get alerts there, same state only, 4 at most, one change per 30 days, bad input refused', async () => {
  const mkh = async (k: string, tier = 'hauler') => (await pg.query<{ id: string }>("insert into jj.accounts (email,name,role,tier,metro_id,radius_mi) values ($1,$2,'hauler',$3,'dal',25) returning id", [`${k}@t.dev`, k, tier])).rows[0].id
  await pg.query("update jj.settings set value = '1' where key = 'launch_free'")   // email alerts are free during the launch
  const h = await mkh('areas1'); const cust = ids.owner
  await pg.query("insert into jj.channels (account_id, channel, address, enabled) values ($1,'email','areas1@t.dev',true)", [h])
  const houJob = await mk({ metro_id: 'hou', title: 'Houston couch' })
  assert.equal(await err(svc.placeBid(db, h, houJob, 17000)), 'outside_radius', 'Houston is 225 miles from a Dallas home')
  assert.equal((await queue('new_job')).some((r) => r.account_id === h && r.payload.listing_id === houJob), false)
  // bad input
  for (const bad of ['x', {}, [{ metro_id: 'dal', radius_mi: 25 }], [{ metro_id: 'hou', radius_mi: 2 }], [{ metro_id: 'hou', radius_mi: 'a' }], [{ metro_id: 'nope', radius_mi: 25 }], [{ metro_id: 'hou', radius_mi: 25 }, { metro_id: 'hou', radius_mi: 30 }], [{ metro_id: 'chi', radius_mi: 25 }], ['hou'], [{ metro_id: 'hou' }]] as unknown[]) {
    assert.notEqual(await err(svc.setAreas(db, h, { areas: bad })), 'NO_ERROR', `areas ${JSON.stringify(bad)} must be refused`)
  }
  assert.equal(await err(svc.setAreas(db, h, { areas: ['hou', 'aus', 'ind', 'atl', 'chi'].map((m) => ({ metro_id: m, radius_mi: 25 })) })), 'too_many_areas')
  assert.equal(await err(svc.setAreas(db, cust, { areas: [{ metro_id: 'hou', radius_mi: 25 }] })), 'not_hauler', 'customers have no service area')
  // a good set; the radius is capped by the plan (Hauler = 25)
  const set = (await svc.setAreas(db, h, { areas: [{ metro_id: 'hou', radius_mi: 500 }, { metro_id: 'aus', radius_mi: 25 }] })) as any[]
  assert.deepEqual(set.map((r) => [r.metro_id, r.radius_mi]), [['aus', 25], ['hou', 25]])
  const houJob2 = await mk({ metro_id: 'hou', title: 'Houston couch 2' })
  assert.equal((await queue('new_job')).some((r) => r.account_id === h && r.payload.listing_id === houJob2), true, 'alert for the Houston job')
  assert.equal(await err(svc.placeBid(db, h, houJob2, 17000)), 'NO_ERROR', 'and may bid there')
  assert.equal(await err(svc.placeBid(db, h, await mk({ metro_id: 'tor', title: 'Toronto couch' }), 17000)), 'outside_state')
  // 30 day cooldown, but saving the same list is fine
  assert.equal(await err(svc.setAreas(db, h, { areas: [{ metro_id: 'hou', radius_mi: 25 }, { metro_id: 'aus', radius_mi: 25 }] })), 'NO_ERROR')
  assert.equal(await err(svc.setAreas(db, h, { areas: [{ metro_id: 'hou', radius_mi: 25 }] })), 'areas_change_cooldown')
  assert.equal(((await svc.getMe(db, h)) as any).areas.length, 2)
  // moving home to another state drops the cities that are no longer in it
  await pg.query("update jj.accounts set metro_changed_at = null where id=$1", [h])
  await svc.updateMe(db, h, { metro_id: 'ind' })
  assert.equal(((await svc.getMe(db, h)) as any).areas.length, 0)
  await pg.query("update jj.settings set value = '0' where key = 'launch_free'")
})

test('cities by plan after the free launch: Hauler 3, Pro 10, Crew 25, free 1; a downgrade keeps the list but blocks new changes beyond the plan', async () => {
  const mkh = async (k: string, tier: string) => (await pg.query<{ id: string }>("insert into jj.accounts (email,name,role,tier,metro_id,radius_mi) values ($1,$2,'hauler',$3,'dal',25) returning id", [`${k}@t.dev`, k, tier])).rows[0].id
  await pg.query("update jj.settings set value = '0' where key = 'launch_free'")
  const lim = async (id: string) => ((await svc.getMe(db, id)) as any).area_limit
  const hh = await mkh('lim_h', 'hauler'), pp = await mkh('lim_p', 'pro'), cc = await mkh('lim_c', 'crew'), ff = await mkh('lim_f', 'free')
  assert.deepEqual([await lim(ff), await lim(hh), await lim(pp), await lim(cc)], [1, 3, 10, 25])
  const cities = ['hou', 'aus']
  assert.equal(await err(svc.setAreas(db, hh, { areas: cities.map((m) => ({ metro_id: m, radius_mi: 25 })) })), 'NO_ERROR', 'home plus two = 3')
  await pg.query('update jj.accounts set areas_changed_at = null where id=$1', [hh])
  assert.equal(await err(svc.setAreas(db, hh, { areas: ['hou', 'aus', 'sat'].map((m) => ({ metro_id: m, radius_mi: 25 })) })), 'too_many_areas')
  assert.equal(await err(svc.setAreas(db, ff, { areas: [{ metro_id: 'hou', radius_mi: 25 }] })), 'too_many_areas', 'the free plan has only the home city')
  await pg.query("update jj.settings set value = '1' where key = 'launch_free'")
  assert.equal(await lim(ff), 5, 'during the free launch everyone gets 5')
})

test('saved-search alerts: matching jobs only, one email per job, owner never alerted, limits, plan rule after the launch', async () => {
  await pg.query("update jj.settings set value = '1' where key = 'launch_free'")
  const mkh = async (k: string, tier = 'hauler') => (await pg.query<{ id: string }>("insert into jj.accounts (email,name,role,tier,metro_id,radius_mi) values ($1,$2,'hauler',$3,'dal',25) returning id", [`${k}@t.dev`, k, tier])).rows[0].id
  const h = await mkh('ss1'), h2 = await mkh('ss2', 'free')
  for (const x of [h, h2]) await pg.query("insert into jj.channels (account_id, channel, address, enabled) values ($1,'email',$2,true)", [x, `${x}@t.dev`])
  const add = async (acct: string, q: string, category: string, radius = 25) => ((await svc.addSearch(db, acct, { label: `s-${q}-${category}`, q, category, metro_id: 'dal', radius_mi: radius })) as any).id as string
  const s1 = await add(h, 'couch', 'Furniture'), s2 = await add(h, '', 'All'), s3 = await add(h, 'piano', 'Other'), sFar = await add(h2, 'couch', 'All', 5)
  for (const s of [s1, s2, s3]) await svc.setSearchAlerts(db, h, s, { alerts: true })
  await svc.setSearchAlerts(db, h2, sFar, { alerts: true })
  await pg.query('delete from jj.notification_queue')
  const id = await mk({ title: 'Old couch alert test', category: 'Furniture' })
  const rows = (await pg.query<any>("select account_id, kind from jj.notification_queue where payload->>'listing_id' = $1", [id])).rows
  const forH = rows.filter((r: any) => r.account_id === h)
  assert.equal(forH.filter((r: any) => r.kind === 'saved_search').length + forH.filter((r: any) => r.kind === 'new_job').length >= 1, true)
  assert.equal(forH.length, 1, 'two matching searches (and the area alert) still make one email for the job')
  const none = await mk({ title: 'Washer for the alert test', category: 'Appliances' })
  assert.equal((await pg.query<any>("select count(*)::int n from jj.notification_queue where kind='saved_search' and payload->>'listing_id'=$1 and payload->>'label'='s-couch-Furniture'", [none])).rows[0].n, 0, 'category and words must match')
  // alerts on a search that is not mine, by a customer, over the limit, after the launch on a free plan
  assert.notEqual(await err(svc.setSearchAlerts(db, h2, s1, { alerts: true })), 'NO_ERROR')
  assert.notEqual(await err(svc.setSearchAlerts(db, ids.owner, s1, { alerts: true })), 'NO_ERROR')
  for (let i = 0; i < 2; i++) await svc.setSearchAlerts(db, h, await add(h, `w${i}`, 'All'), { alerts: true })
  assert.equal(await err(svc.setSearchAlerts(db, h, await add(h, 'w9', 'All'), { alerts: true })), 'too_many_search_alerts')
  await pg.query("update jj.settings set value = '0' where key = 'launch_free'")
  assert.equal(await err(svc.setSearchAlerts(db, h2, await add(h2, 'x', 'All'), { alerts: true })), 'channel_not_in_plan', 'a Pro feature after the launch')
  await pg.query("update jj.settings set value = '1' where key = 'launch_free'")
})

test('job export: my own jobs only, formulas cannot run in a spreadsheet, commas and quotes stay inside their cell', async () => {
  const { jobsCsv, csvCell } = await import('../api/_lib/service.js')
  assert.equal(csvCell('=HYPERLINK("http://evil","x")'), '"\'=HYPERLINK(""http://evil"",""x"")"')
  for (const bad of ['=1+1', '+1', '-1', '@SUM(A1)', '\tx']) assert.ok(csvCell(bad).startsWith("'"), bad)
  assert.equal(csvCell('a,b'), '"a,b"'); assert.equal(csvCell('say "hi"'), '"say ""hi"""'); assert.equal(csvCell(null), '')
  const id = await mk({ title: '=cmd|calc, "bad" title' })
  const mine = await jobsCsv(db, ids.owner)
  assert.match(mine, /^Role,Date,Job,/); assert.ok(mine.includes("\"'=cmd|calc, \"\"bad\"\" title\""), 'the title is neutralized and quoted')
  assert.ok(!(await jobsCsv(db, ids.other)).includes('cmd|calc'), "someone else's export never shows my job")
  void id
})
