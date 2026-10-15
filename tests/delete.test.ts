/** Deleting an account: anonymized, refused while a job is in progress, needs the password, cannot be used to hurt other people's jobs. */
import assert from 'node:assert/strict'
import { before, test } from 'node:test'
import type { Db } from '../api/_lib/db.js'
import { setDb } from '../api/_lib/db.js'
import * as svc from '../api/_lib/service.js'
import { deleteMyAccount, login } from '../api/_lib/localauth.js'
import * as deleteRoute from '../api/me/delete.js'
import * as signupRoute from '../api/auth/signup.js'
import { err, freshDb } from './helpers.js'

let db: Db
let pg: Awaited<ReturnType<typeof freshDb>>['pg']
const ids: Record<string, string> = {}
const PW = 'a decent long password'
const base = { title: 'Old couch at curb', description: 'Three seat couch, no stairs.', category: 'Furniture', size: 'A few items', access: 'Curbside', metro_id: 'dal', get_it_now_cents: 20000, hours: 48, photos: ['https://e.com/a.jpg'] }
let n = 0
const join = async (k: string, role: string) => {
  const r = await signupRoute.POST(new Request('http://site.test/api/auth/signup', { method: 'POST', headers: { 'content-type': 'application/json', host: 'site.test', origin: 'http://site.test', 'x-forwarded-for': `60.1.1.${++n}` }, body: JSON.stringify({ email: `${k}@example.com`, password: PW, name: `Name ${k}`, terms: true, role, metro_id: 'dal' }) }))
  assert.equal(r.status, 201)
  ids[k] = (await pg.query<any>('select id from jj.accounts where email=$1', [`${k}@example.com`])).rows[0].id
  await pg.query("update jj.accounts set email_verified_at = now(), phone = '2145550100' where id=$1", [ids[k]])
}
const mk = async (owner: string, extra: Record<string, unknown> = {}) => {
  const l = (await svc.createListing(db, ids[owner], { ...base, ...extra })) as any
  await pg.query("update jj.listings set early_until = now() - interval '1 minute' where id=$1", [l.id])
  return l.id as string
}

before(async () => {
  ;({ pg, db } = await freshDb())
  setDb(db)
  await pg.query("update jj.settings set value='1' where key='launch_free'")
  for (const [k, r] of [['cust', 'customer'], ['haul', 'hauler'], ['other', 'customer'], ['solo', 'customer'], ['dump', 'dumpster']] as const) await join(k, r)
})

test('needs the word DELETE and the right password; wrong tries are throttled', async () => {
  assert.equal(await err(deleteMyAccount(db, ids.solo, { password: PW })), 'Type DELETE to confirm.')
  for (const bad of [undefined, '', 'wrong password!', 5, 'x'.repeat(600)]) assert.match(await err(deleteMyAccount(db, ids.solo, { confirm: 'DELETE', password: bad })), /Wrong password/)
  for (let i = 0; i < 12; i++) await err(deleteMyAccount(db, ids.solo, { confirm: 'DELETE', password: 'nope nope nope' }))
  assert.match(await err(deleteMyAccount(db, ids.solo, { confirm: 'DELETE', password: PW })), /Too many attempts/)
  assert.equal((await pg.query<any>('select deleted_at from jj.accounts where id=$1', [ids.solo])).rows[0].deleted_at, null, 'nothing was deleted')
  await pg.query("delete from jj.auth_attempts")
})

test('a customer with an open job and no bids can delete: job cancelled, details gone, cannot sign in again', async () => {
  const open = await mk('solo', { title: 'Soon gone' })
  await pg.query("insert into jj.channels (account_id, channel, address, enabled) values ($1,'email','solo@example.com',true)", [ids.solo])
  await pg.query("insert into jj.saved_searches (account_id, label, q) values ($1,'x','couch')", [ids.solo])
  await deleteMyAccount(db, ids.solo, { confirm: 'DELETE', password: PW })
  const a = (await pg.query<any>('select * from jj.accounts where id=$1', [ids.solo])).rows[0]
  assert.match(a.email, /^deleted\+.*@deleted\.invalid$/); assert.equal(a.name, 'Deleted user'); assert.equal(a.phone, null); assert.ok(a.deleted_at)
  assert.equal((await pg.query<any>('select status from jj.listings where id=$1', [open])).rows[0].status, 'cancelled')
  for (const t of ['credentials', 'sessions', 'channels', 'saved_searches']) assert.equal((await pg.query<any>(`select count(*)::int n from jj.${t} where account_id=$1`, [ids.solo])).rows[0].n, 0, t)
  assert.match(await err(login(db, new Request('http://site.test/api/auth/login', { headers: { 'x-forwarded-for': '60.9.9.9' } }), { email: 'solo@example.com', password: PW })), /Wrong email or password/)
  assert.match(await err(deleteMyAccount(db, ids.solo, { confirm: 'DELETE', password: PW })), /another provider/, 'a second delete does nothing')
})

test('refused while a job is in progress or customers are choosing; allowed once done; other people’s records stay', async () => {
  const j = await mk('cust', { title: 'Hired job' })
  const b = (await svc.placeBid(db, ids.haul, j, 15000)) as any
  assert.match(await err(deleteMyAccount(db, ids.cust, { confirm: 'DELETE', password: PW })), /jobs in progress/, 'open job with a bid')
  await svc.acceptBid(db, ids.cust, j, b.id)
  assert.match(await err(deleteMyAccount(db, ids.cust, { confirm: 'DELETE', password: PW })), /jobs in progress/, 'hired job (customer)')
  assert.match(await err(deleteMyAccount(db, ids.haul, { confirm: 'DELETE', password: PW })), /jobs in progress/, 'hired job (hauler)')
  await svc.jobOutcome(db, ids.cust, j, { action: 'complete', rating: 5, review: 'Great' })
  await deleteMyAccount(db, ids.haul, { confirm: 'DELETE', password: PW })
  const w = (await pg.query<any>('select hauler_id, amount_cents, rating from jj.awards where listing_id=$1', [j])).rows[0]
  assert.equal(w.hauler_id, ids.haul); assert.equal(w.rating, 5, 'the customer’s record of the job stays')
  assert.equal((await pg.query<any>('select name from jj.accounts where id=$1', [ids.haul])).rows[0].name, 'Deleted user')
  await deleteMyAccount(db, ids.cust, { confirm: 'DELETE', password: PW })
  assert.equal((await pg.query<any>('select title from jj.listings where id=$1', [j])).rows[0].title, 'Hired job')
})

test('a live paid plan blocks deletion unless it can be cancelled; dumpster company page disappears', async () => {
  await pg.query("insert into jj.subscriptions (account_id, tier, status, provider, stripe_customer_id, stripe_subscription_id) values ($1,'partner','active','stripe','c','s')", [ids.dump])
  assert.match(await err(deleteMyAccount(db, ids.dump, { confirm: 'DELETE', password: PW })), /Cancel your plan first/)
  await pg.query("update jj.subscriptions set status='canceled' where account_id=$1", [ids.dump])
  await pg.query("insert into jj.dumpster_companies (account_id, company, published, discount_ok, discount_pct, phone, metro_ids) values ($1,'Gone Co',true,true,10,'2145550100','{dal}')", [ids.dump])
  assert.equal(((await svc.listDumpsters(db, {})) as any[]).length, 1)
  await deleteMyAccount(db, ids.dump, { confirm: 'DELETE', password: PW })
  assert.equal(((await svc.listDumpsters(db, {})) as any[]).length, 0)
})

test('the delete route needs a signed-in same-site request', async () => {
  const post = (h: Record<string, string>) => deleteRoute.POST(new Request('http://site.test/api/me/delete', { method: 'POST', headers: { 'content-type': 'application/json', host: 'site.test', ...h }, body: JSON.stringify({ confirm: 'DELETE', password: PW }) }))
  assert.equal((await post({ origin: 'http://site.test' })).status, 401)
  assert.equal((await post({ origin: 'https://evil.example' })).status, 403)
})

test('deleting an account also forgets its phones and auto-bids', async () => {
  await join('pushy', 'hauler')
  await pg.query("insert into jj.push_tokens (account_id, token, platform) values ($1, $2, 'android')", [ids.pushy, 'tok_'.padEnd(40, 'z')])
  await pg.query("update jj.settings set value='1' where key='launch_free'")
  await join('pushcust', 'customer')
  const l = await mk('pushcust')
  await svc.setAutoBid(db, ids.pushy, l, { floor_cents: 15000 })
  await pg.query('select jj.delete_account($1)', [ids.pushy])
  assert.equal((await pg.query<any>('select count(*)::int n from jj.push_tokens where account_id=$1', [ids.pushy])).rows[0].n, 0)
  assert.equal((await pg.query<any>('select count(*)::int n from jj.auto_bids where hauler_id=$1', [ids.pushy])).rows[0].n, 0)
})
