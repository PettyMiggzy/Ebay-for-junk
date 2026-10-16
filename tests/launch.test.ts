/** Free launch mode, job alert emails, and signing up as a hauler with email alerts. */
import assert from 'node:assert/strict'
import { before, test } from 'node:test'
import type { Db } from '../api/_lib/db.js'
import { setDb } from '../api/_lib/db.js'
import * as svc from '../api/_lib/service.js'
import * as configRoute from '../api/config.js'
import * as signupRoute from '../api/auth/signup.js'
import { ALERT_CONSENT_TEXT } from '../api/_lib/localauth.js'
import { err, freshDb } from './helpers.js'

let db: Db
let pg: Awaited<ReturnType<typeof freshDb>>['pg']
const ids: Record<string, string> = {}
const acct = async (key: string, o: { tier?: string; role?: string; metro?: string; radius?: number; phone?: string | null } = {}) => {
  const r = await pg.query<{ id: string }>('insert into jj.accounts (email,name,role,tier,metro_id,radius_mi,phone) values ($1,$2,$3,$4,$5,$6,$7) returning id', [`${key}@t.dev`, key, o.role ?? 'hauler', o.tier ?? 'free', o.metro ?? 'dal', o.radius ?? 25, o.phone === undefined ? '2145550100' : o.phone])
  ids[key] = r.rows[0].id
  return ids[key]
}
const free = (on: boolean) => pg.query("update jj.settings set value=$1 where key='launch_free'", [on ? '1' : '0'])
const base = { title: 'Old couch at curb', description: 'Three seat couch, no stairs.', category: 'Furniture', size: 'A few items', access: 'Curbside', metro_id: 'dal', get_it_now_cents: 20000, hours: 48, photos: ['https://e.com/a.jpg'] }
const mk = async (extra: Record<string, unknown> = {}) => {
  await pg.query("update jj.listings set status='expired' where owner_id=$1 and status='open'", [ids.owner])
  const l = (await svc.createListing(db, ids.owner, { ...base, ...extra })) as any
  await pg.query("update jj.listings set early_until = now() - interval '1 minute' where id=$1", [l.id])
  return l.id as string
}
const alerts = async (listing: string) => (await pg.query<{ account_id: string }>("select account_id from jj.notification_queue where kind='new_job' and payload->>'listing_id' = $1", [listing])).rows.map((r) => r.account_id)
const email = (k: string) => pg.query("insert into jj.channels (account_id, channel, address, enabled) values ($1,'email',$2,true) on conflict (account_id, channel) do update set enabled = true", [ids[k], `${k}@t.dev`])

before(async () => {
  ;({ pg, db } = await freshDb())
  setDb(db)
  await acct('owner', { role: 'customer' })
  await acct('freeh'); await acct('freefar', { radius: 100 }); await acct('paid', { tier: 'hauler' }); await acct('pro', { tier: 'pro' }); await acct('crew', { tier: 'crew', metro: 'nyc', radius: 3000 })
})

test('free launch is off by default: a free account cannot bid and has no email alerts', async () => {
  const id = await mk()
  assert.equal(await err(svc.placeBid(db, ids.freeh, id, 15000)), 'subscription_required')
  assert.equal(await err(svc.setChannel(db, ids.freeh, { channel: 'email', enabled: true, address: 'freeh@t.dev', consent_text: 'ok' })), 'channel_not_in_plan')
  const cfg = await (await configRoute.GET(new Request('http://x/api/config'))).json()
  assert.deepEqual(cfg, { launchFree: false, subscriptionsStart: null, billingOpen: false, billingProvider: 'square', contactEmail: null })
})

test('free launch on: everyone bids like a Hauler, email alerts are free, texts stay paid, and there is no early-access wait', async () => {
  await free(true)
  await pg.query("update jj.settings set value='2026-12-01' where key='subscriptions_start'")
  assert.deepEqual(await (await configRoute.GET(new Request('http://x/api/config'))).json(), { launchFree: true, subscriptionsStart: '2026-12-01', billingOpen: false, billingProvider: 'square', contactEmail: null })
  const id = await mk()
  assert.equal(await err(svc.placeBid(db, ids.freeh, id, 15000)), 'NO_ERROR')
  assert.equal(await err(svc.setChannel(db, ids.freeh, { channel: 'email', enabled: true, address: 'freeh@t.dev', consent_text: 'I agree' })), 'NO_ERROR')
  assert.equal(await err(svc.setChannel(db, ids.freeh, { channel: 'sms', enabled: true, address: '2145550123', consent_text: 'I agree' })), 'channel_not_in_plan')
  // the 25 mile Hauler radius applies, so a free account cannot claim 100 miles
  await pg.query("update jj.accounts set metro_id='hou' where id=$1", [ids.freefar])
  assert.equal(await err(svc.placeBid(db, ids.freefar, await mk(), 14000)), 'outside_radius')
  // nobody pays during the free launch, so a 15 minute Pro-only wait would only leave new jobs with no bidders: no early window
  const early = (await svc.createListing(db, ids.owner, base)) as any
  assert.equal(await err(svc.placeBid(db, ids.freeh, early.id, 15000)), 'NO_ERROR')
  // the profile cannot ask for more than the effective radius either
  assert.equal(((await svc.updateMe(db, ids.freeh, { radius_mi: 100 })) as any).radius_mi, 25)
})

test('free launch off again: bidding closes for free accounts, work already won stays', async () => {
  const id = await mk()
  await free(true)
  const b = (await svc.placeBid(db, ids.freeh, id, 15000)) as any
  await svc.acceptBid(db, ids.owner, id, b.id)
  await free(false)
  assert.equal(await err(svc.placeBid(db, ids.freeh, await mk(), 15000)), 'subscription_required')
  assert.equal((await pg.query<any>('select count(*)::int n from jj.awards where listing_id=$1', [id])).rows[0].n, 1)
  assert.equal(((await svc.jobContact(db, ids.owner, id)) as any).name, 'freeh')
})

test('new-job emails go to haulers in the same state and radius who asked for them (phone or not), and nobody else', async () => {
  await free(true)
  await pg.query('delete from jj.notification_queue')
  for (const k of ['freeh', 'paid', 'pro', 'crew', 'freefar']) await email(k)
  await pg.query("update jj.accounts set metro_id='dal', radius_mi=25 where id in ($1,$2)", [ids.freeh, ids.freefar])
  await acct('houston', { metro: 'hou', radius: 25 }); await email('houston')                       // Texas but 225 miles away, radius 25
  await acct('nophone', { phone: null }); await email('nophone')
  await acct('quiet'); await email('quiet'); await pg.query('update jj.accounts set job_alerts=false where id=$1', [ids.quiet])
  await acct('banned'); await email('banned'); await pg.query('update jj.accounts set strikes=3 where id=$1', [ids.banned])
  await acct('cust', { role: 'customer' }); await email('cust')
  await acct('chi', { metro: 'chi' }); await email('chi')                                           // another state
  await acct('noopt'); await acct('canada', { metro: 'tor' }); await email('canada')
  const id = await mk()
  const got = (await alerts(id)).sort()
  const want = ['freeh', 'paid', 'pro', 'crew', 'freefar', 'nophone'].map((k) => ids[k]).sort()
  assert.deepEqual(got, want)                                                                        // Crew from New York gets it too; the rest do not
  assert.equal(got.includes(ids.owner), false)
})

test('job alerts stop at 20 a day per hauler, and respect a withdrawn email channel', async () => {
  await pg.query('delete from jj.notification_queue')
  await acct('busy'); await email('busy')
  for (let i = 0; i < 25; i++) await mk()
  const n = (await pg.query<any>("select count(*)::int n from jj.notification_queue where account_id=$1 and kind='new_job'", [ids.busy])).rows[0].n
  assert.equal(n, 20)
  await pg.query("update jj.channels set enabled=false where account_id=$1", [ids.busy])
  await pg.query('delete from jj.notification_queue')
  await mk()
  assert.equal((await pg.query<any>("select count(*)::int n from jj.notification_queue where account_id=$1", [ids.busy])).rows[0].n, 0)
})

test('signup as a hauler with email alerts: role is kept, consent wording is stored, bad roles are refused', async () => {
  await free(true)
  const post = (b: Record<string, unknown>, ip: string) => signupRoute.POST(new Request('http://site.test/api/auth/signup', { method: 'POST', headers: { 'content-type': 'application/json', host: 'site.test', origin: 'http://site.test', 'x-forwarded-for': ip }, body: JSON.stringify(b) }))
  const ok = await post({ email: 'newhauler@example.com', password: 'a decent long password', name: 'New Hauler', terms: true, role: 'hauler', alerts: true }, '1.2.3.1')
  assert.equal(ok.status, 201)
  assert.equal((await ok.json()).account.role, 'hauler')
  const ch = (await pg.query<any>("select c.enabled, c.address from jj.channels c join jj.accounts a on a.id=c.account_id where a.email='newhauler@example.com' and c.channel='email'")).rows[0]
  assert.equal(ch.enabled, true); assert.equal(ch.address, 'newhauler@example.com')
  assert.equal((await pg.query<any>("select text_snapshot t from jj.consents c join jj.accounts a on a.id=c.account_id where a.email='newhauler@example.com' and c.kind='email'")).rows[0].t, ALERT_CONSENT_TEXT)
  // alerts box not ticked: nothing is switched on
  await post({ email: 'noalerts@example.com', password: 'a decent long password', name: 'No Alerts', terms: true, role: 'hauler' }, '1.2.3.2')
  assert.equal((await pg.query<any>("select count(*)::int n from jj.channels c join jj.accounts a on a.id=c.account_id where a.email='noalerts@example.com'")).rows[0].n, 0)
  for (const [role, ip] of [['admin', '1.2.3.4'], [5, '1.2.3.5'], ["hauler'; --", '1.2.3.6']] as const) {
    const r = await post({ email: `r${ip}@example.com`, password: 'a decent long password', name: 'Bad Role', terms: true, role }, ip)
    assert.equal((await r.json()).error, 'bad_role', String(role))
  }
  // paid-plan mode: ticking the box on a free account does not break signup, it just leaves alerts off
  await free(false)
  const off = await post({ email: 'offmode@example.com', password: 'a decent long password', name: 'Off Mode', terms: true, role: 'hauler', alerts: true }, '1.2.3.7')
  assert.equal(off.status, 201)
  assert.equal((await pg.query<any>("select count(*)::int n from jj.channels c join jj.accounts a on a.id=c.account_id where a.email='offmode@example.com'")).rows[0].n, 0)
})
