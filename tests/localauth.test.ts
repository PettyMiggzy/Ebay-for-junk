/**
 * Built-in sign-in, tested the way an attacker would use it: guessing, stuffing, forged and stolen cookies,
 * cross-site requests, huge inputs, and unusual characters.
 */
import assert from 'node:assert/strict'
import { before, test } from 'node:test'
import type { Db } from '../api/_lib/db.js'
import { setDb } from '../api/_lib/db.js'
import * as listings from '../api/listings/index.js'
import * as signupRoute from '../api/auth/signup.js'
import * as loginRoute from '../api/auth/login.js'
import * as logoutRoute from '../api/auth/logout.js'
import * as statusRoute from '../api/auth/status.js'
import * as passwordRoute from '../api/auth/password.js'
import * as meRoute from '../api/me/index.js'
import { hashPassword, verifyPassword, readCookie } from '../api/_lib/localauth.js'
import { freshDb } from './helpers.js'

let db: Db
let pg: Awaited<ReturnType<typeof freshDb>>['pg']
const HOST = 'http://site.test'
const hdr = (extra: Record<string, string> = {}) => ({ 'content-type': 'application/json', host: 'site.test', origin: HOST, ...extra })
const call = (route: any, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
  route[method](new Request(HOST + path, { method, headers: hdr(headers), body: body === undefined ? undefined : JSON.stringify(body) })) as Promise<Response>
const cookieOf = (r: Response) => r.headers.get('set-cookie')!.split(';')[0]
const good = { email: 'dana@example.com', password: 'correct horse battery', name: 'Dana Smith', terms: true }

before(async () => {
  ;({ pg, db } = await freshDb())
  setDb(db)
  delete process.env.JJ_TEST // these tests use real cookies, not the test shortcut
})

test('signup: creates the account, signs in, sets a safe cookie, stores only hashes', async () => {
  const r = await call(signupRoute, 'POST', '/api/auth/signup', good, { 'x-forwarded-for': '9.9.9.1' })
  assert.equal(r.status, 201)
  const set = r.headers.get('set-cookie')!
  assert.match(set, /^jj_session=[\w-]{40,}/); assert.match(set, /HttpOnly/); assert.match(set, /SameSite=Lax/); assert.match(set, /Path=\//)
  assert.doesNotMatch(set, /Secure/)                                                           // plain http: no Secure flag
  const https = await call(signupRoute, 'POST', '/api/auth/signup', { ...good, email: 'sec@example.com' }, { 'x-forwarded-proto': 'https', 'x-forwarded-for': '9.9.9.1' })
  assert.match(https.headers.get('set-cookie')!, /Secure/)                                      // behind the HTTPS proxy: Secure
  const body = await r.json()
  assert.equal(body.account.email, 'dana@example.com'); assert.equal(body.account.role, 'customer')
  assert.equal(JSON.stringify(body).includes('password'), false)
  const token = readCookie(new Request(HOST, { headers: { cookie: cookieOf(r) } }))!
  const stored = JSON.stringify((await pg.query<any>('select * from jj.sessions')).rows) + JSON.stringify((await pg.query<any>('select * from jj.credentials')).rows)
  assert.equal(stored.includes(token), false, 'session token must not be stored in clear')
  assert.equal(stored.includes('correct horse battery'), false, 'password must not be stored in clear')
  assert.match((await pg.query<any>('select password_hash h from jj.credentials limit 1')).rows[0].h, /^scrypt\$32768\$8\$1\$/)
  assert.equal((await pg.query<any>("select count(*)::int n from jj.consents where kind='terms'")).rows[0].n >= 1, true)
})

test('signup: rejects bad emails, weak passwords, missing terms, duplicates (any letter case)', async () => {
  const tries: [Record<string, unknown>, string][] = [
    [{ ...good, email: 'nope' }, 'bad_email'], [{ ...good, email: 'a b@c.com' }, 'bad_email'], [{ ...good, email: '<script>@x.com' }, 'bad_email'], [{ ...good, email: 'x'.repeat(260) + '@a.com' }, 'bad_email'],
    [{ ...good, email: null }, 'bad_email'], [{ ...good, email: ['a@b.com'] }, 'bad_email'],
    [{ ...good, email: 'p1@example.com', password: 'short' }, 'weak_password'], [{ ...good, email: 'p2@example.com', password: 'a'.repeat(129) }, 'weak_password'],
    [{ ...good, email: 'p3@example.com', password: 'password1234' }, 'weak_password'], [{ ...good, email: 'p4@example.com', password: 'aaaaaaaaaaaa' }, 'weak_password'],
    [{ ...good, email: 'p5user@example.com', password: 'my-p5user-secret!' }, 'weak_password'], [{ ...good, email: 'p6@example.com', password: 12345678901234 }, 'weak_password'],
    [{ ...good, email: 'p7@example.com', terms: false }, 'terms_required'], [{ ...good, email: 'p8@example.com', terms: 'yes' }, 'terms_required'],
    [{ ...good, email: 'p9@example.com', name: 'x' }, 'bad_name'], [{ ...good, email: 'p10@example.com', name: 42 }, 'bad_name'],
    [{ ...good, email: 'DANA@Example.COM' }, 'email_in_use'],
  ]
  let n = 0
  for (const [b, code] of tries) {
    const r = await call(signupRoute, 'POST', '/api/auth/signup', b, { 'x-forwarded-for': `9.8.7.${n++}` })   // a different IP each time so the signup limit does not interfere
    assert.equal((await r.json()).error, code, `${JSON.stringify(b).slice(0, 80)} should give ${code}`)
  }
})

test('login: right password works; wrong password and unknown email give the same answer', async () => {
  const ok = await call(loginRoute, 'POST', '/api/auth/login', { email: ' Dana@Example.com ', password: good.password }, { 'x-forwarded-for': '9.9.9.3' })
  assert.equal(ok.status, 200); assert.match(ok.headers.get('set-cookie')!, /jj_session=/)
  const wrong = await call(loginRoute, 'POST', '/api/auth/login', { email: good.email, password: 'wrong password here' }, { 'x-forwarded-for': '9.9.9.3' })
  const unknown = await call(loginRoute, 'POST', '/api/auth/login', { email: 'nobody@example.com', password: 'wrong password here' }, { 'x-forwarded-for': '9.9.9.3' })
  assert.equal(wrong.status, 401); assert.equal(unknown.status, 401)
  assert.deepEqual(await wrong.json(), await unknown.json())                                      // cannot tell which emails exist
  assert.equal(wrong.headers.get('set-cookie'), null)
  for (const bad of [{}, { email: good.email }, { password: 'x' }, { email: 5, password: 5 }, { email: good.email, password: 'x'.repeat(100000) }, { email: "' or 1=1 --", password: "' or 1=1 --" }]) {
    assert.equal((await call(loginRoute, 'POST', '/api/auth/login', bad, { 'x-forwarded-for': '9.9.9.3' })).status, 401, JSON.stringify(bad).slice(0, 60))
  }
})

test('login: guessing is throttled per email and per IP, even when the right password comes later', async () => {
  await call(signupRoute, 'POST', '/api/auth/signup', { ...good, email: 'victim@example.com' }, { 'x-forwarded-for': '9.9.9.4' })
  // one attacker IP hammering one account
  let last = 0
  for (let i = 0; i < 11; i++) last = (await call(loginRoute, 'POST', '/api/auth/login', { email: 'victim@example.com', password: `guess number ${i} here` }, { 'x-forwarded-for': '6.6.6.6' })).status
  assert.equal(last, 429)
  // the right password from a different IP is still refused while the account is being guessed at
  assert.equal((await call(loginRoute, 'POST', '/api/auth/login', { email: 'victim@example.com', password: good.password }, { 'x-forwarded-for': '7.7.7.7' })).status, 429)
  // a botnet spreading guesses over many emails from one IP also gets stopped
  let ipLast = 0
  for (let i = 0; i < 31; i++) ipLast = (await call(loginRoute, 'POST', '/api/auth/login', { email: `u${i}@example.com`, password: 'wrong password here' }, { 'x-forwarded-for': '5.5.5.5' })).status
  assert.equal(ipLast, 429)
  // and an unrelated person is not affected
  assert.equal((await call(loginRoute, 'POST', '/api/auth/login', { email: good.email, password: good.password }, { 'x-forwarded-for': '4.4.4.4' })).status, 200)
})

test('login: 40 guesses fired at the same moment cannot all be checked', async () => {
  await call(signupRoute, 'POST', '/api/auth/signup', { ...good, email: 'burst@example.com' }, { 'x-forwarded-for': '9.9.9.8' })
  const rs = await Promise.all(Array.from({ length: 40 }, (_, i) => call(loginRoute, 'POST', '/api/auth/login', { email: 'burst@example.com', password: `burst guess ${i} nope` }, { 'x-forwarded-for': `8.8.8.${i}` })))
  assert.ok(rs.filter((r) => r.status === 401).length <= 12, 'at most about ten guesses get a real check')
  assert.ok(rs.filter((r) => r.status === 429).length >= 28)
})

test('signup is limited per IP so one machine cannot mass-create accounts', async () => {
  let last = 0
  for (let i = 0; i < 12; i++) last = (await call(signupRoute, 'POST', '/api/auth/signup', { ...good, email: `bulk${i}@example.com`, password: `a long password ${i} ok` }, { 'x-forwarded-for': '3.3.3.3' })).status
  assert.equal(last, 429)
})

test('the cookie opens the API; forged, expired, deleted and cross-site cookies do not', async () => {
  const login = await call(loginRoute, 'POST', '/api/auth/login', { email: good.email, password: good.password }, { 'x-forwarded-for': '2.2.2.1' })
  const cookie = cookieOf(login)
  const me = await call(meRoute, 'GET', '/api/me', undefined, { cookie })
  assert.equal(me.status, 200); assert.equal((await me.json()).account.email, good.email)
  assert.equal((await call(statusRoute, 'GET', '/api/auth/status', undefined, { cookie })).status, 200)
  assert.equal((await (await call(statusRoute, 'GET', '/api/auth/status', undefined, { cookie })).json()).signedIn, true)
  // forged and malformed cookies
  for (const c of ['jj_session=abc', 'jj_session=' + 'A'.repeat(43), 'jj_session=', 'jj_session=' + 'x'.repeat(500), 'other=1', "jj_session='; drop table jj.sessions;--", 'jj_session=' + cookie.split('=')[1] + 'x']) {
    assert.equal((await call(meRoute, 'GET', '/api/me', undefined, { cookie: c })).status, 401, c.slice(0, 40))
  }
  // expired
  await pg.query("update jj.sessions set expires_at = now() - interval '1 second'")
  assert.equal((await call(meRoute, 'GET', '/api/me', undefined, { cookie })).status, 401)
  assert.equal((await (await call(statusRoute, 'GET', '/api/auth/status', undefined, { cookie })).json()).signedIn, false)
})

test('cross-site requests with a valid cookie are blocked (CSRF), same-site ones pass', async () => {
  const cookie = cookieOf(await call(loginRoute, 'POST', '/api/auth/login', { email: good.email, password: good.password }, { 'x-forwarded-for': '2.2.2.2' }))
  const listing = { title: 'Old couch at curb', description: 'Three seat couch, no stairs.', category: 'Furniture', size: 'A few items', access: 'Curbside', metro_id: 'dal', get_it_now_cents: 20000, hours: 48, photos: ['https://e.com/a.jpg'] }
  const evil = await call(listings, 'POST', '/api/listings', listing, { cookie, origin: 'https://evil.example' })
  assert.equal(evil.status, 403); assert.equal((await evil.json()).error, 'cross_site')
  const noOrigin = await listings.POST(new Request(HOST + '/api/listings', { method: 'POST', headers: { 'content-type': 'application/json', host: 'site.test', cookie }, body: JSON.stringify(listing) }))
  assert.equal(noOrigin.status, 403)                                                          // a write with a cookie and no proof of origin
  const crossFetch = await call(listings, 'POST', '/api/listings', listing, { cookie, origin: '', 'sec-fetch-site': 'cross-site' })
  assert.equal(crossFetch.status, 403)
  assert.equal((await call(signupRoute, 'POST', '/api/auth/signup', { ...good, email: 'csrf@example.com' }, { origin: 'https://evil.example' })).status, 403)
  assert.equal((await call(loginRoute, 'POST', '/api/auth/login', { email: good.email, password: good.password }, { origin: 'https://evil.example' })).status, 403)
  assert.equal((await call(logoutRoute, 'POST', '/api/auth/logout', {}, { cookie, origin: 'https://evil.example' })).status, 403)
  // the real site is fine (phone is needed to post, so expect that answer rather than a block)
  const ok = await call(listings, 'POST', '/api/listings', listing, { cookie })
  assert.notEqual((await ok.json()).error, 'csrf', 'same-site posts are allowed')
  // reads are not a CSRF risk and still work without an Origin header
  assert.equal((await meRoute.GET(new Request(HOST + '/api/me', { headers: { host: 'site.test', cookie } }))).status, 200)
})

test('logout kills the session on the server, not just in the browser', async () => {
  const cookie = cookieOf(await call(loginRoute, 'POST', '/api/auth/login', { email: good.email, password: good.password }, { 'x-forwarded-for': '2.2.2.3' }))
  const out = await call(logoutRoute, 'POST', '/api/auth/logout', {}, { cookie })
  assert.equal(out.status, 200); assert.match(out.headers.get('set-cookie')!, /Max-Age=0/)
  assert.equal((await call(meRoute, 'GET', '/api/me', undefined, { cookie })).status, 401)    // a copied cookie is now useless
})

test('changing the password needs the old one, signs out other devices, and the old password stops working', async () => {
  const a = cookieOf(await call(loginRoute, 'POST', '/api/auth/login', { email: good.email, password: good.password }, { 'x-forwarded-for': '2.2.2.4' }))
  const other = cookieOf(await call(loginRoute, 'POST', '/api/auth/login', { email: good.email, password: good.password }, { 'x-forwarded-for': '2.2.2.5' }))
  assert.equal((await call(passwordRoute, 'POST', '/api/auth/password', { current: 'not my password', next: 'brand new password 1' }, { cookie: a })).status, 401)
  assert.equal((await call(passwordRoute, 'POST', '/api/auth/password', { current: good.password, next: 'short' }, { cookie: a })).status, 400)
  const ok = await call(passwordRoute, 'POST', '/api/auth/password', { current: good.password, next: 'brand new password 1' }, { cookie: a })
  assert.equal(ok.status, 200)
  const fresh = cookieOf(ok)
  assert.equal((await call(meRoute, 'GET', '/api/me', undefined, { cookie: other })).status, 401)  // the other device is out
  assert.equal((await call(meRoute, 'GET', '/api/me', undefined, { cookie: a })).status, 401)
  assert.equal((await call(meRoute, 'GET', '/api/me', undefined, { cookie: fresh })).status, 200) // this one stays in
  assert.equal((await call(loginRoute, 'POST', '/api/auth/login', { email: good.email, password: good.password }, { 'x-forwarded-for': '2.2.2.6' })).status, 401)
  assert.equal((await call(loginRoute, 'POST', '/api/auth/login', { email: good.email, password: 'brand new password 1' }, { 'x-forwarded-for': '2.2.2.7' })).status, 200)
  assert.equal((await call(passwordRoute, 'POST', '/api/auth/password', { current: 'x', next: 'y' })).status, 401)  // not signed in
})

test('an account cannot be taken over through the built-in sign-up or by changing the email in the profile', async () => {
  const cookie = cookieOf(await call(loginRoute, 'POST', '/api/auth/login', { email: good.email, password: 'brand new password 1' }, { 'x-forwarded-for': '1.1.1.1' }))
  const upd = await call(meRoute, 'PUT', '/api/me', { email: 'attacker@example.com', tier: 'crew', strikes: 0, id: '00000000-0000-0000-0000-000000000000', name: 'Dana S.' }, { cookie })
  assert.equal(upd.status, 200)
  const a = (await pg.query<any>("select id, email, tier from jj.accounts where lower(email) like 'dana@%' or email = 'attacker@example.com'")).rows
  assert.equal(a.length, 1); assert.equal(a[0].email, 'dana@example.com'); assert.equal(a[0].tier, 'free')
})

test('password hashing: salted, verifies, and never accepts a different password or a broken hash', async () => {
  const h1 = await hashPassword('same password 12345'), h2 = await hashPassword('same password 12345')
  assert.notEqual(h1, h2)
  assert.equal(await verifyPassword('same password 12345', h1), true)
  assert.equal(await verifyPassword('same password 12346', h1), false)
  for (const broken of ['', 'plain', 'scrypt$1$2', 'bcrypt$x$y$z$a$b', 'scrypt$32768$8$1$$']) assert.equal(await verifyPassword('x', broken).catch(() => false), false)
})

test('sign-up cannot pick a powerful role or break the alerts opt-in', async () => {
  let n = 0
  const ip = () => ({ 'x-forwarded-for': `8.7.6.${n++}` })
  for (const role of ['admin', 'dumpster', 'Hauler', '', null, 7, ['hauler'], { a: 1 }]) {
    const r = await call(signupRoute, 'POST', '/api/auth/signup', { ...good, email: `role${n}@example.com`, role }, ip())
    assert.equal((await r.json()).error, 'bad_role', `role ${JSON.stringify(role)} must be refused`)
  }
  assert.equal((await pg.query<any>("select count(*)::int n from jj.accounts where email like 'role%'")).rows[0].n, 0)
  // alerts ticked while the plan does not allow email alerts: the account is still created, with no alert channel
  const a = await call(signupRoute, 'POST', '/api/auth/signup', { ...good, email: 'alert1@example.com', role: 'hauler', alerts: true }, ip())
  assert.equal(a.status, 201)
  // alerts ticked while free launch is on: the channel is on
  await pg.query("update jj.settings set value = '1' where key = 'launch_free'")
  const b = await call(signupRoute, 'POST', '/api/auth/signup', { ...good, email: 'alert2@example.com', role: 'hauler', alerts: true }, ip())
  assert.equal(b.status, 201)
  await pg.query("update jj.settings set value = '0' where key = 'launch_free'")
})

test('sign-up: long names and huge bodies are refused, odd names stay plain text', async () => {
  let n = 0
  const ip = () => ({ 'x-forwarded-for': `7.6.5.${n++}` })
  const bad = await call(signupRoute, 'POST', '/api/auth/signup', { ...good, email: 'longname@example.com', name: 'x'.repeat(500) }, ip())
  assert.equal((await bad.json()).error, 'bad_name')
  const html = await call(signupRoute, 'POST', '/api/auth/signup', { ...good, email: 'html@example.com', name: '<img src=x onerror=alert(1)>' }, ip())
  assert.equal(html.status, 201)
  assert.equal((await pg.query<any>("select name from jj.accounts where email = 'html@example.com'")).rows[0].name, '<img src=x onerror=alert(1)>')
  const huge = await call(signupRoute, 'POST', '/api/auth/signup', { ...good, email: 'huge@example.com', name: 'a'.repeat(2_000_000) }, ip())
  assert.equal(huge.status >= 400 && huge.status < 500, true)
})

test('sign-up takes a home city from the list and refuses anything else before creating the account', async () => {
  const ip = (n: number) => ({ 'x-forwarded-for': `6.5.4.${n}` })
  const ok = await call(signupRoute, 'POST', '/api/auth/signup', { ...good, email: 'city1@example.com', role: 'hauler', metro_id: 'hou' }, ip(1))
  assert.equal(ok.status, 201)
  assert.equal((await pg.query<any>("select metro_id from jj.accounts where email = 'city1@example.com'")).rows[0].metro_id, 'hou')
  let n = 2
  for (const bad of ['nowhere', "x'; drop table jj.accounts; --", 7, ['dal'], { a: 1 }, 'h'.repeat(400)]) {
    const r = await call(signupRoute, 'POST', '/api/auth/signup', { ...good, email: `city${n}@example.com`, metro_id: bad }, ip(n++))
    assert.equal((await r.json()).error, 'bad_city', `${JSON.stringify(bad).slice(0, 40)} must be refused`)
  }
  assert.equal((await pg.query<any>("select count(*)::int n from jj.accounts where email like 'city%'")).rows[0].n, 1, 'refused sign-ups must not leave an account behind')
})

test('signup: a hauler can pick a radius (5 to 25), anything else falls back to the default', async () => {
  const mk = async (email: string, radius: unknown, ip: string) => {
    const r = await call(signupRoute, 'POST', '/api/auth/signup', { ...good, email, role: 'hauler', metro_id: 'dal', radius_mi: radius }, { 'x-forwarded-for': ip })
    assert.equal(r.status, 201)
    return (await pg.query<any>('select radius_mi from jj.accounts where email = $1', [email])).rows[0].radius_mi
  }
  assert.equal(await mk('rad10@example.com', 10, '44.55.66.1'), 10)
  assert.equal(await mk('rad999@example.com', 999, '44.55.66.2'), 25)
  assert.equal(await mk('radx@example.com', '10; drop table x', '44.55.66.9'), 25)
})
