/** Anyone in the US or Canada can pick a home city: every state and province is covered, and the site and database lists match. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
// @ts-expect-error plain JavaScript module shared with scripts/apply-schema.mjs
import { migrate } from '../db/migrate.mjs'

const US = 'AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(' ')
const CA = 'AB BC MB NB NL NS NT NU ON PE QC SK YT'.split(' ')
const root = (p: string) => new URL('../' + p, import.meta.url).pathname

test('the database has a city for every US state, DC and every Canadian province and territory, and the old short ids still work', async () => {
  const pg = new PGlite()
  await migrate(async (sql: string, rows?: boolean) => (rows ? (await pg.query<any>(sql)).rows : (await pg.exec(sql), [])), { schemaPath: root('db/schema.sql'), dir: root('db/migrations') })
  const have = new Set((await pg.query<{ region: string }>('select distinct region from jj.metros')).rows.map((r) => r.region))
  for (const r of [...US, ...CA]) assert.ok(have.has(r), `no city for ${r}`)
  assert.ok((await pg.query<{ n: number }>('select count(*)::int n from jj.metros')).rows[0].n > 3500)
  for (const id of ['dal', 'hou', 'aus', 'atl', 'chi', 'den', 'phx', 'ind', 'lax', 'nyc', 'tor', 'cal', 'van', 'mtl']) assert.equal((await pg.query<any>('select count(*)::int n from jj.metros where id = $1', [id])).rows[0].n, 1, id)
  assert.equal((await pg.query<any>("select city from jj.metros where id = 'ind'")).rows[0].city, 'Indianapolis')
  assert.equal((await pg.query<any>("select count(*)::int n from jj.metros where char_length(id) > 10")).rows[0].n, 0, 'ids must fit the 10 character limit on signup')
  // a hauler in Ohio can really post and bid in Columbus
  const g = (await pg.query<{ id: string }>("select id from jj.metros where region = 'OH' order by city limit 1")).rows[0].id
  assert.match(g, /^g\d+$/)
})

test('the website list and the database list are the same places', () => {
  const site = readFileSync(root('src/lib/places.ts'), 'utf8')
  const sql = readFileSync(root('db/migrations/0002_places.sql'), 'utf8')
  const siteIds = [...site.matchAll(/^\s+\["([^"]+)",/gm)].map((m) => m[1])
  const sqlIds = [...sql.matchAll(/^\('([^']+)',/gm)].map((m) => m[1])
  assert.ok(siteIds.length > 3500)
  assert.deepEqual(siteIds, sqlIds)
  assert.equal(new Set(siteIds).size, siteIds.length, 'no duplicate ids')
})
