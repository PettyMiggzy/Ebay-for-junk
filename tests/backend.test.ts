import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { setDb, type Db } from '../api/_lib/db.js'
import * as svc from '../api/_lib/service.js'
import * as listingsRoute from '../api/listings/index.js'
import * as bidsRoute from '../api/listings/[id]/bids.js'
import * as cronRoute from '../api/cron/close.js'

process.env.JJ_TEST = '1'
let pg: PGlite
let db: Db
const ids: Record<string, string> = {}

const sqlRows = async (t: string, p: unknown[] = []) => (await pg.query(t, p)).rows as any[]
const err = async (p: Promise<unknown>) => {
  try {
    await p
  } catch (e) {
    return (e as Error).message
  }
  return 'NO_ERROR'
}
const acct = async (key: string, tier: string, metro: string, role = 'hauler', radius = 25) => {
  const r = await sqlRows('insert into jj.accounts (email,name,role,tier,metro_id,radius_mi) values ($1,$2,$3,$4,$5,$6) returning id', [`${key}@t.dev`, key, role, tier, metro, radius])
  ids[key] = r[0].id
}
const newListing = async (price = 20000, hours = 48) => {
  const l = await svc.createListing(db, ids.owner, { title: 'Old couch at curb', description: 'Three seat couch, no stairs.', category: 'Furniture', size: 'A few items', access: 'Curbside', metro_id: 'dal', get_it_now_cents: price, hours, photos: ['https://example.com/a.jpg'] })
  return l.id as string
}
const openEarly = (id: string) => pg.query("update jj.listings set early_until = now() - interval '1 minute' where id = $1", [id])

before(async () => {
  pg = new PGlite()
  await pg.exec(readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf8'))
  db = { query: async (t, p) => (await pg.query(t, p as unknown[])).rows as any[] }
  setDb(db)
  await acct('owner', 'free', 'dal', 'customer', 10)
  await acct('free', 'free', 'dal')
  await acct('hauler', 'hauler', 'dal')
  await acct('hauler2', 'hauler', 'dal')
  await acct('pro', 'pro', 'dal', 'hauler', 100)
  await acct('crew', 'crew', 'dal', 'hauler', 150)
  await acct('far', 'pro', 'nyc', 'hauler', 100)
  await acct('fleet', 'crew', 'nyc', 'hauler', 3000)
  await pg.query("update jj.accounts set phone = '2145550100'")
})

test('schema loads and creates listings with a 15 minute early window and a price floor', async () => {
  const id = await newListing(20000)
  const [l] = await sqlRows('select * from jj.listing_summary where id=$1', [id])
  assert.equal(l.early_access, true)
  assert.equal(l.floor_cents, 7000) // 35% of $200
  assert.equal(l.bid_count, 0)
  assert.match(await err(svc.createListing(db, ids.owner, { title: 'x', description: 'valid description here', category: 'Furniture', size: 'A few items', access: 'Curbside', metro_id: 'dal', get_it_now_cents: 5000, hours: 48, photos: ['https://e.com/a.jpg'] })), /Title/)
  assert.equal(await err(svc.createListing(db, ids.owner, { title: 'Valid title', description: 'valid description here', category: 'Furniture', size: 'A few items', access: 'Curbside', metro_id: 'dal', get_it_now_cents: 5000, hours: 1, photos: ['https://e.com/a.jpg'] })), 'Auction length must be a whole number between 2 and 72.')
  assert.equal(await err(svc.createListing(db, ids.owner, { title: 'Valid title', description: 'valid description here', category: 'Furniture', size: 'A few items', access: 'Curbside', metro_id: 'dal', get_it_now_cents: 5000, hours: 48, photos: ['http://insecure.com/a.jpg'] })), 'photo_required')
})

test('special items are kept only when they are on the allowed list', async () => {
  const l = await svc.createListing(db, ids.owner, { title: 'Old fridge and tires', description: 'Fridge and four tires in the driveway.', category: 'Appliances', size: 'A few items', access: 'Curbside', metro_id: 'dal', get_it_now_cents: 8000, hours: 48, photos: ['https://e.com/a.jpg'], special: ['freon', 'tires', 'freon', 'bogus', 7] })
  assert.deepEqual([...l.special].sort(), ['freon', 'tires'])
  assert.deepEqual((await svc.createListing(db, ids.owner, { title: 'Plain couch', description: 'Just a couch at the curb.', category: 'Furniture', size: 'A few items', access: 'Curbside', metro_id: 'dal', get_it_now_cents: 8000, hours: 48, photos: ['https://e.com/a.jpg'] })).special, [])
})

test('bid gates: plan, early access, radius, own listing', async () => {
  const id = await newListing()
  assert.equal(await err(svc.placeBid(db, ids.free, id, 15000)), 'subscription_required')
  assert.equal(await err(svc.placeBid(db, ids.hauler, id, 15000)), 'early_access')
  assert.equal(await err(svc.placeBid(db, ids.owner, id, 15000)), 'own_listing') // owner check comes first
  assert.equal(await err(svc.placeBid(db, ids.far, id, 15000)), 'outside_state') // another state: Crew only
  assert.equal(await err(svc.placeBid(db, ids.pro, id, 15000)), 'NO_ERROR') // Pro bids during early access
  await openEarly(id)
  assert.equal(await err(svc.placeBid(db, ids.hauler, id, 14000)), 'NO_ERROR') // plain Hauler once public
  await pg.query("update jj.accounts set tier='pro' where id=$1", [ids.owner])
  assert.equal(await err(svc.placeBid(db, ids.owner, id, 13000)), 'own_listing')
  await pg.query("update jj.accounts set tier='free' where id=$1", [ids.owner])
})

test('bid rules: must beat the low bid, respect the floor', async () => {
  const id = await newListing(20000)
  await openEarly(id)
  assert.equal(await err(svc.placeBid(db, ids.hauler, id, 20000)), 'bid_not_lower')
  assert.equal(await err(svc.placeBid(db, ids.hauler, id, 6000)), 'below_floor')
  assert.equal(await err(svc.placeBid(db, ids.hauler, id, 12000)), 'NO_ERROR')
  assert.equal(await err(svc.placeBid(db, ids.hauler2, id, 12000)), 'bid_not_lower') // equal is not lower
  assert.equal(await err(svc.placeBid(db, ids.hauler2, id, 11500)), 'NO_ERROR')
  assert.match(await err(svc.placeBid(db, ids.hauler, id, 11.5 as unknown as number)), /whole number/)
})

test('bid step: must beat the low by 2% (min $5); Crew can work any state', async () => {
  const id = await newListing(20000)
  await openEarly(id)
  assert.equal(await err(svc.placeBid(db, ids.hauler, id, 19900)), 'bid_too_close') // $1 under the ceiling is not enough
  assert.equal(await err(svc.placeBid(db, ids.hauler, id, 19500)), 'NO_ERROR')      // $5 step on $200 (2% = $4)
  assert.equal(await err(svc.placeBid(db, ids.hauler2, id, 19400)), 'bid_too_close')
  assert.equal(await err(svc.placeBid(db, ids.hauler2, id, 18000)), 'NO_ERROR')     // $360 step wins over $5? 2% of $195 = $3.90 -> $5 min
  assert.equal(await err(svc.placeBid(db, ids.fleet, id, 17000)), 'NO_ERROR')       // New York crew bids on a Dallas job
  assert.equal(await err(svc.placeBid(db, ids.far, id, 16000)), 'outside_state')
  assert.equal(await err(svc.placeBid(db, ids.hauler, id, 6000)), 'below_floor')
  const floor = await newListing(5000); await openEarly(floor)                      // floor is $25: the last bid may land exactly on it
  assert.equal(await err(svc.placeBid(db, ids.hauler, floor, 2500)), 'NO_ERROR')
})

test('Get It Now: instant award only before the first bid', async () => {
  const a = await newListing(15000); await openEarly(a)
  const award = await svc.buyNow(db, ids.hauler, a)
  assert.equal(award.amount_cents, 15000); assert.equal(award.via, 'buy')
  assert.equal((await sqlRows('select status from jj.listings where id=$1', [a]))[0].status, 'awarded')
  assert.equal(await err(svc.placeBid(db, ids.hauler2, a, 9000)), 'auction_closed')
  const b = await newListing(15000); await openEarly(b)
  await svc.placeBid(db, ids.hauler, b, 12000)
  assert.equal(await err(svc.buyNow(db, ids.hauler2, b)), 'buy_now_unavailable')
})

test('customer can accept any bid; only the owner can', async () => {
  const id = await newListing(); await openEarly(id)
  const b1 = await svc.placeBid(db, ids.hauler, id, 14000)
  await svc.placeBid(db, ids.hauler2, id, 13000)
  assert.equal(await err(svc.acceptBid(db, ids.hauler, id, b1.id)), 'not_owner')
  const award = await svc.acceptBid(db, ids.owner, id, b1.id)
  assert.equal(award.amount_cents, 14000); assert.equal(award.via, 'accepted')
  assert.equal(await err(svc.placeBid(db, ids.pro, id, 9000)), 'auction_closed')
})

test('closing: lowest bid wins, ties go to the earliest, no bids expires', async () => {
  const win = await newListing(20000); await openEarly(win)
  await svc.placeBid(db, ids.hauler, win, 15000)
  await svc.placeBid(db, ids.hauler2, win, 12000)
  const idle = await newListing(20000)
  await pg.query("update jj.listings set ends_at = now() - interval '1 second' where id = any($1::uuid[])", [[win, idle]])
  assert.ok((await svc.closeExpired(db)) >= 2)
  // with bids, the auction does not award at once: the customer gets a window to choose
  assert.equal((await sqlRows('select status from jj.listings where id=$1', [win]))[0].status, 'choosing')
  assert.equal((await sqlRows('select count(*)::int n from jj.awards where listing_id=$1', [win]))[0].n, 0)
  await pg.query("update jj.listings set pick_until = now() - interval '1 second' where id = $1", [win])
  assert.ok((await svc.closeExpired(db)) >= 1)
  const aw = (await sqlRows('select * from jj.awards where listing_id=$1', [win]))[0]
  assert.equal(aw.hauler_id, ids.hauler2); assert.equal(aw.amount_cents, 12000); assert.equal(aw.via, 'bid')
  assert.equal((await sqlRows('select status from jj.listings where id=$1', [idle]))[0].status, 'expired')
  assert.equal(await svc.closeExpired(db), 0) // idempotent
  const detail: any = await svc.getListing(db, win)
  assert.equal(detail.status, 'closed'); assert.equal(detail.bids.length, 2)
})

test('alert channels follow the plan and every consent is recorded', async () => {
  const sms = 'I agree to receive recurring automated text messages from Junk Junkies.'
  assert.equal(await err(svc.setChannel(db, ids.hauler, { channel: 'email', enabled: true, address: 'h@t.dev', consent_text: 'ok' })), 'channel_not_in_plan')
  assert.equal(await err(svc.setChannel(db, ids.pro, { channel: 'sms', enabled: true, address: '2145550123', consent_text: sms })), 'channel_not_in_plan')
  assert.equal(await err(svc.setChannel(db, ids.pro, { channel: 'email', enabled: true, address: 'not-an-email', consent_text: 'ok' })), 'bad_email')
  assert.equal(await err(svc.setChannel(db, ids.crew, { channel: 'sms', enabled: true, address: '5551234', consent_text: sms })), 'bad_phone')
  assert.equal(await err(svc.setChannel(db, ids.crew, { channel: 'sms', enabled: true, address: '2145550123' })), 'consent_text_required')
  await svc.setChannel(db, ids.pro, { channel: 'email', enabled: true, address: 'pro@t.dev', consent_text: 'I agree to receive email alerts.' })
  await svc.setChannel(db, ids.crew, { channel: 'sms', enabled: true, address: '2145550123', consent_text: sms })
  await svc.setChannel(db, ids.crew, { channel: 'email', enabled: true, address: 'crew@t.dev', consent_text: 'I agree to receive email alerts.' })
  const c = await sqlRows("select * from jj.consents where account_id=$1 and kind='sms'", [ids.crew])
  assert.equal(c.length, 1); assert.equal(c[0].granted, true); assert.equal(c[0].text_snapshot, sms)
  await svc.setChannel(db, ids.crew, { channel: 'email', enabled: false })
  const log = await sqlRows("select granted from jj.consents where account_id=$1 and kind='email' order by id", [ids.crew])
  assert.deepEqual(log.map((r) => r.granted), [true, false])
})

test('outbox: outbid and win notices queue only on opted-in channels the plan allows', async () => {
  await pg.query('delete from jj.notification_queue')
  const id = await newListing(20000); await openEarly(id)
  await svc.placeBid(db, ids.pro, id, 15000) // pro has email on
  await svc.placeBid(db, ids.hauler, id, 14000) // outbids pro
  let q = await sqlRows('select account_id, channel, kind from jj.notification_queue order by id')
  assert.ok(q.some((r) => r.account_id === ids.pro && r.kind === 'outbid' && r.channel === 'email'))
  assert.ok(!q.some((r) => r.account_id === ids.hauler)) // plain hauler has no channel
  assert.ok(!q.some((r) => r.account_id === ids.owner)) // owner has no channel
  await svc.placeBid(db, ids.crew, id, 13000)
  q = await sqlRows("select channel from jj.notification_queue where account_id=$1 and kind='outbid'", [ids.hauler])
  assert.equal(q.length, 0)
  await svc.setChannel(db, ids.crew, { channel: 'email', enabled: true, address: 'crew@t.dev', consent_text: 'I agree to receive email alerts.' })
  await svc.placeBid(db, ids.pro, id, 12000) // outbids crew -> crew gets email AND sms
  const crewQ = await sqlRows("select channel from jj.notification_queue where account_id=$1 and kind='outbid' order by channel", [ids.crew])
  assert.deepEqual(crewQ.map((r) => r.channel), ['email', 'sms'])
  await pg.query("update jj.accounts set tier='hauler' where id=$1", [ids.pro]) // downgraded: email no longer allowed
  const before = (await sqlRows("select count(*)::int n from jj.notification_queue where account_id=$1 and kind='outbid'", [ids.pro]))[0].n
  await svc.placeBid(db, ids.crew, id, 11000)
  const after = (await sqlRows("select count(*)::int n from jj.notification_queue where account_id=$1 and kind='outbid'", [ids.pro]))[0].n
  assert.equal(after, before)
  await pg.query("update jj.accounts set tier='pro' where id=$1", [ids.pro])
})

test('hauler directory: Crew featured first, filters work', async () => {
  for (const [k, states, services, rating, ins] of [['crew', ['TX'], ['Post-construction cleanup'], 4.9, true], ['pro', ['TX', 'CO'], ['Debris removal'], 4.8, false], ['hauler', ['GA'], ['Yard waste'], 4.2, true]] as const)
    await pg.query('insert into jj.hauler_profiles (account_id, states, services, rating, review_count, insured) values ($1,$2,$3,$4,10,$5) on conflict (account_id) do nothing', [ids[k], states, services, rating, ins])
  const all = await svc.listHaulers(db, {})
  assert.equal(all[0].featured, true); assert.equal(all[0].name, 'crew')
  assert.deepEqual((await svc.listHaulers(db, { state: 'CO' })).map((h) => h.name), ['pro'])
  assert.deepEqual((await svc.listHaulers(db, { service: 'Yard waste' })).map((h) => h.name), ['hauler'])
  assert.ok((await svc.listHaulers(db, { minRating: 4.5, insuredOnly: true })).every((h) => h.insured && Number(h.rating) >= 4.5))
})

test('listing search honours radius and category', async () => {
  const near = (await svc.listListings(db, { metro: 'dal', radius: 50 })).listings
  assert.ok(near.length > 0 && near.every((l) => l.distance_mi <= 50))
  assert.equal((await svc.listListings(db, { metro: 'nyc', radius: 25 })).listings.length, 0)
  assert.ok((await svc.listListings(db, { category: 'Furniture' })).listings.every((l) => l.category === 'Furniture'))
})

test('HTTP: auth is closed by default, errors are mapped, cron is protected', async () => {
  const id = await newListing(); await openEarly(id)
  const ok = await listingsRoute.GET(new Request('http://x/api/listings?metro=dal&radius=50'))
  assert.equal(ok.status, 200); assert.ok((await ok.json()).listings.length > 0)
  const post = (headers: Record<string, string>, b: unknown) => bidsRoute.POST(new Request(`http://x/api/listings/${id}/bids`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(b) }))
  assert.equal((await post({}, { amount_cents: 15000 })).status, 401)
  assert.equal((await post({ authorization: 'Bearer abc' }, { amount_cents: 15000 })).status, 501)
  assert.equal((await post({ 'x-test-account': ids.hauler }, { amount_cents: 15000 })).status, 201)
  const low = await post({ 'x-test-account': ids.hauler2 }, { amount_cents: 15000 })
  assert.equal(low.status, 409); assert.equal((await low.json()).error, 'bid_not_lower')
  assert.equal((await post({ 'x-test-account': ids.free }, { amount_cents: 9000 })).status, 402)
  assert.equal((await post({ 'x-test-account': ids.hauler }, { amount_cents: 'abc' })).status, 400)
  assert.equal((await bidsRoute.POST(new Request('http://x/api/listings/not-a-uuid/bids', { method: 'POST', headers: { 'x-test-account': ids.hauler }, body: '{}' }))).status, 400)
  process.env.CRON_SECRET = 's3cret'
  assert.equal((await cronRoute.GET(new Request('http://x/api/cron/close'))).status, 401)
  assert.equal((await cronRoute.GET(new Request('http://x/api/cron/close', { headers: { authorization: 'Bearer s3cret' } }))).status, 200)
})

test('no database configured returns a clean 503', async () => {
  setDb(null)
  delete process.env.DATABASE_URL
  const r = await listingsRoute.GET(new Request('http://x/api/listings'))
  assert.equal(r.status, 503)
  setDb(db)
})
