/** The one-call view the website uses: right shape and units, and nothing private leaks to the wrong person. */
import assert from 'node:assert/strict'
import { before, test } from 'node:test'
import type { Db } from '../api/_lib/db.js'
import * as svc from '../api/_lib/service.js'
import { clientView } from '../api/_lib/view.js'
import { freshDb } from './helpers.js'

let db: Db
let pg: Awaited<ReturnType<typeof freshDb>>['pg']
const ids: Record<string, string> = {}
let jobId = ''
const acct = async (key: string, tier: string, role = 'hauler') => {
  ids[key] = (await pg.query<{ id: string }>('insert into jj.accounts (email,name,role,tier,metro_id,radius_mi,phone) values ($1,$2,$3,$4,$5,$6,$7) returning id', [`${key}@t.dev`, key, role, tier, 'dal', 25, '2145550100'])).rows[0].id
}
const view = async (who: string | null) => (await clientView(db, who ? ids[who] : null)).listings as any[]

before(async () => {
  ;({ pg, db } = await freshDb())
  await acct('cust', 'free', 'customer'); await acct('h1', 'pro'); await acct('h2', 'pro'); await acct('nosy', 'free', 'customer')
  const l = (await svc.createListing(db, ids.cust, { title: 'Old couch at curb', description: 'Three seat couch, no stairs.', category: 'Furniture', size: 'A few items', access: 'Curbside', metro_id: 'dal', get_it_now_cents: 20000, hours: 48, photos: ['https://e.com/a.jpg'], auto_accept_cents: 7000, digest: true })) as any
  jobId = l.id
  await pg.query("update jj.listings set early_until = now() - interval '1 minute' where id = $1", [jobId])
  await svc.placeBid(db, ids.h1, jobId, 17000)
})

test('signed-out visitors see open jobs in the screens\' shape and units, and nothing private', async () => {
  const l = (await view(null))[0]
  assert.equal(l.id, jobId); assert.equal(l.getItNow, 200); assert.equal(l.bids[0].amount, 170)
  assert.equal(typeof l.createdAt, 'number'); assert.equal(l.city, 'Dallas'); assert.deepEqual(l.photos, ['https://e.com/a.jpg'])
  assert.equal(l.ownerId, 'other'); assert.equal(l.autoAccept, undefined); assert.equal(l.digest, undefined)
  assert.equal(JSON.stringify(l).includes(ids.cust), false, 'owner id must not appear')
  assert.equal(JSON.stringify(await view(null)).includes('2145550100'), false, 'phone numbers never appear')
})

test('the owner sees their own settings and is marked as owner; other customers are not', async () => {
  const mine = (await view('cust'))[0]
  assert.equal(mine.ownerId, ids.cust); assert.equal(mine.autoAccept, 70); assert.equal(mine.digest, true)
  const nosy = (await view('nosy'))[0]
  assert.equal(nosy.ownerId, 'other'); assert.equal(nosy.autoAccept, undefined)
})

test('offers: the owner sees all, a hauler sees only their own, everyone else none', async () => {
  const j2 = (await svc.createListing(db, ids.cust, { title: 'Garage junk pile', description: 'Lots of old boxes and stuff.', category: 'Garage cleanout', size: '1/2 truck', access: 'Driveway or garage', metro_id: 'dal', get_it_now_cents: 10000, hours: 48, photos: ['https://e.com/b.jpg'] })) as any
  await pg.query("update jj.listings set early_until = now() - interval '1 minute' where id = $1", [j2.id])
  await svc.makeOffer(db, ids.h1, j2.id, { amount_cents: 15000, note: 'It is a lot' })
  await svc.makeOffer(db, ids.h2, j2.id, { amount_cents: 16000, note: 'Needs two people' })
  const offersFor = async (who: string | null) => (await view(who)).find((l) => l.id === j2.id).offers.map((o: any) => o.haulerName).sort()
  assert.deepEqual(await offersFor('cust'), ['h1', 'h2'])
  assert.deepEqual(await offersFor('h1'), ['h1'])
  assert.deepEqual(await offersFor('nosy'), [])
  assert.deepEqual(await offersFor(null), [])
})

test('after hiring: winner shows, the hauler sees the job in their list even after it leaves the open list, hidden jobs vanish', async () => {
  await svc.acceptBid(db, ids.cust, jobId, (await view('cust')).find((l) => l.id === jobId).bids[0].id)
  const open = await view(null)
  assert.equal(open.some((l) => l.id === jobId), false, 'awarded jobs leave the public list')
  const h1 = (await view('h1')).find((l) => l.id === jobId)
  assert.equal(h1.status, 'awarded'); assert.equal(h1.winner.haulerName, 'h1'); assert.equal(h1.winner.amount, 170)
  assert.equal((await view('h2')).some((l) => l.id === jobId), false, 'an unrelated hauler does not get it')
  await pg.query('update jj.listings set hidden = true')
  assert.equal((await view(null)).length, 0)
})
