/** Work photos on a hauler profile and the Top rated badge. */
import assert from 'node:assert/strict'
import { before, test } from 'node:test'
import type { Db } from '../api/_lib/db.js'
import * as svc from '../api/_lib/service.js'
import { clientView } from '../api/_lib/view.js'
import { err, freshDb } from './helpers.js'

let db: Db
let pg: Awaited<ReturnType<typeof freshDb>>['pg']
const ids: Record<string, string> = {}
const acct = async (k: string, o: { role?: string; tier?: string } = {}) => {
  ids[k] = (await pg.query<{ id: string }>('insert into jj.accounts (email,name,role,tier,metro_id,email_verified_at) values ($1,$2,$3,$4,$5,now()) returning id', [`${k}@t.dev`, k, o.role ?? 'hauler', o.tier ?? 'free', 'dal'])).rows[0].id
}
const free = (on: boolean) => pg.query("update jj.settings set value=$1 where key='launch_free'", [on ? '1' : '0'])
let n = 0
const up = async (k: string) => {
  const name = (++n).toString(16).padStart(32, '0') + '.jpg'
  await pg.query('insert into jj.uploads (name, account_id, bytes) values ($1,$2,1000)', [name, ids[k]])
  return '/uploads/' + name
}
const profile = (k: string, photos?: unknown) => svc.updateHaulerProfile(db, ids[k], { bio: 'Hauls junk', services: ['Furniture'], states: ['TX'], photos }) as Promise<any>

before(async () => {
  ;({ pg, db } = await freshDb())
  await free(true)
  for (const k of ['h1', 'h2', 'h3', 'pro']) await acct(k, k === 'pro' ? { tier: 'pro' } : {})
  await acct('cust', { role: 'customer' })
})

test('Top rated needs 4.8 or better AND at least 10 reviews', async () => {
  const t = async (r: number | null, c: number | null) => (await pg.query<any>('select jj.top_rated($1::numeric, $2::int) v', [r, c])).rows[0].v
  assert.equal(await t(4.8, 10), true)
  assert.equal(await t(5, 10), true)
  assert.equal(await t(4.7, 500), false)
  assert.equal(await t(5, 9), false)
  assert.equal(await t(0, 0), false)
  assert.equal(await t(null, null), false)
})

/** a finished, rated job for this hauler from a brand-new customer */
const finished = async (hauler: string, n: number) => {
  for (let i = 0; i < n; i++) {
    const c = (await pg.query<{ id: string }>("insert into jj.accounts (email,name,role,tier,metro_id,email_verified_at) values ($1,'c','customer','free','dal',now()) returning id", [`fin${hauler}${i}${Math.random()}@t.dev`])).rows[0].id
    const l = (await svc.createListing(db, c, { title: 'Old couch at curb', description: 'Three seat couch, no stairs.', category: 'Furniture', size: 'A few items', access: 'Curbside', metro_id: 'dal', get_it_now_cents: 20000, hours: 48, photos: ['https://e.com/a.jpg'] })) as any
    await pg.query("insert into jj.awards (listing_id, hauler_id, amount_cents, via, status, rating) values ($1,$2,15000,'bid','completed',5)", [l.id, ids[hauler]])
    await pg.query("update jj.listings set status='closed' where id=$1", [l.id])
  }
}
test('Top rated needs reviews from at least 5 different customers, not just a count', async () => {
  await profile('h2')
  await pg.query('update jj.hauler_profiles set rating=5, review_count=40 where account_id=$1', [ids.h2])
  await finished('h2', 4)
  assert.equal((await pg.query<any>('select jj.top_rated_acct($1) v', [ids.h2])).rows[0].v, false)
  await finished('h2', 1)
  assert.equal((await pg.query<any>('select jj.top_rated_acct($1) v', [ids.h2])).rows[0].v, true)
  // one customer's repeat jobs do not add up to different customers
  await profile('h3')
  await pg.query('update jj.hauler_profiles set rating=5, review_count=40 where account_id=$1', [ids.h3])
  const c = (await pg.query<{ id: string }>("insert into jj.accounts (email,name,role,tier,metro_id,email_verified_at) values ('same@t.dev','c','customer','free','dal',now()) returning id")).rows[0].id
  for (let i = 0; i < 6; i++) {
    const l = (await svc.createListing(db, c, { title: 'Old couch at curb', description: 'Three seat couch, no stairs.', category: 'Furniture', size: 'A few items', access: 'Curbside', metro_id: 'dal', get_it_now_cents: 20000, hours: 48, photos: ['https://e.com/a.jpg'] })) as any
    await pg.query("insert into jj.awards (listing_id, hauler_id, amount_cents, via, status, rating) values ($1,$2,15000,'bid','completed',5)", [l.id, ids.h3])
    await pg.query("update jj.listings set status='closed' where id=$1", [l.id])
  }
  assert.equal((await pg.query<any>('select jj.top_rated_acct($1) v', [ids.h3])).rows[0].v, false)
})

test('Top rated shows in the haulers list and on bids, only when earned', async () => {
  await profile('h1')
  await pg.query('update jj.hauler_profiles set rating=4.9, review_count=12 where account_id=$1', [ids.h1])
  await finished('h1', 5)
  await pg.query('update jj.hauler_profiles set rating=4.9, review_count=9 where account_id=$1', [ids.h2])
  const dir = (await svc.listHaulers(db, {})) as any[]
  assert.equal(dir.find((h) => h.id === ids.h1).top_rated, true)
  assert.equal(dir.find((h) => h.id === ids.h2).top_rated, false)
  await pg.query("update jj.accounts set email_verified_at=now()")
  const l = (await svc.createListing(db, ids.cust, { title: 'Old couch at curb', description: 'Three seat couch, no stairs.', category: 'Furniture', size: 'A few items', access: 'Curbside', metro_id: 'dal', get_it_now_cents: 20000, hours: 48, photos: ['https://e.com/a.jpg'] })) as any
  await svc.placeBid(db, ids.h1, l.id, 15000)
  await svc.placeBid(db, ids.h2, l.id, 14000)
  const v = (await clientView(db, null)) as any
  const bids = v.listings.find((x: any) => x.id === l.id).bids
  assert.equal(bids.find((b: any) => b.haulerId === ids.h1).topRated, true)
  assert.equal(bids.find((b: any) => b.haulerId === ids.h2).topRated, false)
})

test('work photos: own uploads only, at most 6, no duplicates, order kept, and they can be cleared', async () => {
  const a = await up('h1'); const b = await up('h1'); const other = await up('h2')
  assert.deepEqual((await profile('h1', [a, b, a])).photos, [a, b])
  assert.deepEqual((await profile('h1')).photos, [a, b], 'a request without a photo list leaves them alone')
  assert.equal(await err(profile('h1', [a, other])), 'bad_photo')                      // somebody else's picture
  for (const bad of ['https://evil.example/x.jpg', '/uploads/ffffffffffffffffffffffffffffffff.jpg', "/uploads/x'; drop table jj.accounts; --", '', '../../etc/passwd']) assert.equal(await err(profile('h1', [bad])), 'bad_photo', bad)
  assert.deepEqual((await profile('h1', [a, b, 5, null, { x: 1 }])).photos, [a, b])        // junk entries are dropped, not stored
  const six = [a, b]; for (let i = 0; i < 4; i++) six.push(await up('h1'))
  assert.equal((await profile('h1', six)).photos.length, 6)
  assert.equal(await err(profile('h1', [...six, await up('h1')])), 'too_many_photos')
  assert.equal((await profile('h1', six)).photos.length, 6, 'a refused change leaves the saved photos in place')
  assert.deepEqual((await profile('h1', [])).photos, [])
  assert.equal(await err(svc.updateHaulerProfile(db, ids.cust, { bio: 'x', photos: [a] })), 'Only hauler accounts have a public hauler profile.')
})

test('work photos in the public list and profile; hidden when the plan ends (paid mode)', async () => {
  const a = await up('pro'); const b = await up('h2')
  await profile('pro', [a]); await profile('h2', [b])
  let dir = (await svc.listHaulers(db, {})) as any[]
  assert.deepEqual(dir.find((h) => h.id === ids.pro).photos, [a])
  assert.deepEqual(dir.find((h) => h.id === ids.h2).photos, [b])
  await free(false)
  try {
    dir = (await svc.listHaulers(db, {})) as any[]
    assert.deepEqual(dir.find((h) => h.id === ids.pro).photos, [a], 'Pro keeps showing photos')
    assert.equal(dir.find((h) => h.id === ids.h2), undefined, 'a free account is not in the list when paid plans are on')
    assert.equal(await err(profile('h2', [b])), 'NO_ERROR', 'saving the profile with the photos already there still works after the plan ends')
    const fresh = await up('h2')
    assert.equal(await err(profile('h2', [b, fresh])), 'portfolio_not_in_plan', 'adding a new picture needs the plan')
    assert.deepEqual((await profile('h2', [])).photos, [], 'clearing is always allowed')
    await pg.query("update jj.accounts set tier='hauler' where id=$1", [ids.h2])
    assert.equal(await err(profile('h2', [b])), 'portfolio_not_in_plan', 'the Hauler plan does not include it')
    dir = (await svc.listHaulers(db, {})) as any[]
    await pg.query("update jj.hauler_profiles set photos=$2 where account_id=$1", [ids.h2, [b]])      // left over from the free launch
    dir = (await svc.listHaulers(db, {})) as any[]
    assert.deepEqual(dir.find((h) => h.id === ids.h2).photos, [], 'photos stay hidden without the plan')
  } finally { await free(true) }
})

test('a deleted account leaves the haulers list', async () => {
  await acct('gone')
  await profile('gone')
  assert.ok(((await svc.listHaulers(db, {})) as any[]).some((h) => h.id === ids.gone))
  await pg.query('select jj.delete_account($1)', [ids.gone])
  assert.ok(!((await svc.listHaulers(db, {})) as any[]).some((h) => h.id === ids.gone))
})
