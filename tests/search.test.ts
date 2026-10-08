import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import { setDb } from '../api/_lib/db.js'
import * as svc from '../api/_lib/service.js'
import * as listings from '../api/listings/index.js'
import { freshDb } from './helpers.js'
import type { PGlite } from '@electric-sql/pglite'
import type { Db } from '../api/_lib/db.js'

let pg: PGlite, db: Db, owner: string
const mk = (title: string, o: { category?: string; price?: number; metro?: string; company?: string } = {}) =>
  svc.createListing(db, owner, { title, description: `${title} in good shape, easy pickup.`, category: o.category ?? 'Furniture', size: 'A few items', access: 'Curbside', metro_id: o.metro ?? 'dal', get_it_now_cents: o.price ?? 15000, hours: 48, photos: ['https://e.com/a.jpg'], commercial_company: o.company })

before(async () => {
  ;({ pg, db } = await freshDb()); setDb(db)
  owner = (await pg.query<any>("insert into jj.accounts (email,name,role,metro_id,phone) values ('o@t.dev','Owner','customer','dal','2145550100') returning id")).rows[0].id
  const a = await mk('Brown leather couch'); const b = await mk('Broken fridge', { category: 'Appliances', price: 9000 }); const c = await mk('Garage full of boxes', { category: 'Garage cleanout', price: 40000 })
  const d = await mk('Office cleanout', { category: 'Commercial cleanout', price: 120000, company: 'Ironline' }); await mk('Mattress pile', { category: 'Mattress', price: 12000 }); await mk('Phoenix patio set', { metro: 'phx', price: 8000 })
  // spread the clock so sorting is deterministic
  await pg.query<any>("update jj.listings set ends_at = now() + interval '5 hours', created_at = now() - interval '5 hours' where id=$1", [a.id])
  await pg.query<any>("update jj.listings set ends_at = now() + interval '2 hours', created_at = now() - interval '1 hour' where id=$1", [b.id])
  await pg.query<any>("update jj.listings set ends_at = now() + interval '9 hours', created_at = now() - interval '2 days' where id=$1", [c.id])
  await pg.query<any>("update jj.listings set ends_at = now() + interval '30 hours' where id=$1", [d.id])
})

const titles = (r: { listings: any[] }) => r.listings.map((l) => l.title)

test('text search matches title, description and category, and treats % and _ literally', async () => {
  assert.deepEqual(titles(await svc.listListings(db, { q: 'couch' })), ['Brown leather couch'])
  assert.ok(titles(await svc.listListings(db, { q: 'FRIDGE' })).includes('Broken fridge'))                 // case-insensitive
  assert.ok(titles(await svc.listListings(db, { q: 'appliances' })).includes('Broken fridge'))             // category text
  assert.equal((await svc.listListings(db, { q: '%' })).listings.length, 0)                                // not a wildcard
  assert.equal((await svc.listListings(db, { q: "'; drop table jj.listings;--" })).listings.length, 0)
  assert.ok((await pg.query<any>('select count(*)::int n from jj.listings')).rows[0].n >= 6)
})

test('sorting: ending soonest, newest, lowest price, nearest; unknown sort falls back safely', async () => {
  const end = await svc.listListings(db, { metro: 'dal', radius: 50, sort: 'ending' })
  assert.deepEqual(titles(end).slice(0, 3), ['Broken fridge', 'Brown leather couch', 'Garage full of boxes'])
  assert.equal(titles(await svc.listListings(db, { metro: 'dal', radius: 50, sort: 'new' }))[0] !== 'Garage full of boxes', true)
  assert.equal(titles(await svc.listListings(db, { metro: 'dal', radius: 50, sort: 'new' })).at(-1), 'Garage full of boxes') // oldest last
  const low = (await svc.listListings(db, { metro: 'dal', radius: 50, sort: 'low' })).listings.map((l) => l.low_cents ?? l.get_it_now_cents)
  assert.deepEqual(low, [...low].sort((a, b) => a - b))
  const near = (await svc.listListings(db, { metro: 'dal', sort: 'near' })).listings.map((l) => l.distance_mi)
  assert.deepEqual(near, [...near].sort((a, b) => a - b))
  assert.ok((await svc.listListings(db, { sort: 'price; drop table x' })).listings.length > 0)              // never reaches SQL
})

test('filters and paging: radius, category, commercial, since, limit/offset with a stable total', async () => {
  assert.ok(!titles(await svc.listListings(db, { metro: 'dal', radius: 50 })).includes('Phoenix patio set'))
  assert.deepEqual(titles(await svc.listListings(db, { metro: 'phx', radius: 50 })), ['Phoenix patio set'])
  assert.deepEqual(titles(await svc.listListings(db, { category: 'Appliances' })), ['Broken fridge'])
  assert.deepEqual(titles(await svc.listListings(db, { commercial: true })), ['Office cleanout'])
  const since = new Date(Date.now() - 3 * 3600000).toISOString()
  const recent = titles(await svc.listListings(db, { since })); assert.ok(recent.includes('Broken fridge') && !recent.includes('Garage full of boxes'))
  const all = await svc.listListings(db, { limit: 100 }); assert.equal(all.total, all.listings.length)
  const p1 = await svc.listListings(db, { limit: 2, offset: 0, sort: 'ending' }); const p2 = await svc.listListings(db, { limit: 2, offset: 2, sort: 'ending' })
  assert.equal(p1.total, all.total); assert.equal(p2.total, all.total)
  assert.equal(new Set([...titles(p1), ...titles(p2)]).size, 4)                                            // no overlap between pages
  assert.equal((await svc.listListings(db, { limit: 9999 })).listings.length, all.total)                    // capped at 100
  assert.equal((await svc.listListings(db, { limit: -5, offset: -9 })).listings.length > 0, true)
})

test('HTTP: query params are parsed and bad ones are ignored, not crashed on', async () => {
  const ok = await listings.GET(new Request('http://x/api/listings?metro=dal&radius=50&q=couch&sort=low&limit=5&offset=0&since=garbage'))
  assert.equal(ok.status, 200); const j = await ok.json(); assert.equal(j.total, 1); assert.equal(j.listings[0].title, 'Brown leather couch')
  const weird = await listings.GET(new Request('http://x/api/listings?radius=abc&limit=&offset=NaN&sort=%00&q=' + 'x'.repeat(500)))
  assert.equal(weird.status, 200)
})
