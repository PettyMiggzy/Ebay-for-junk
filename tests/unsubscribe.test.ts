/** One-click unsubscribe from alert emails: no sign-in needed, only the right link works, and it is logged as withdrawn consent. */
import assert from 'node:assert/strict'
import { before, test } from 'node:test'
import type { Db } from '../api/_lib/db.js'
import { setDb } from '../api/_lib/db.js'
import * as unsub from '../api/unsubscribe.js'
import { drainOnce } from '../api/_lib/mail.js'
import { freshDb } from './helpers.js'

let db: Db
let pg: Awaited<ReturnType<typeof freshDb>>['pg']
let a = ''
let b = ''
let tokenA = ''
const url = (id: string, t: string) => `http://x/api/unsubscribe?a=${id}&t=${t}`

before(async () => {
  ;({ pg, db } = await freshDb())
  setDb(db)
  for (const k of ['a', 'b']) {
    const id = (await pg.query<{ id: string }>("insert into jj.accounts (email,name,role) values ($1,$1,'hauler') returning id", [`${k}@t.dev`])).rows[0].id
    await pg.query("insert into jj.channels (account_id, channel, address, enabled) values ($1,'email',$2,true)", [id, `${k}@t.dev`])
    if (k === 'a') a = id; else b = id
  }
  tokenA = (await pg.query<{ t: string }>('select jj.unsub_token($1) t', [a])).rows[0].t
})

test('the link shows a button first, and only a POST with the right token turns the alerts off', async () => {
  const get = await unsub.GET(new Request(url(a, tokenA)))
  assert.equal(get.status, 200)
  assert.match(await get.text(), /<form method="post"/)
  assert.equal((await pg.query<any>("select enabled from jj.channels where account_id=$1", [a])).rows[0].enabled, true, 'opening the link changes nothing')
  assert.equal((await unsub.POST(new Request(url(a, 'f'.repeat(64)), { method: 'POST' }))).status, 400)
  assert.equal((await unsub.POST(new Request(url(b, tokenA), { method: 'POST' }))).status, 400, 'a token only works for its own account')
  assert.equal((await unsub.POST(new Request(url('nope', tokenA), { method: 'POST' }))).status, 400)
  assert.equal((await pg.query<any>("select count(*)::int n from jj.channels where enabled")).rows[0].n, 2)
  const ok = await unsub.POST(new Request(url(a, tokenA), { method: 'POST' }))
  assert.equal(ok.status, 200)
  assert.equal((await pg.query<any>("select enabled from jj.channels where account_id=$1", [a])).rows[0].enabled, false)
  assert.equal((await pg.query<any>("select enabled from jj.channels where account_id=$1", [b])).rows[0].enabled, true, 'nobody else is affected')
  const c = (await pg.query<any>("select granted, source from jj.consents where account_id=$1 order by id desc limit 1", [a])).rows[0]
  assert.deepEqual([c.granted, c.source], [false, 'unsubscribe-link'])
  // the one-tap button in mail apps posts the form body
  const form = new URLSearchParams({ 'List-Unsubscribe': 'One-Click' })
  assert.equal((await unsub.POST(new Request(url(b, (await pg.query<{ t: string }>('select jj.unsub_token($1) t', [b])).rows[0].t), { method: 'POST', body: form }))).status, 200)
})

test('every alert email carries the link, the list-unsubscribe headers and the postal address', async () => {
  await pg.query("update jj.channels set enabled = true")
  await pg.query("insert into jj.notification_queue (account_id, channel, kind, payload) values ($1,'email','new_job','{\"title\":\"Couch\",\"price_cents\":20000,\"city\":\"Dallas\",\"listing_id\":\"x\"}')", [a])
  const sent: any[] = []
  await drainOnce(db, async (m) => { sent.push(m) }, { site: 'https://site.test', name: 'Junk Junkies', address: '1 Main St, Dallas, TX' })
  assert.equal(sent.length, 1)
  assert.match(sent[0].text, new RegExp(`https://site.test/api/unsubscribe\\?a=${a}&t=${tokenA}`))
  assert.match(sent[0].text, /1 Main St, Dallas, TX/)
  assert.equal(sent[0].headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click')
  assert.match(sent[0].headers['List-Unsubscribe'], /^<https:\/\/site\.test\/api\/unsubscribe\?a=/)
})

test('no script prints the whole settings table (it holds the unsubscribe secret)', async () => {
  const { readdirSync, readFileSync } = await import('node:fs')
  for (const f of readdirSync(new URL('../scripts/', import.meta.url)).filter((n) => n.endsWith('.mjs') || n.endsWith('.ts'))) {
    const src = readFileSync(new URL(`../scripts/${f}`, import.meta.url), 'utf8')
    for (const m of src.matchAll(/from jj\.settings([^'"`]*)/g)) assert.ok(/where/.test(m[1]), `${f} reads every setting: ${m[0]}`)
    assert.ok(!/unsub_secret/.test(src) || /<>\s*'unsub_secret'/.test(src), `${f} must not print unsub_secret`)
  }
})
