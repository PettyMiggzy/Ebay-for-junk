import { test, before, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { SignJWT, exportJWK, generateKeyPair, createLocalJWKSet, type JWK } from 'jose'
import { setDb } from '../api/_lib/db.js'
import { setJwks, requireAccount } from '../api/_lib/auth.js'
import * as me from '../api/me/index.js'
import * as searches from '../api/me/searches/index.js'
import * as searchOne from '../api/me/searches/[id].js'
import * as watchRoute from '../api/watch/[id].js'
import * as svc from '../api/_lib/service.js'
import { freshDb } from './helpers.js'
import type { PGlite } from '@electric-sql/pglite'
import type { Db } from '../api/_lib/db.js'

const ISS = 'https://login.example.test'
const AUD = 'junk-junkies'
let pg: PGlite, db: Db, priv: CryptoKey, otherPriv: CryptoKey

async function token(over: Record<string, unknown> = {}, opts: { key?: CryptoKey; iss?: string; aud?: string; exp?: string | number; alg?: string } = {}) {
  const jwt = new SignJWT({ email: 'pat@example.com', email_verified: true, name: 'Pat Hauler', ...over })
    .setProtectedHeader({ alg: opts.alg ?? 'RS256', kid: 'k1' })
    .setSubject(String(over.sub ?? 'user_1'))
    .setIssuer(opts.iss ?? ISS).setAudience(opts.aud ?? AUD).setIssuedAt().setExpirationTime(opts.exp ?? '10m')
  return jwt.sign(opts.key ?? priv)
}
const call = (h: (r: Request) => Promise<Response>, method: string, url: string, tok?: string, body?: unknown) =>
  h(new Request(`http://x${url}`, { method, headers: { 'content-type': 'application/json', ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) }))

before(async () => {
  ;({ pg, db } = await freshDb())
  setDb(db)
  const a = await generateKeyPair('RS256', { extractable: true }); const b = await generateKeyPair('RS256')
  priv = a.privateKey; otherPriv = b.privateKey
  const jwk: JWK = { ...(await exportJWK(a.publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' }
  setJwks(createLocalJWKSet({ keys: [jwk] }))
  process.env.AUTH_ISSUER = ISS; process.env.AUTH_AUDIENCE = AUD
  delete process.env.JJ_TEST
})
beforeEach(() => { delete process.env.JJ_TEST })

test('a valid token creates the account once and returns the same id next time', async () => {
  const a = await requireAccount(new Request('http://x', { headers: { authorization: `Bearer ${await token()}` } }), db)
  const b = await requireAccount(new Request('http://x', { headers: { authorization: `Bearer ${await token()}` } }), db)
  assert.equal(a, b)
  const row = (await pg.query<any>("select email,name,role,tier from jj.accounts where auth_id='user_1'")).rows[0] as any
  assert.deepEqual(row, { email: 'pat@example.com', name: 'Pat Hauler', role: 'hauler', tier: 'free' }) // new accounts always start free
  assert.equal((await pg.query<any>("select count(*)::int n from jj.accounts where auth_id='user_1'")).rows[0].n, 1)
})

test('bad tokens are rejected: forged, expired, wrong issuer, wrong audience, none, missing email', async () => {
  const bad = async (t: string) => { try { await requireAccount(new Request('http://x', { headers: { authorization: `Bearer ${t}` } }), db); return 'ACCEPTED' } catch (e) { return (e as any).status + ':' + (e as any).code } }
  assert.equal(await bad(await token({}, { key: otherPriv })), '401:invalid_token')           // signed with someone else's key
  assert.equal(await bad(await token({}, { exp: Math.floor(Date.now() / 1000) - 600 })), '401:invalid_token')
  assert.equal(await bad(await token({}, { iss: 'https://evil.test' })), '401:invalid_token')
  assert.equal(await bad(await token({}, { aud: 'someone-else' })), '401:invalid_token')
  const good = await token()
  const [h, p] = good.split('.')
  assert.equal(await bad(`${h}.${p}.AAAA`), '401:invalid_token')                              // tampered signature
  const none = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url') + '.' + p + '.'
  assert.equal(await bad(none), '401:invalid_token')                                           // alg none attack
  assert.equal(await bad(await token({ email: undefined })), '401:invalid_token')
  assert.equal(await bad(''), '401:unauthorized')
  try { await requireAccount(new Request('http://x'), db) } catch (e) { assert.equal((e as any).status, 401) }
})

test('the x-test-account shortcut does nothing outside tests', async () => {
  const r = await call(me.GET, 'GET', '/api/me') // no header at all
  assert.equal(r.status, 401)
  const sneaky = await me.GET(new Request('http://x/api/me', { headers: { 'x-test-account': '00000000-0000-0000-0000-000000000000' } }))
  assert.equal(sneaky.status, 401)
})

test('an email is only linked to an existing account when the provider says it is verified', async () => {
  await pg.query<any>("insert into jj.accounts (email,name) values ('legacy@example.com','Legacy')")
  const unverified = await requireAccount(new Request('http://x', { headers: { authorization: `Bearer ${await token({ sub: 'u_attacker', email: 'legacy@example.com', email_verified: false })}` } }), db).catch((e) => e.code)
  assert.equal(unverified, 'email_in_use')                                                     // cannot take over by claiming the address
  const ok = await requireAccount(new Request('http://x', { headers: { authorization: `Bearer ${await token({ sub: 'u_real', email: 'legacy@example.com', email_verified: true })}` } }), db)
  assert.equal((await pg.query<any>('select name from jj.accounts where id=$1', [ok])).rows[0].name, 'Legacy')
})

test('GET and PUT /api/me: users can edit themselves but never their plan', async () => {
  const t = await token({ sub: 'u_me', email: 'me@example.com', name: 'Me Myself' })
  let r = await call(me.GET, 'GET', '/api/me', t); assert.equal(r.status, 200)
  const first = await r.json(); assert.equal(first.account.tier, 'free'); assert.equal(first.account.email, 'me@example.com')
  r = await call(me.PUT, 'PUT', '/api/me', t, { name: 'Pat the Hauler', role: 'commercial', metro_id: 'dal', radius_mi: 150, company: 'Ironline', terms_version: 'v1-2026-10', tier: 'crew', email: 'hacker@example.com' })
  assert.equal(r.status, 200); const j = await r.json()
  assert.equal(j.account.name, 'Pat the Hauler'); assert.equal(j.account.role, 'commercial'); assert.equal(j.account.metro_id, 'dal')
  assert.equal(j.account.tier, 'free')                                                        // tier ignored
  assert.equal(j.account.email, 'me@example.com')                                            // email not editable here
  assert.equal(j.account.radius_mi, 10)                                                       // clamped to the free plan's range
  const consents = (await pg.query<any>("select kind from jj.consents where account_id=$1 order by id", [j.account.id])).rows.map((x: any) => x.kind)
  assert.deepEqual(consents, ['terms', 'privacy'])
  await call(me.PUT, 'PUT', '/api/me', t, { terms_version: 'v1-2026-10' })
  assert.equal((await pg.query<any>("select count(*)::int n from jj.consents where account_id=$1", [j.account.id])).rows[0].n, 2) // not duplicated
  assert.equal((await call(me.PUT, 'PUT', '/api/me', t, { role: 'admin' })).status, 400)
  assert.equal((await call(me.PUT, 'PUT', '/api/me', t, { metro_id: 'zzz' })).status, 400)
  assert.equal((await call(me.PUT, 'PUT', '/api/me', t, { name: 'x' })).status, 400)
  assert.equal((await call(me.PUT, 'PUT', '/api/me', t, { role: "customer'; drop table jj.accounts;--" })).status, 400)
  assert.ok((await pg.query<any>('select count(*)::int n from jj.accounts')).rows[0].n >= 3)
})

test('a plan downgrade pulls back radius and alert channels, and logs the withdrawn consent', async () => {
  const id = (await pg.query<any>("select id from jj.accounts where auth_id='u_me'")).rows[0].id as string
  await svc.updateMe(db, id, { metro_id: 'dal', role: 'hauler' })
  await pg.query<any>("select jj.set_tier($1,'crew')", [id])
  await svc.updateMe(db, id, { radius_mi: 140 })
  await svc.setChannel(db, id, { channel: 'sms', enabled: true, address: '2145550123', consent_text: 'I agree to receive texts.' })
  await svc.setChannel(db, id, { channel: 'email', enabled: true, address: 'me@example.com', consent_text: 'I agree to receive emails.' })
  assert.equal((await pg.query<any>('select radius_mi from jj.accounts where id=$1', [id])).rows[0].radius_mi, 140)
  await pg.query<any>("select jj.set_tier($1,'pro')", [id])
  assert.equal((await pg.query<any>('select radius_mi from jj.accounts where id=$1', [id])).rows[0].radius_mi, 100)
  const ch = Object.fromEntries((await pg.query<any>('select channel,enabled from jj.channels where account_id=$1', [id])).rows.map((r: any) => [r.channel, r.enabled]))
  assert.deepEqual(ch, { sms: false, email: true })                                           // text needs Crew, email stays on Pro
  const w = (await pg.query<any>("select kind,granted,source from jj.consents where account_id=$1 and source='plan-change'", [id])).rows
  assert.deepEqual(w, [{ kind: 'sms', granted: false, source: 'plan-change' }])
  await pg.query<any>("select jj.set_tier($1,'free')", [id])
  assert.equal((await pg.query<any>("select enabled from jj.channels where account_id=$1 and channel='email'", [id])).rows[0].enabled, false)
  assert.match(await (async () => { try { await pg.query<any>("select jj.set_tier($1,'platinum')", [id]) } catch (e) { return (e as Error).message } return 'NO_ERROR' })(), /bad_tier/)
})

test('watchlist: add, remove, idempotent, only real listings; saved searches: add, cap at 10, delete only your own', async () => {
  const t = await token({ sub: 'u_w', email: 'w@example.com' })
  const owner = (await pg.query<any>("select id from jj.accounts where auth_id='u_me'")).rows[0].id as string
  await svc.updateMe(db, owner, { phone: '(214) 555-0100' })
  const l = await svc.createListing(db, owner, { title: 'Old couch at curb', description: 'Three seat couch, no stairs.', category: 'Furniture', size: 'A few items', access: 'Curbside', metro_id: 'dal', get_it_now_cents: 15000, hours: 48, photos: ['https://e.com/a.jpg'] })
  assert.equal((await call(watchRoute.PUT, 'PUT', `/api/watch/${l.id}`, t)).status, 200)
  assert.equal((await call(watchRoute.PUT, 'PUT', `/api/watch/${l.id}`, t)).status, 200) // idempotent
  assert.equal((await call(watchRoute.PUT, 'PUT', `/api/watch/11111111-1111-4111-8111-111111111111`, t)).status, 404)
  assert.equal((await call(watchRoute.PUT, 'PUT', `/api/watch/${l.id}`)).status, 401)
  let m = await (await call(me.GET, 'GET', '/api/me', t)).json(); assert.deepEqual(m.watching, [l.id])
  await call(watchRoute.DELETE, 'DELETE', `/api/watch/${l.id}`, t)
  m = await (await call(me.GET, 'GET', '/api/me', t)).json(); assert.deepEqual(m.watching, [])
  const s1 = await (await call(searches.POST, 'POST', '/api/me/searches', t, { label: 'Couches Dallas', q: 'couch', category: 'Furniture', metro_id: 'dal', radius_mi: 25 })).json()
  assert.equal(s1.search.q, 'couch')
  for (let i = 0; i < 9; i++) assert.equal((await call(searches.POST, 'POST', '/api/me/searches', t, { label: 's' + i })).status, 201)
  assert.equal((await call(searches.POST, 'POST', '/api/me/searches', t, { label: 'eleventh' })).status, 409)
  const other = await token({ sub: 'u_other', email: 'o@example.com' })
  await call(searchOne.DELETE, 'DELETE', `/api/me/searches/${s1.search.id}`, other)         // someone else tries to delete it
  assert.equal((await (await call(me.GET, 'GET', '/api/me', t)).json()).searches.length, 10)
  await call(searchOne.DELETE, 'DELETE', `/api/me/searches/${s1.search.id}`, t)
  assert.equal((await (await call(me.GET, 'GET', '/api/me', t)).json()).searches.length, 9)
})
