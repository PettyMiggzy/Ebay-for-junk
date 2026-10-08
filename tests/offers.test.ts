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
const listing = async (price = 5000) => {
  const l = await svc.createListing(db, ids.owner, { title: 'Pile of old lumber', description: 'Stack of lumber behind the shed.', category: 'Construction', size: '1/2 truck', access: 'Driveway or garage', metro_id: 'dal', get_it_now_cents: price, hours: 48, photos: ['https://e.com/a.jpg'] })
  await pg.query("update jj.listings set early_until = now() - interval '1 minute' where id = $1", [l.id])
  return l.id as string
}
const queue = async (kind: string) => (await pg.query<{ account_id: string }>('select account_id from jj.notification_queue where kind = $1', [kind])).rows

before(async () => {
  ;({ pg, db } = await freshDb())
  await acct('owner', 'free', 'customer')
  await acct('h1', 'pro')
  await acct('h2', 'pro')
  await acct('free', 'free')
  await pg.query("update jj.accounts set phone = '2145550100'")
  for (const k of ['owner', 'h1', 'h2']) {
    await pg.query("insert into jj.channels (account_id, channel, address, enabled) values ($1, 'email', $2, true)", [ids[k], `${k}@t.dev`])
  }
})

test('a hauler can offer more than the asking price, and the owner is alerted', async () => {
  const id = await listing(5000)
  assert.equal(await err(svc.makeOffer(db, ids.h1, id, { amount_cents: 5000 })), 'offer_not_higher')
  assert.equal(await err(svc.makeOffer(db, ids.h1, id, { amount_cents: 5400 })), 'offer_not_higher') // needs at least $5 above
  assert.equal(await err(svc.makeOffer(db, ids.h1, id, { amount_cents: 15100 })), 'offer_too_high')  // over 3x
  assert.equal(await err(svc.makeOffer(db, ids.free, id, { amount_cents: 8000 })), 'subscription_required')
  assert.equal(await err(svc.makeOffer(db, ids.owner, id, { amount_cents: 8000 })), 'own_listing')
  assert.equal(await err(svc.makeOffer(db, ids.h1, id, { amount_cents: 8000, note: 'Heavy lumber, dump fees' })), 'NO_ERROR')
  assert.ok((await queue('new_offer')).some((r) => r.account_id === ids.owner))
  // a second offer from the same hauler replaces the first
  await svc.makeOffer(db, ids.h1, id, { amount_cents: 7500 })
  const mine = await svc.listOffers(db, ids.h1, id) as any[]
  assert.equal(mine.length, 1); assert.equal(mine[0].amount_cents, 7500)
})

test('offers are private: owner sees all, a hauler sees only their own', async () => {
  const id = await listing()
  await svc.makeOffer(db, ids.h1, id, { amount_cents: 9000 })
  await svc.makeOffer(db, ids.h2, id, { amount_cents: 8000 })
  assert.equal((await svc.listOffers(db, ids.owner, id) as any[]).length, 2)
  assert.equal((await svc.listOffers(db, ids.h2, id) as any[]).length, 1)
  assert.equal((await svc.listOffers(db, ids.free, id) as any[]).length, 0)
})

test('owner accepts an offer: awarded at the offered price, other offers lapse, only the owner can decide', async () => {
  const id = await listing()
  await svc.makeOffer(db, ids.h1, id, { amount_cents: 9000 })
  await svc.makeOffer(db, ids.h2, id, { amount_cents: 8000 })
  const offers = await svc.listOffers(db, ids.owner, id) as any[]
  const best = offers.find((o) => o.hauler_id === ids.h2)
  assert.equal(await err(svc.decideOffer(db, ids.h1, id, best.id, 'accept')), 'not_owner')
  assert.match(await err(svc.decideOffer(db, ids.owner, id, best.id, 'maybe')), /accept or decline/)
  const { award } = await svc.decideOffer(db, ids.owner, id, best.id, 'accept') as any
  assert.equal(award.amount_cents, 8000); assert.equal(award.via, 'offer'); assert.equal(award.hauler_id, ids.h2)
  const after = await svc.listOffers(db, ids.owner, id) as any[]
  assert.deepEqual(after.map((o) => o.status).sort(), ['accepted', 'lapsed'])
  assert.equal((await pg.query<{ status: string }>('select status from jj.listings where id=$1', [id])).rows[0].status, 'awarded')
  assert.ok((await queue('won')).some((r) => r.account_id === ids.h2))
})

test('declining notifies the hauler; they can only re-offer higher', async () => {
  const id = await listing()
  const o = await svc.makeOffer(db, ids.h1, id, { amount_cents: 8000 }) as any
  await svc.decideOffer(db, ids.owner, id, o.id, 'decline')
  assert.ok((await queue('offer_declined')).some((r) => r.account_id === ids.h1))
  assert.equal(await err(svc.makeOffer(db, ids.h1, id, { amount_cents: 8000 })), 'offer_declined')
  assert.equal(await err(svc.makeOffer(db, ids.h1, id, { amount_cents: 8500 })), 'NO_ERROR')
  assert.equal(await err(svc.decideOffer(db, ids.owner, id, o.id, 'accept')), 'NO_ERROR') // same row, now pending again
})

test('a bid ends offers: they lapse and no new ones are taken', async () => {
  const id = await listing(8000)
  await svc.makeOffer(db, ids.h1, id, { amount_cents: 10000 })
  await svc.placeBid(db, ids.h2, id, 7000)
  assert.equal((await svc.listOffers(db, ids.owner, id) as any[])[0].status, 'lapsed')
  assert.equal(await err(svc.makeOffer(db, ids.h1, id, { amount_cents: 12000 })), 'offer_unavailable')
  const o = (await svc.listOffers(db, ids.owner, id) as any[])[0]
  assert.equal(await err(svc.decideOffer(db, ids.owner, id, o.id, 'accept')), 'offer_unavailable')
})

test('owner can raise the price while there are no bids, which extends the auction', async () => {
  const id = await listing(5000)
  await pg.query("update jj.listings set ends_at = now() + interval '2 hours' where id = $1", [id])
  await svc.makeOffer(db, ids.h1, id, { amount_cents: 8000 })
  assert.equal(await err(svc.raisePrice(db, ids.h1, id, 9000)), 'not_owner')
  assert.equal(await err(svc.raisePrice(db, ids.owner, id, 5200)), 'price_not_higher')
  assert.equal(await err(svc.raisePrice(db, ids.owner, id, 26000)), 'price_too_high')
  const l = await svc.raisePrice(db, ids.owner, id, 9000) as any
  assert.equal(l.get_it_now_cents, 9000)
  assert.ok(l.floor_cents >= 2500 && l.floor_cents < 6000)
  const left = (await pg.query<{ h: number }>('select extract(epoch from (ends_at - now()))/3600 as h from jj.listings where id=$1', [id])).rows[0].h
  assert.ok(Number(left) > 23, 'at least 24h given to haulers')
  assert.equal((await svc.listOffers(db, ids.owner, id) as any[])[0].status, 'lapsed') // offer was under the new price
  await svc.placeBid(db, ids.h2, id, 8500)
  assert.equal(await err(svc.raisePrice(db, ids.owner, id, 12000)), 'price_locked')
})

test('quiet listings get one nudge after a quarter of the auction', async () => {
  const id = await listing(5000)
  await db.query('select jj.close_expired()')
  assert.equal((await queue('quiet')).filter((r) => r.account_id === ids.owner).length, 0)
  await pg.query("update jj.listings set created_at = now() - interval '20 hours' where id = $1", [id])
  await db.query('select jj.close_expired()')
  await db.query('select jj.close_expired()')
  assert.equal((await queue('quiet')).filter((r) => r.account_id === ids.owner).length, 1) // once, not every run
})
