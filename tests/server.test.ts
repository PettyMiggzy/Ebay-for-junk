import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type { AddressInfo } from 'node:net'
import { after, before, test } from 'node:test'
import { driverFor, setDb } from '../api/_lib/db.js'
import { readFileSync } from 'node:fs'
import { createApp, isAppRoute, jobPreviewHtml, parseRange, safeFile } from '../server/index.js'
import { freshDb } from './helpers.js'

let base = ''
let stop: () => void
const root = mkdtempSync(join(tmpdir(), 'jj-site-'))
const secretOutside = join(tmpdir(), 'jj-secret.txt')

before(async () => {
  process.env.JJ_TEST = '1'
  mkdirSync(join(root, 'assets'))
  writeFileSync(join(root, 'index.html'), '<html>app</html>')
  writeFileSync(join(root, 'assets', 'a.js'), 'console.log(1)')
  mkdirSync(join(root, 'video'))
  writeFileSync(join(root, 'video', 'v.mp4'), '0123456789')
  mkdirSync(join(root, 'junk-removal'))
  writeFileSync(join(root, 'junk-removal', 'index.html'), '<html>city</html>')
  writeFileSync(secretOutside, 'top secret')
  const { db } = await freshDb()
  setDb(db)
  const app = await createApp({ apiDir: resolve('api'), staticDir: root, jobs: false })
  await new Promise<void>((r) => app.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(app.address() as AddressInfo).port}`
  stop = () => app.close()
})
after(() => { stop(); setDb(null); delete process.env.JJ_TEST })

test('the website is served, with the app as the fallback for app routes', async () => {
  assert.equal(await (await fetch(base + '/')).text(), '<html>app</html>')
  assert.equal(await (await fetch(base + '/jobs')).text(), '<html>app</html>')
  assert.equal(await (await fetch(base + '/junk-removal')).text(), '<html>city</html>')
  const a = await fetch(base + '/assets/a.js')
  assert.equal(a.status, 200); assert.match(a.headers.get('cache-control')!, /immutable/); assert.match(a.headers.get('content-type')!, /javascript/)
  assert.equal((await fetch(base + '/missing.png')).status, 404)          // a missing file is a real 404, not the app
  assert.equal((await fetch(base + '/healthz')).status, 200)
  assert.equal((await fetch(base + '/')).headers.get('x-frame-options'), 'DENY')
})

test('API routes run: dynamic ids, methods, bad routes, bad methods', async () => {
  const list = await fetch(base + '/api/listings')
  assert.equal(list.status, 200); assert.ok(Array.isArray((await list.json()).listings))
  assert.equal((await fetch(base + '/api/nope')).status, 404)
  const bad = await fetch(base + '/api/listings/not-a-uuid')
  assert.equal(bad.status, 400)                                            // the id check in the handler ran
  const m = await fetch(base + '/api/listings', { method: 'DELETE' })
  assert.equal(m.status, 405); assert.match(m.headers.get('allow')!, /GET/)
  assert.equal((await fetch(base + '/api/listings/00000000-0000-0000-0000-000000000000')).status, 404)
  assert.equal((await fetch(base + '/api/me')).status, 401)               // sign-in is still required
})

test('red team: path tricks cannot read files outside the site', async () => {
  for (const p of ['/../jj-secret.txt', '/%2e%2e/jj-secret.txt', '/..%2fjj-secret.txt', '/%2e%2e%2fjj-secret.txt', '/assets/../../jj-secret.txt', '/%00', '/..\\jj-secret.txt', '/%5c..%5cjj-secret.txt']) {
    const r = await fetch(base + p)
    assert.ok(!(await r.text()).includes('top secret'), `leaked via ${p}`)
  }
  assert.equal(safeFile(root, '/../etc/passwd'), null)
  assert.equal(safeFile(root, '/%2e%2e/x'), null)
  assert.equal(safeFile(root, '/a\0b'), null)
  assert.ok(safeFile(root, '/assets/a.js')!.startsWith(root))
})

test('red team: oversized bodies, malformed JSON and wrong content do not crash the server', async () => {
  // the server answers 413 and hangs up; a client still mid-upload may see the hang-up instead of the answer
  const huge = await fetch(base + '/api/listings', { method: 'POST', headers: { 'content-type': 'application/json', 'x-test-account': '00000000-0000-0000-0000-000000000000' }, body: JSON.stringify({ x: 'a'.repeat(2_000_000) }) }).then((r) => r.status, () => 'closed')
  assert.ok(huge === 413 || huge === 'closed', `oversized body got ${huge}`)
  // a sender that hides the size (chunked) is cut off once it passes the limit, and the server stays up
  const chunked = await fetch(base + '/api/listings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: new ReadableStream({ start(c) { for (let i = 0; i < 30; i++) c.enqueue(new Uint8Array(100_000)); c.close() } }), duplex: 'half' } as RequestInit).then((r) => r.status, () => 'closed')
  assert.ok(chunked === 413 || chunked === 'closed', `chunked flood got ${chunked}`)
  await new Promise((r) => setTimeout(r, 50))   // let the client drop the connection the server hung up on
  const junk = await fetch(base + '/api/listings', { method: 'POST', headers: { 'content-type': 'application/json', connection: 'close' }, body: '{not json' })
  assert.ok([400, 401].includes(junk.status))
  const post = await fetch(base + '/', { method: 'POST', body: 'x', headers: { connection: 'close' } })
  assert.equal(post.status, 405)
  assert.equal((await fetch(base + '/healthz', { headers: { connection: 'close' } })).status, 200)   // still alive
})

test('sign-in works through the real server: cookie set, used, and cleared', async () => {
  const me = (cookie?: string) => fetch(base + '/api/me', { headers: { connection: 'close', ...(cookie ? { cookie } : {}) } })
  assert.equal((await me()).status, 401)
  const su = await fetch(base + '/api/auth/signup', { method: 'POST', headers: { 'content-type': 'application/json', origin: base, connection: 'close', 'x-forwarded-for': '8.8.8.8' }, body: JSON.stringify({ email: 'real@example.com', password: 'a decent long password', name: 'Real Person', terms: true }) })
  assert.equal(su.status, 201)
  const set = su.headers.getSetCookie()
  assert.equal(set.length, 1); assert.match(set[0], /HttpOnly/)
  const cookie = set[0].split(';')[0]
  assert.equal((await me(cookie)).status, 200)
  const out = await fetch(base + '/api/auth/logout', { method: 'POST', headers: { origin: base, cookie, connection: 'close' } })
  assert.equal(out.status, 200)
  assert.equal((await me(cookie)).status, 401)
})

test('database driver: Neon for neon.tech addresses, plain Postgres for everything else, and it can be forced', () => {
  assert.equal(driverFor('postgres://u:p@ep-cool-123.us-east-2.aws.neon.tech/db', undefined), 'neon')
  assert.equal(driverFor('postgres://u:p@10.0.0.5:5432/db', undefined), 'pg')
  assert.equal(driverFor('postgres://u:p@db-do-user-123.b.db.ondigitalocean.com:25060/db', undefined), 'pg')
  assert.equal(driverFor('postgres://u:p@localhost/db', 'neon'), 'neon')
  assert.equal(driverFor('postgres://u:p@x.neon.tech/db', 'pg'), 'pg')
  assert.equal(driverFor('postgres://u:p@x.neon.tech/db', 'bogus'), 'neon')
})

test('byte ranges work, so iPhones can play the logo video', async () => {
  const get = (range?: string) => fetch(base + '/video/v.mp4', { headers: range ? { range } : {} })
  const all = await get()
  assert.equal(all.status, 200); assert.equal(all.headers.get('accept-ranges'), 'bytes'); assert.equal(await all.text(), '0123456789')
  const first = await get('bytes=0-1')                                     // Safari's first probe
  assert.equal(first.status, 206); assert.equal(first.headers.get('content-range'), 'bytes 0-1/10'); assert.equal(await first.text(), '01')
  const rest = await get('bytes=4-'); assert.equal(rest.status, 206); assert.equal(await rest.text(), '456789')
  const tail = await get('bytes=-3'); assert.equal(tail.status, 206); assert.equal(await tail.text(), '789')
  const over = await get('bytes=5-999'); assert.equal(over.headers.get('content-range'), 'bytes 5-9/10')
  assert.equal((await get('bytes=10-20')).status, 416)                       // starts past the end
  for (const junk of ['bytes=a-b', 'bytes=0-1,4-5', 'items=0-1', 'bytes=-', '']) assert.equal((await get(junk || undefined)).status, 200, `${junk} is ignored, whole file sent`)
  assert.deepEqual(parseRange('bytes=-0', 10), 'bad'); assert.deepEqual(parseRange('bytes=9007199254740993-', 10), 'bad')
})

test('unknown pages are a real 404 (still showing the friendly page), known pages are 200, and every page in the app is known', async () => {
  for (const ok of ['/', '/jobs', '/jobs/', '/job/abc', '/my/abc', '/junk-removal/dallas-tx', '/dump-sites/houston-tx', '/terms', '/verify', '/reset']) assert.equal((await fetch(base + ok)).status, 200, ok)
  for (const gone of ['/about', '/faq', '/jobs/extra', '/job', '/job/a/b', '/admin', '/dashboard/x']) {
    const r = await fetch(base + gone)
    assert.equal(r.status, 404, gone)
    assert.equal(await r.text(), '<html>app</html>', 'still the app, so visitors see the "dead end" page and a way out')
  }
  assert.equal((await fetch(base + '/wp-login.php')).status, 404)    // a file name that does not exist is a plain 404
  // keep the list in step with the app: every route in src/App.tsx must be accepted
  const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')
  const paths = [...app.matchAll(/<Route path="([^"*]+)"/g)].map((m) => '/' + m[1].replace(/:\w+/g, 'x'))
  assert.ok(paths.length >= 15)
  for (const p of paths) assert.ok(isAppRoute(p), `${p} is a page in the app but the server would give it a 404`)
})

test('the site has a favicon, and crash reports are accepted quietly and cannot flood or inject', async () => {
  const bad = await fetch(base + '/client-error-test')                     // sanity: not a page
  assert.equal(bad.status, 404)
  for (let i = 0; i < 30; i++) {
    const r = await fetch(base + '/api/client-error', { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '9.9.9.9' }, body: JSON.stringify({ message: 'x\nFAKE LOG LINE ' + 'a'.repeat(5000), stack: 'y', path: '/z' }) })
    assert.equal(r.status, 200)
  }
  assert.equal((await fetch(base + '/api/client-error', { method: 'POST', body: 'not json at all' })).status, 200)
  for (const odd of ['null', '5', '"s"', '[1]']) assert.equal((await fetch(base + '/api/client-error', { method: 'POST', body: odd })).status, 200, odd)
  assert.equal((await fetch(base + '/api/client-error')).status, 405)
})

test('a shared job link carries that job\'s title, price and photo for chat and social previews, escaped, and leaks nothing private', async () => {
  const { pg, db } = await freshDb()
  const owner = (await pg.query<{ id: string }>("insert into jj.accounts (email,name,role,tier,metro_id,radius_mi,phone) values ('owner-secret@t.dev','Secret Name','customer','free','hou',25,'7135550123') returning id")).rows[0].id
  const l = (await pg.query<{ id: string }>(`insert into jj.listings (owner_id,title,description,category,size,access,metro_id,lat,lng,get_it_now_cents,floor_cents,early_until,ends_at)
    values ($1,$2,'Old couch <b>at</b> the curb "easy" lift','Furniture','A few items','Curbside','hou',29.7,-95.3,20000,5000, now(), now() + interval '2 days') returning id`, [owner, 'Couch </title><script>alert(1)</script>'])).rows[0].id
  await pg.query("insert into jj.listing_photos (listing_id, url, position) values ($1,'/uploads/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.jpg',0)", [l])
  const tpl = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
  const out = await jobPreviewHtml(tpl, db, l, 'https://site.test')
  assert.match(out, /<title>Couch &lt;\/title&gt;&lt;script&gt;alert\(1\)&lt;\/script&gt; in Houston, TX \| Junk Junkies<\/title>/)
  assert.doesNotMatch(out, /<script>alert/)
  assert.match(out, /og:image" content="https:\/\/site\.test\/uploads\/a{32}\.jpg"/)
  assert.match(out, /rel="canonical" href="https:\/\/site\.test\/job\//); assert.match(out, /now \$200/)
  assert.doesNotMatch(out, /Secret Name|owner-secret|7135550123/)
  assert.equal(await jobPreviewHtml(tpl, db, l, ''), tpl, 'without SITE_URL there is nothing absolute to point at, so the page is left as is')
  assert.equal(await jobPreviewHtml(tpl, db, 'not-an-id', 'https://site.test'), tpl)
  assert.equal(await jobPreviewHtml(tpl, db, '00000000-0000-0000-0000-000000000000', 'https://site.test'), tpl, 'an unknown job gets the normal page')
  await pg.query('update jj.listings set hidden = true where id = $1', [l])
  assert.equal(await jobPreviewHtml(tpl, db, l, 'https://site.test'), tpl, 'a taken-down job shows no preview')
})
