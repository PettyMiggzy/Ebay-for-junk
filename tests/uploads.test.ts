/** Photo uploads: only real images, size and daily limits, safe names, and uploaded photos can be attached to a job. */
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { before, test } from 'node:test'
import type { Db } from '../api/_lib/db.js'
import * as svc from '../api/_lib/service.js'
import { MAX_PHOTO_BYTES, MAX_PHOTOS_PER_DAY, savePhoto, sniffImage } from '../api/_lib/uploads.js'
import { err, freshDb } from './helpers.js'

let db: Db
let pg: Awaited<ReturnType<typeof freshDb>>['pg']
let me = ''
const dir = mkdtempSync(join(tmpdir(), 'jj-up-'))
const jpg = (n = 100) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array(n).fill(7)])
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 1, 2, 3])
const webp = new Uint8Array([...'RIFF'].map((c) => c.charCodeAt(0)).concat([1, 2, 3, 4], [...'WEBP'].map((c) => c.charCodeAt(0)), [9, 9]))

before(async () => {
  ;({ pg, db } = await freshDb())
  me = (await pg.query<{ id: string }>("insert into jj.accounts (email,name,role,tier,metro_id,radius_mi,phone) values ('u@t.dev','u','customer','free','dal',25,'2145550100') returning id")).rows[0].id
})

test('real images are saved under a random name and nothing else is accepted', async () => {
  for (const [bytes, ext] of [[jpg(), 'jpg'], [png, 'png'], [webp, 'webp']] as const) {
    const url = await savePhoto(db, me, bytes, dir)
    assert.match(url, new RegExp(`^/uploads/[a-f0-9]{32}\\.${ext}$`))
    assert.ok(svc.UPLOAD_URL.test(url))
    assert.deepEqual(new Uint8Array(readFileSync(join(dir, url.slice(9)))), bytes)
  }
  const bad: [string, Uint8Array][] = [
    ['html pretending to be an image', new TextEncoder().encode('<html><script>alert(1)</script></html>')],
    ['svg', new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>')],
    ['empty', new Uint8Array()], ['gif', new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 2, 3, 4, 5, 6, 7])],
    ['exe', new Uint8Array([0x4d, 0x5a, 0x90, 0, 3, 0, 0, 0, 4, 0, 0, 0, 0xff])], ['too big', jpg(MAX_PHOTO_BYTES)],
  ]
  for (const [what, b] of bad) assert.notEqual(await err(savePhoto(db, me, b, dir)), 'NO_ERROR', `${what} must be refused`)
  assert.equal(readdirSync(dir).length, 3, 'refused files must not be written')
  assert.equal(sniffImage(new TextEncoder().encode('GIF89a<script>')), null)
})

test('photo names cannot point anywhere else, and there is a daily limit', async () => {
  for (const u of ['/uploads/../../etc/passwd', '/uploads/abc.jpg', '/uploads/' + 'a'.repeat(32) + '.svg', '/uploads/' + 'a'.repeat(32) + '.jpg/../x', '//evil.test/x.jpg', 'http://evil.test/x.jpg', 'javascript:alert(1)']) {
    assert.equal(svc.UPLOAD_URL.test(u) || /^https:\/\//.test(u), false, `${u} must not be accepted as a photo`)
  }
  await pg.query("delete from jj.uploads")
  for (let i = 0; i < MAX_PHOTOS_PER_DAY; i++) await pg.query('insert into jj.uploads (name, account_id, bytes) values ($1,$2,1)', [`n${i}`, me])
  assert.equal(await err(savePhoto(db, me, jpg(), dir)), 'You have uploaded a lot of photos today. Try again tomorrow.')
  delete process.env.UPLOAD_DIR
  assert.equal(await err(savePhoto(db, me, jpg())), 'Photo upload is not set up on this server.')   // nowhere to store them: refused, not faked
})

test('a job can use uploaded photos and https photos, and drops anything else', async () => {
  await pg.query('delete from jj.uploads')
  const good = await savePhoto(db, me, jpg(), dir)
  const l = (await svc.createListing(db, me, { title: 'Old couch at curb', description: 'Three seat couch, no stairs.', category: 'Furniture', size: 'A few items', access: 'Curbside', metro_id: 'dal', get_it_now_cents: 20000, hours: 48, photos: [good, 'https://e.com/a.jpg', '/etc/passwd', 'http://e.com/b.jpg', '//e.com/c.jpg'] })) as any
  const rows = (await pg.query<{ url: string }>('select url from jj.listing_photos where listing_id = $1 order by position', [l.id])).rows.map((r) => r.url)
  assert.deepEqual(rows, [good, 'https://e.com/a.jpg'])
})

test('many uploads at the same moment cannot get past the daily limit', async () => {
  const racer = (await pg.query<{ id: string }>("insert into jj.accounts (email,name,role,tier,metro_id) values ('race@t.dev','r','customer','free','dal') returning id")).rows[0].id
  const raceDir = mkdtempSync(join(tmpdir(), 'jj-race-'))
  const results = await Promise.allSettled(Array.from({ length: MAX_PHOTOS_PER_DAY + 30 }, () => savePhoto(db, racer, jpg(), raceDir)))
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, MAX_PHOTOS_PER_DAY)
  assert.equal(readdirSync(raceDir).length, MAX_PHOTOS_PER_DAY, 'no stray files on disk')
  assert.equal((await pg.query<any>('select count(*)::int n from jj.uploads where account_id=$1', [racer])).rows[0].n, MAX_PHOTOS_PER_DAY)
})
