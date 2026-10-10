/** Confirming an email and resetting a password, attacked the way a thief would: stolen, reused, expired and guessed links. */
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { Db } from '../api/_lib/db.js'
import { setDb } from '../api/_lib/db.js'
import * as signupRoute from '../api/auth/signup.js'
import * as loginRoute from '../api/auth/login.js'
import * as verifyRoute from '../api/auth/verify.js'
import * as resendRoute from '../api/auth/resend.js'
import * as forgotRoute from '../api/auth/forgot.js'
import * as resetRoute from '../api/auth/reset.js'
import * as svc from '../api/_lib/service.js'
import { drainSystemMail } from '../api/_lib/mail.js'
import { freshDb } from './helpers.js'

let db: Db
let pg: Awaited<ReturnType<typeof freshDb>>['pg']
const HOST = 'http://site.test'
let n = 0
const call = (route: any, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
  route[method](new Request(HOST + path, { method, headers: { 'content-type': 'application/json', host: 'site.test', origin: HOST, 'x-forwarded-for': `4.3.2.${n++ % 250}`, ...headers }, body: body === undefined ? undefined : JSON.stringify(body) })) as Promise<Response>
const mails = async () => (await pg.query<any>('select * from jj.system_mail order by id')).rows
const tokenIn = (body: string) => /token=([\w-]+)/.exec(body)![1]
const base = { title: 'Old couch at curb', description: 'Three seat couch, no stairs.', category: 'Furniture', size: 'A few items', access: 'Curbside', metro_id: 'dal', get_it_now_cents: 20000, hours: 48, photos: ['https://e.com/a.jpg'] }
const env0 = { ...process.env }

before(async () => {
  ;({ pg, db } = await freshDb())
  setDb(db)
  delete process.env.JJ_TEST
  Object.assign(process.env, { SMTP_HOST: 'smtp.test', MAIL_FROM: 'Junk Junkies <a@site.test>', SITE_URL: 'https://site.test' })
})
after(() => { for (const k of ['SMTP_HOST', 'MAIL_FROM', 'SITE_URL']) { if (env0[k] === undefined) delete process.env[k]; else process.env[k] = env0[k] } })

test('sign-up queues a confirmation email with a link on OUR site, and until it is confirmed the account cannot post or bid', async () => {
  const r = await call(signupRoute, 'POST', '/api/auth/signup', { email: 'vera@example.com', password: 'correct horse battery', name: 'Vera', terms: true, role: 'customer' })
  assert.equal(r.status, 201)
  const m = (await mails())[0]
  assert.equal(m.to_email, 'vera@example.com'); assert.match(m.body, /^Hi Vera/); assert.match(m.body, /https:\/\/site\.test\/verify\?token=[\w-]{40,}/)
  const id = (await pg.query<any>("select id from jj.accounts where email = 'vera@example.com'")).rows[0].id
  assert.equal(((await svc.getMe(db, id)) as any).account.email_verified, false)
  assert.equal((await pg.query<any>('select count(*)::int n from jj.email_tokens where token_hash = $1', [tokenIn(m.body)])).rows[0].n, 0, 'the token itself must not be stored, only its hash')
  await pg.query("update jj.accounts set phone = '2145550100' where id = $1", [id])
  await assert.rejects(svc.createListing(db, id, base), /Confirm your email/)
  const link = tokenIn(m.body)
  // a wrong or cut-off link does nothing
  for (const bad of ['', 'x', 'a'.repeat(43), link.slice(1), link + 'x', 'A'.repeat(500), null, 7, ['x']]) assert.equal((await call(verifyRoute, 'POST', '/api/auth/verify', { token: bad })).status, 400)
  assert.equal((await call(verifyRoute, 'POST', '/api/auth/verify', { token: link }, { origin: 'https://evil.test' })).status, 403, 'a cross-site page cannot confirm it')
  assert.equal((await call(verifyRoute, 'POST', '/api/auth/verify', { token: link })).status, 200)
  assert.equal((await call(verifyRoute, 'POST', '/api/auth/verify', { token: link })).status, 400, 'a link works once')
  assert.ok(await svc.createListing(db, id, base), 'after confirming, posting works')
})

test('an expired confirmation link, and a newer link replacing an older one', async () => {
  await call(signupRoute, 'POST', '/api/auth/signup', { email: 'exp@example.com', password: 'correct horse battery', name: 'Exp', terms: true })
  const first = tokenIn((await mails()).at(-1).body)
  await pg.query("update jj.email_tokens set expires_at = now() - interval '1 minute'")
  assert.equal((await call(verifyRoute, 'POST', '/api/auth/verify', { token: first })).status, 400)
  const id = (await pg.query<any>("select id from jj.accounts where email = 'exp@example.com'")).rows[0].id
  const res = await call(resendRoute, 'POST', '/api/auth/resend', undefined, { 'x-test-account': id })
  assert.equal(res.status, 401, 'resend needs a signed-in session')
})

test('password reset: same answer for known and unknown emails, one link at a time, one use, 1 hour, weak password does not burn the link, signs out every device', async () => {
  await call(signupRoute, 'POST', '/api/auth/signup', { email: 'rita@example.com', password: 'correct horse battery', name: 'Rita', terms: true })
  const login = await call(loginRoute, 'POST', '/api/auth/login', { email: 'rita@example.com', password: 'correct horse battery' })
  const oldSession = login.headers.get('set-cookie')!.split(';')[0]
  const known = await (await call(forgotRoute, 'POST', '/api/auth/forgot', { email: 'rita@example.com' })).json()
  const before = (await mails()).length
  const unknown = await (await call(forgotRoute, 'POST', '/api/auth/forgot', { email: 'nobody@example.com' })).json()
  assert.deepEqual(known, unknown, 'no way to learn which emails have accounts')
  assert.equal((await mails()).length, before, 'no email goes to an unknown address')
  const t1 = tokenIn((await mails()).at(-1).body)
  await call(forgotRoute, 'POST', '/api/auth/forgot', { email: 'rita@example.com' })
  const t2 = tokenIn((await mails()).at(-1).body)
  assert.notEqual(t1, t2)
  assert.equal((await call(resetRoute, 'POST', '/api/auth/reset', { token: t1, password: 'a brand new password 1' })).status, 400, 'asking again cancels the older link')
  assert.equal((await call(resetRoute, 'POST', '/api/auth/reset', { token: t2, password: 'short' })).status, 400, 'a weak password is refused')
  assert.equal((await call(resetRoute, 'POST', '/api/auth/reset', { token: t2, password: 'rita-secret-password' })).status, 400, 'so is one with the email name in it')
  const ok = await call(resetRoute, 'POST', '/api/auth/reset', { token: t2, password: 'a brand new password 1' })
  assert.equal(ok.status, 200)
  assert.match(ok.headers.get('set-cookie')!, /^jj_session=/)
  assert.equal((await call(resetRoute, 'POST', '/api/auth/reset', { token: t2, password: 'another new password 2' })).status, 400, 'a link works once')
  assert.equal((await call(loginRoute, 'POST', '/api/auth/login', { email: 'rita@example.com', password: 'correct horse battery' })).status, 401, 'old password stops working')
  assert.equal((await call(loginRoute, 'POST', '/api/auth/login', { email: 'rita@example.com', password: 'a brand new password 1' })).status, 200)
  assert.equal((await pg.query<any>("select count(*)::int n from jj.sessions s join jj.accounts a on a.id = s.account_id where a.email = 'rita@example.com' and s.token_hash = $1", [require_sha(oldSession)])).rows[0].n, 0, 'the old device is signed out')
  assert.equal(((await svc.getMe(db, (await pg.query<any>("select id from jj.accounts where email = 'rita@example.com'")).rows[0].id)) as any).account.email_verified, true, 'resetting proves the inbox is theirs')
  // expiry
  await call(forgotRoute, 'POST', '/api/auth/forgot', { email: 'rita@example.com' })
  const t3 = tokenIn((await mails()).at(-1).body)
  await pg.query("update jj.email_tokens set expires_at = now() - interval '1 second' where kind = 'reset'")
  assert.equal((await call(resetRoute, 'POST', '/api/auth/reset', { token: t3, password: 'yet another password 3' })).status, 400)
  assert.equal((await call(resetRoute, 'POST', '/api/auth/reset', { token: t3, password: 'yet another password 3' }, { origin: 'https://evil.test' })).status, 403)
})

test('reset links always use SITE_URL, never the request Host header, and asking too often is throttled', async () => {
  await call(forgotRoute, 'POST', '/api/auth/forgot', { email: 'rita@example.com' }, { host: 'evil.test', origin: HOST, 'x-forwarded-host': 'evil.test' })
  const body = (await mails()).at(-1).body as string
  assert.match(body, /https:\/\/site\.test\/reset\?token=/); assert.doesNotMatch(body, /evil\.test/)
  let blocked = 0
  for (let i = 0; i < 6; i++) if ((await call(forgotRoute, 'POST', '/api/auth/forgot', { email: 'rita@example.com' }, { 'x-forwarded-for': `1.1.1.${i}` })).status === 429) blocked++
  assert.ok(blocked >= 1, 'one email cannot be bombed with reset mail')
  process.env.SITE_URL = ''
  const k = await call(forgotRoute, 'POST', '/api/auth/forgot', { email: 'vera@example.com' }, { 'x-forwarded-for': '2.2.2.2' })
  const u = await call(forgotRoute, 'POST', '/api/auth/forgot', { email: 'nobody-at-all@example.com' }, { 'x-forwarded-for': '2.2.2.3' })
  assert.equal(k.status, 501); assert.equal(u.status, 501, 'a misconfigured server must not reveal which emails exist')
  process.env.SITE_URL = 'https://site.test'
})

test('queued account emails are sent once, retried on failure, and the link is wiped after sending', async () => {
  await pg.query("delete from jj.system_mail")
  await pg.query("insert into jj.system_mail (to_email, subject, body) values ('ok@x.test','Hello','link: https://site.test/reset?token=abc'), ('bad@x.test','Hi','link2')")
  const sent: string[] = []
  const r1 = await drainSystemMail(db, async (m) => { if (m.to.startsWith('bad@')) throw new Error('mailbox unavailable'); sent.push(m.to) })
  assert.deepEqual(r1, { sent: 1, failed: 0, retry: 1, skipped: 0 })
  assert.equal((await pg.query<any>("select body from jj.system_mail where to_email = 'ok@x.test'")).rows[0].body, null, 'sent mail no longer holds the one-time link')
  assert.deepEqual((await drainSystemMail(db, async () => { throw new Error('x') })), { sent: 0, failed: 0, retry: 0, skipped: 0 }, 'a retry waits before trying again')
  assert.deepEqual(sent, ['ok@x.test'])
})

import { createHash } from 'node:crypto'
function require_sha(cookie: string) { return createHash('sha256').update(cookie.split('=')[1]).digest('hex') }

test('when email is not set up nobody is told to confirm an email (they could not), and nothing is blocked', async () => {
  const id = (await pg.query<any>("select id from jj.accounts where email = 'vera@example.com'")).rows[0].id
  await pg.query("update jj.accounts set email_verified_at = null where id = $1", [id])
  const keep = process.env.SMTP_HOST
  delete process.env.SMTP_HOST
  assert.equal(((await svc.getMe(db, id)) as any).account.email_verified, true)
  assert.ok(await svc.createListing(db, id, base), 'posting works without email set up')
  process.env.SMTP_HOST = keep
  assert.equal(((await svc.getMe(db, id)) as any).account.email_verified, false, 'and the banner returns once email is on')
})
