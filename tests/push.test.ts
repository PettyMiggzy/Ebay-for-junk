/** Phone notifications: only phones that said yes, a tap opens a page on our site, dead phones are forgotten, nothing is stuck. */
import assert from 'node:assert/strict'
import { createVerify, generateKeyPairSync } from 'node:crypto'
import { before, test } from 'node:test'
import type { Db } from '../api/_lib/db.js'
import { drainPush, loadServiceAccount, makeFcmSender, pushPath, registerPush, setPushFetch, unregisterPush } from '../api/_lib/push.js'
import * as svc from '../api/_lib/service.js'
import { err, freshDb } from './helpers.js'

let db: Db
let pg: Awaited<ReturnType<typeof freshDb>>['pg']
const ids: Record<string, string> = {}
const ENV = { site: 'https://site.test', name: 'JJ' }
const T = (n: string) => `tok_${n}`.padEnd(30, 'x')
const acct = async (k: string, role = 'customer') => { ids[k] = (await pg.query<{ id: string }>('insert into jj.accounts (email,name,role,tier,metro_id,email_verified_at,phone) values ($1,$2,$3,$4,$5,now(),$6) returning id', [`${k}@t.dev`, k, role, 'free', 'dal', '2145550100'])).rows[0].id }
const queued = async (a: string) => (await pg.query<any>("select kind, channel, status from jj.notification_queue where account_id=$1 order by id", [a])).rows

before(async () => {
  ;({ pg, db } = await freshDb())
  await pg.query("update jj.settings set value='1' where key='launch_free'")
  await acct('cust'); await acct('haul', 'hauler'); await acct('nopush'); await acct('other', 'hauler')
})

test('registering a phone: valid tokens only, same token moves to the new account, at most 5 phones, unregister one or all', async () => {
  for (const bad of [undefined, '', 'short', 'has space ' + 'x'.repeat(30), 'x'.repeat(5000), 5, { a: 1 }]) assert.match(await err(registerPush(db, ids.cust, { token: bad as any, platform: 'android' })), /could not be registered/)
  assert.match(await err(registerPush(db, ids.cust, { token: T('a'), platform: 'windows' })), /could not be registered/)
  await registerPush(db, ids.cust, { token: T('a'), platform: 'android' })
  await registerPush(db, ids.other, { token: T('a'), platform: 'ios' })
  assert.deepEqual((await pg.query<any>("select account_id, platform from jj.push_tokens where token=$1", [T('a')])).rows, [{ account_id: ids.other, platform: 'ios' }], 'one phone belongs to one account')
  for (let i = 0; i < 7; i++) await registerPush(db, ids.cust, { token: T('c' + i), platform: 'android' })
  assert.equal((await pg.query<any>('select count(*)::int n from jj.push_tokens where account_id=$1', [ids.cust])).rows[0].n, 5)
  await unregisterPush(db, ids.cust, { token: T('c6') })
  await unregisterPush(db, ids.cust, { token: T('c5') })
  assert.equal((await pg.query<any>('select count(*)::int n from jj.push_tokens where account_id=$1', [ids.cust])).rows[0].n, 3)
  await unregisterPush(db, ids.cust, {})
  assert.equal((await pg.query<any>('select count(*)::int n from jj.push_tokens where account_id=$1', [ids.cust])).rows[0].n, 0)
  await unregisterPush(db, ids.nopush, { token: T('a') })   // someone else's phone cannot be removed
  assert.equal((await pg.query<any>('select count(*)::int n from jj.push_tokens where token=$1', [T('a')])).rows[0].n, 1)
})

test('a job event queues a phone notification only for people who registered a phone, and the page it opens is on our site', async () => {
  await registerPush(db, ids.cust, { token: T('phone1'), platform: 'android' })
  await registerPush(db, ids.cust, { token: T('phone2'), platform: 'ios' })
  await pg.query('delete from jj.notification_queue')
  const base = { title: 'Old couch at curb', description: 'Three seat couch, no stairs.', category: 'Furniture', size: 'A few items', access: 'Curbside', metro_id: 'dal', get_it_now_cents: 20000, hours: 48, photos: ['https://e.com/a.jpg'] }
  const l = (await svc.createListing(db, ids.cust, base)) as any
  await pg.query("update jj.listings set early_until = now() - interval '1 minute' where id=$1", [l.id])
  await svc.placeBid(db, ids.haul, l.id, 15000)
  assert.deepEqual((await queued(ids.cust)).filter((q) => q.channel === 'push').map((q) => q.kind), ['new_bid'])
  assert.deepEqual((await queued(ids.haul)).filter((q) => q.channel === 'push'), [], 'no phone, no push')
  assert.equal(pushPath('new_bid', { listing_id: l.id }), `/my/${l.id}`)
  assert.equal(pushPath('outbid', { listing_id: l.id }), `/job/${l.id}`)
  for (const bad of ['../../etc/passwd', 'https://evil.test', '<script>', '', undefined]) assert.equal(pushPath('outbid', { listing_id: bad }), '/dashboard')
  assert.equal(pushPath('dumpster_lead', {}), '/dashboard')
})

test('sending: every phone gets it, a gone phone is forgotten, a failing service is retried then given up, nothing is sent twice', async () => {
  const sent: { t: string; title: string; body: string; url: string }[] = []
  const send = async (t: string, m: any) => { sent.push({ t, ...m }); return t === T('phone2') ? ('gone' as const) : ('ok' as const) }
  const r = await drainPush(db, send, ENV)
  assert.equal(r.sent, 2, 'the customer (new bid) and the other hauler in range (new job)')
  const mine = sent.filter((s) => s.t === T('phone1') || s.t === T('phone2'))
  assert.deepEqual(mine.map((s) => s.t).sort(), [T('phone1'), T('phone2')], 'both of the customer’s phones')
  assert.match(mine[0].title, /New bid on Old couch at curb/); assert.match(mine[0].url, /^\/my\/[0-9a-f-]{36}$/); assert.ok(mine[0].body.length <= 140); assert.ok(!mine[0].body.includes('https://'), 'no raw link in the text')
  assert.equal((await pg.query<any>('select count(*)::int n from jj.push_tokens where token=$1', [T('phone2')])).rows[0].n, 0, 'a dead phone is removed')
  const again = await drainPush(db, send, ENV)
  assert.deepEqual(again, { sent: 0, failed: 0, retry: 0, skipped: 0 }, 'already sent')
  await pg.query("insert into jj.notification_queue (account_id, channel, kind, payload) values ($1,'push','outbid','{\"listing_id\":\"00000000-0000-0000-0000-000000000001\",\"title\":\"x\",\"new_low_cents\":1000}')", [ids.cust])
  const bad = async () => { throw new Error('push service said 503') }
  assert.equal((await drainPush(db, bad, ENV)).retry, 1)
  for (let i = 0; i < 2; i++) { await pg.query("update jj.notification_queue set next_try = now() where channel='push' and status='pending'"); await drainPush(db, bad, ENV) }
  assert.equal((await pg.query<any>("select status from jj.notification_queue where kind='outbid' and channel='push'")).rows[0].status, 'failed')
  await pg.query('delete from jj.push_tokens'); await pg.query("insert into jj.notification_queue (account_id, channel, kind, payload) values ($1,'push','won','{\"listing_id\":\"00000000-0000-0000-0000-000000000001\",\"title\":\"x\",\"amount_cents\":1000}')", [ids.cust])
  assert.equal((await drainPush(db, send, ENV)).skipped, 1, 'a person with no phone left is skipped, not retried forever')
})

test('a deleted account gets no push; and the Firebase sign-in is a real RS256 signed token for the right scope', async () => {
  await registerPush(db, ids.other, { token: T('del'), platform: 'android' })
  await pg.query("update jj.accounts set deleted_at = now() where id=$1", [ids.other])
  await pg.query('delete from jj.notification_queue'); await pg.query("select jj._enqueue($1,'won','{\"listing_id\":\"00000000-0000-0000-0000-000000000001\",\"title\":\"x\",\"amount_cents\":1000}'::jsonb)", [ids.other])
  assert.deepEqual((await queued(ids.other)).filter((q) => q.channel === 'push'), [])
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const sa = { project_id: 'proj-1', client_email: 'svc@proj-1.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString() }
  const calls: { url: string; body: string; auth?: string }[] = []
  setPushFetch((async (url: any, init: any) => {
    calls.push({ url: String(url), body: String(init?.body), auth: init?.headers?.authorization })
    return String(url).includes('oauth2.googleapis.com') ? new Response(JSON.stringify({ access_token: 'AT', expires_in: 3600 }), { status: 200 }) : new Response('{}', { status: 200 })
  }) as any)
  const out = await makeFcmSender(sa)('device_token_123456789012345', { title: 'T', body: 'B', url: '/job/x' })
  assert.equal(out, 'ok')
  const form = new URLSearchParams(calls[0].body)
  assert.equal(form.get('grant_type'), 'urn:ietf:params:oauth:grant-type:jwt-bearer')
  const [h, c, s] = form.get('assertion')!.split('.')
  assert.equal(JSON.parse(Buffer.from(h, 'base64url').toString()).alg, 'RS256')
  const claims = JSON.parse(Buffer.from(c, 'base64url').toString())
  assert.equal(claims.iss, sa.client_email); assert.equal(claims.scope, 'https://www.googleapis.com/auth/firebase.messaging'); assert.equal(claims.aud, 'https://oauth2.googleapis.com/token'); assert.ok(claims.exp - claims.iat <= 3600)
  assert.ok(createVerify('RSA-SHA256').update(`${h}.${c}`).verify(publicKey, Buffer.from(s, 'base64url')), 'the signature checks out')
  assert.equal(calls[1].url, 'https://fcm.googleapis.com/v1/projects/proj-1/messages:send'); assert.equal(calls[1].auth, 'Bearer AT')
  assert.deepEqual(JSON.parse(calls[1].body).message, { token: 'device_token_123456789012345', notification: { title: 'T', body: 'B' }, data: { url: '/job/x' } })
  setPushFetch((async (url: any) => (String(url).includes('oauth2') ? new Response(JSON.stringify({ access_token: 'AT', expires_in: 3600 })) : new Response('{}', { status: 404 }))) as any)
  assert.equal(await makeFcmSender(sa)('device_token_123456789012345', { title: 'T', body: 'B', url: '/' }), 'gone')
  assert.equal(loadServiceAccount({ FCM_SERVICE_ACCOUNT: JSON.stringify(sa) } as any)?.project_id, 'proj-1')
  assert.equal(loadServiceAccount({} as any), null); assert.equal(loadServiceAccount({ FCM_SERVICE_ACCOUNT: 'not json' } as any), null)
  setPushFetch(null)
})
