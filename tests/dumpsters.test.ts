/** Dumpster partners on the server: free launch, phone shown only with the 10% discount deal, quote requests, abuse limits. */
import assert from 'node:assert/strict'
import { before, test } from 'node:test'
import type { Db } from '../api/_lib/db.js'
import { setDb } from '../api/_lib/db.js'
import * as svc from '../api/_lib/service.js'
import { render } from '../api/_lib/mail.js'
import { err, freshDb } from './helpers.js'

let db: Db
let pg: Awaited<ReturnType<typeof freshDb>>['pg']
const ids: Record<string, string> = {}
const acct = async (k: string, role: string) => { ids[k] = (await pg.query<{ id: string }>('insert into jj.accounts (email,name,role,tier,metro_id) values ($1,$2,$3,$4,$5) returning id', [`${k}@t.dev`, k, role, 'free', 'dal'])).rows[0].id }
const page = (extra: Record<string, unknown> = {}) => ({
  company: 'Lone Star Roll-Offs', tagline: 'Same day', about: 'Roll-offs', phone: '(214) 555-0101', website: 'example.com', metro_ids: ['dal'],
  sizes: [{ yards: 20, price_cents: 35000, rental_days: 7, included_tons: 2 }], delivery_cents: 0, extra_day_cents: 1500, published: true, discount_ok: true, ...extra,
})
const free = (on: boolean) => pg.query("update jj.settings set value=$1 where key='launch_free'", [on ? '1' : '0'])

before(async () => {
  ;({ pg, db } = await freshDb())
  setDb(db)
  await acct('co', 'dumpster'); await acct('co2', 'dumpster'); await acct('cust', 'customer'); await acct('hauler', 'hauler')
})

test('only dumpster accounts can save a company page, and bad input is refused', async () => {
  assert.equal(await err(svc.saveDumpster(db, ids.cust, page())), 'not_dumpster')
  assert.equal(await err(svc.saveDumpster(db, ids.hauler, page())), 'not_dumpster')
  for (const bad of [page({ company: 'x' }), page({ sizes: [{ yards: 25, price_cents: 35000, rental_days: 7, included_tons: 2 }] }), page({ sizes: [{ yards: 20, price_cents: 1, rental_days: 7, included_tons: 2 }] }),
    page({ sizes: [{ yards: 20, price_cents: 35000, rental_days: 7, included_tons: 2 }, { yards: 20, price_cents: 36000, rental_days: 7, included_tons: 2 }] }), page({ metro_ids: ['nope'] }), page({ phone: '123' }),
    page({ delivery_cents: -5 }), page({ sizes: 'x' }), page({ metro_ids: [] }), page({ sizes: [] })]) {
    assert.notEqual(await err(svc.saveDumpster(db, ids.co, bad as any)), 'NO_ERROR')
  }
  assert.equal((await pg.query<any>('select count(*)::int n from jj.dumpster_companies')).rows[0].n, 0)
})

test('publishing: free during the launch; after it, only with the 10% discount deal', async () => {
  await free(true)
  assert.equal(await err(svc.saveDumpster(db, ids.co, page({ discount_ok: false, discount_pct: 0 }))), 'NO_ERROR')
  await free(false)
  assert.equal(await err(svc.saveDumpster(db, ids.co2, page({ discount_ok: false, discount_pct: 0 }))), 'dumpster_plan_required')
  assert.equal(await err(svc.saveDumpster(db, ids.co2, page({ discount_ok: true, phone: '' }))), 'dumpster_phone_required')
  assert.equal(await err(svc.saveDumpster(db, ids.co2, page({ discount_ok: true }))), 'NO_ERROR')
  await free(true)
})

test('the phone number is public only for companies that agreed to the discount; drafts are hidden', async () => {
  const list = (await svc.listDumpsters(db, {})) as any[]
  const noDisc = list.find((c) => c.id === ids.co), disc = list.find((c) => c.id === ids.co2)
  assert.equal(noDisc.phone, '', 'no discount, no phone'); assert.equal(disc.phone, '2145550101'); assert.equal(disc.discount_ok, true)
  await svc.saveDumpster(db, ids.co2, page({ published: false }))
  assert.equal(((await svc.listDumpsters(db, {})) as any[]).some((c) => c.id === ids.co2), false, 'a draft is not listed')
  assert.equal(await err(svc.getDumpster(db, ids.co2)), 'That company is not listed.')
  await svc.saveDumpster(db, ids.co2, page())
  assert.equal(((await svc.listDumpsters(db, { metro: 'hou' })) as any[]).length, 0)
  assert.equal(((await svc.listDumpsters(db, { yards: 15 })) as any[]).length, 0)
  assert.equal(((await svc.listDumpsters(db, { metro: 'dal', yards: 20 })) as any[]).length, 2)
})

test('quote requests: signed-in people only, valid city and size, a way to reach them, no duplicates or spam, only the company sees them', async () => {
  await pg.query('delete from jj.notification_queue')
  await pg.query("insert into jj.channels (account_id, channel, address, enabled) values ($1,'email','co2@t.dev',true)", [ids.co2])
  const ok = { name: 'Dana', phone: '', email: 'dana@x.com', metro_id: 'dal', yards: 20, message: 'Kitchen remodel' }
  for (const bad of [{ ...ok, name: 'D' }, { ...ok, email: 'a@b.com,c@d.com' }, { ...ok, email: '', phone: '' }, { ...ok, phone: '12', email: '' }, { ...ok, metro_id: 'hou' }, { ...ok, yards: 30 }, { ...ok, needed_by: '2001-01-01' }]) {
    assert.notEqual(await err(svc.addDumpsterLead(db, ids.cust, ids.co2, bad)), 'NO_ERROR', JSON.stringify(bad))
  }
  assert.equal(await err(svc.addDumpsterLead(db, ids.cust, ids.co2, ok)), 'NO_ERROR')
  assert.equal(await err(svc.addDumpsterLead(db, ids.cust, ids.co2, ok)), 'duplicate_request')
  assert.equal(await err(svc.addDumpsterLead(db, ids.co2, ids.co2, ok)), 'own_listing')
  await svc.saveDumpster(db, ids.co2, page({ published: false }))
  assert.equal(await err(svc.addDumpsterLead(db, ids.cust, ids.co2, { ...ok, name: 'Eve' })), 'company_not_found', 'drafts take no requests')
  await svc.saveDumpster(db, ids.co2, page())
  // the company sees its own requests with the contact details; nobody else's list shows them
  const mine = (await svc.myDumpster(db, ids.co2)) as any
  assert.equal(mine.leads.length, 1); assert.equal(mine.leads[0].email, 'dana@x.com'); assert.equal(mine.leads[0].phone, null)
  assert.equal(((await svc.myDumpster(db, ids.co)) as any).leads.length, 0)
  assert.equal(((await svc.myDumpster(db, ids.cust)) as any).company, null)
  // the company is alerted, without the customer's contact details in the email
  const q = (await pg.query<any>("select payload from jj.notification_queue where kind='dumpster_lead'")).rows
  assert.equal(q.length, 1)
  const m = render('dumpster_lead', q[0].payload, { site: 'https://s.test', name: 'JJ' })!
  assert.match(m.subject, /Dana/); assert.doesNotMatch(m.text, /dana@x\.com/)
  // limits are per account: 2 to one company, 5 in all, however the name or email is changed
  for (let i = 0; i < 5; i++) {
    await acct(`c${i}`, 'dumpster'); await svc.saveDumpster(db, ids[`c${i}`], page({ company: `Co ${i}` }))
  }
  await pg.query('delete from jj.dumpster_leads')
  const to = (i: number, n: string) => err(svc.addDumpsterLead(db, ids.cust, ids[`c${i}`], { ...ok, name: n, email: `${n.replace(/ /g, '')}@x.com` }))
  assert.equal(await to(0, 'Name One'), 'NO_ERROR'); assert.equal(await to(0, 'Name Two'), 'NO_ERROR')
  assert.equal(await to(0, 'Name Three'), 'duplicate_request', 'a third request to the same company in a day, whatever the name')
  assert.equal(await to(1, 'Name Four'), 'NO_ERROR'); assert.equal(await to(2, 'Name Five'), 'NO_ERROR'); assert.equal(await to(3, 'Name Six'), 'NO_ERROR')
  assert.equal(await to(4, 'Name Seven'), 'too_many_requests', 'more than 5 a day in all')
})

test('a dumpster company can sign up directly', async () => {
  const signup = (await import('../api/auth/signup.js')).POST
  const r = await signup(new Request('http://site.test/api/auth/signup', { method: 'POST', headers: { 'content-type': 'application/json', host: 'site.test', origin: 'http://site.test', 'x-forwarded-for': '77.1.1.1' }, body: JSON.stringify({ email: 'newco@example.com', password: 'a decent long password', name: 'New Co Rentals', terms: true, role: 'dumpster', metro_id: 'dal' }) }))
  assert.equal(r.status, 201)
  assert.equal((await pg.query<any>("select role from jj.accounts where email='newco@example.com'")).rows[0].role, 'dumpster')
})

test('companies can give more than 10%: 10 to 50 only, shown to everyone, and told to the company in the quote email', async () => {
  await pg.query('delete from jj.dumpster_leads')
  await free(true)
  for (const bad of [1, 5, 9, 51, 100, -10, 'x', 12.5, null]) {
    if (bad === null) continue
    assert.equal(await err(svc.saveDumpster(db, ids.co2, page({ discount_ok: false, discount_pct: bad as any }))), 'bad_dumpster', `pct ${String(bad)} must be refused`)
  }
  await svc.saveDumpster(db, ids.co2, page({ discount_ok: false, discount_pct: 25 }))
  const row = ((await svc.getDumpster(db, ids.co2)) as any)
  assert.equal(row.discount_pct, 25); assert.equal(row.discount_ok, true); assert.equal(row.phone, '2145550101')
  assert.equal(((await svc.listDumpsters(db, {})) as any[])[0].id, ids.co2, 'the biggest discount is listed first')
  await pg.query('delete from jj.notification_queue')
  await svc.addDumpsterLead(db, ids.cust, ids.co2, { name: 'Zed Customer', phone: '', email: 'zed@x.com', metro_id: 'dal', yards: 20, message: '' })
  const q = (await pg.query<any>("select payload from jj.notification_queue where kind='dumpster_lead'")).rows[0]
  assert.match(render('dumpster_lead', q.payload, { site: 'https://s.test', name: 'JJ' })!.text, /25% off/)
  await svc.saveDumpster(db, ids.co2, page({ discount_ok: false, discount_pct: 0 }))
  assert.equal(((await svc.getDumpster(db, ids.co2)) as any).phone, '', 'no discount, no phone')
})

test('a company picture must be a file that this account uploaded; anything else is refused', async () => {
  await pg.query("insert into jj.uploads (name, account_id, bytes) values ('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.jpg', $1, 10)", [ids.co2])
  assert.equal(await err(svc.saveDumpster(db, ids.co2, page({ photo_url: '/uploads/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.jpg' }))), 'NO_ERROR')
  assert.equal(((await svc.getDumpster(db, ids.co2)) as any).photo_url, '/uploads/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.jpg')
  for (const bad of ['https://tracker.example/pixel.png', '/uploads/../../etc/passwd', '/uploads/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.jpg', 'javascript:alert(1)']) {
    assert.equal(await err(svc.saveDumpster(db, ids.co2, page({ photo_url: bad }))), 'bad_photo', bad)
  }
  assert.equal(await err(svc.saveDumpster(db, ids.co, page({ photo_url: '/uploads/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.jpg' }))), 'bad_photo', "someone else's upload")
  await svc.saveDumpster(db, ids.co2, page({ photo_url: null }))
  assert.equal(((await svc.getDumpster(db, ids.co2)) as any).photo_url, null)
})

test('after the free launch: companies still get quote emails, hidden or struck-off companies take no requests, unconfirmed accounts cannot publish, bad flags are refused', async () => {
  await free(false)
  await pg.query('delete from jj.dumpster_leads')
  await acct('late', 'dumpster')
  await pg.query("update jj.accounts set email_verified_at = now()")
  assert.equal(await err(svc.setChannel(db, ids.late, { channel: 'email', enabled: true, address: 'late@t.dev', consent_text: 'I agree' })), 'NO_ERROR', 'email stays allowed for dumpster companies')
  assert.equal(await err(svc.setChannel(db, ids.late, { channel: 'sms', enabled: true, address: '2145550123', consent_text: 'I agree' })), 'channel_not_in_plan')
  assert.notEqual(await err(svc.saveDumpster(db, ids.late, page({ published: 'maybe' as any, discount_pct: 10 }))), 'NO_ERROR')
  assert.equal(await err(svc.saveDumpster(db, ids.late, page({ discount_pct: 10 }))), 'NO_ERROR')
  assert.equal(await err(svc.addDumpsterLead(db, ids.cust, ids.late, { name: 'Dana', email: 'd@x.com', metro_id: 'dal', yards: 20 })), 'NO_ERROR')
  await pg.query('update jj.accounts set strikes = 3 where id = $1', [ids.late])
  assert.equal(await err(svc.addDumpsterLead(db, ids.cust, ids.late, { name: 'Eve', email: 'e@x.com', metro_id: 'dal', yards: 20 })), 'company_not_found', 'struck off')
  await pg.query('update jj.accounts set strikes = 0 where id = $1', [ids.late])
  await pg.query("update jj.accounts set email_verified_at = null where id = $1", [ids.late])
  await pg.query("update jj.settings set value='1' where key='launch_free'")
})

test('company gallery: up to 3 of the company\'s own uploads, kept when a request sends no list, hidden from visitors without the paid plan', async () => {
  const up = async (k: string, n: number) => { const name = n.toString(16).padStart(32, '0') + '.jpg'; await pg.query('insert into jj.uploads (name, account_id, bytes) values ($1,$2,10)', [name, ids[k]]); return '/uploads/' + name }
  const a = await up('co', 901); const b = await up('co', 902); const c = await up('co', 903); const d = await up('co', 904); const theirs = await up('co2', 905)
  await free(true)
  assert.deepEqual(((await svc.saveDumpster(db, ids.co, page({ gallery: [a, b, a] }))) as any).company.gallery, [a, b])
  assert.deepEqual(((await svc.saveDumpster(db, ids.co, page())) as any).company.gallery, [a, b], 'a request without a list leaves the pictures alone')
  assert.equal(await err(svc.saveDumpster(db, ids.co, page({ gallery: [a, b, c, d] }))), 'too_many_gallery')
  assert.equal(await err(svc.saveDumpster(db, ids.co, page({ gallery: [a, theirs] }))), 'bad_photo')
  for (const bad of ['https://evil.example/x.jpg', "/uploads/x'; --", 5, null, [a], { a: 1 }]) assert.notEqual(await err(svc.saveDumpster(db, ids.co, page({ gallery: [bad] as any }))), 'NO_ERROR', String(bad))
  assert.notEqual(await err(svc.saveDumpster(db, ids.co, page({ gallery: 'nope' as any }))), 'NO_ERROR')
  assert.deepEqual(((await svc.getDumpster(db, ids.co)) as any).gallery, [a, b])
  // paid-plan mode: not on the partner plan, the extra pictures stay hidden and cannot be added
  await free(false)
  try {
    await pg.query('update jj.dumpster_companies set discount_ok = true, discount_pct = 10 where account_id = $1', [ids.co])
    assert.deepEqual(((await svc.getDumpster(db, ids.co)) as any).gallery, [])
    assert.equal(await err(svc.saveDumpster(db, ids.co, page({ gallery: [a] }))), 'NO_ERROR', 'saving the pictures already there still works')
    assert.equal(await err(svc.saveDumpster(db, ids.co, page({ gallery: [a, c] }))), 'gallery_not_in_plan', 'a new picture needs the plan')
    assert.equal(await err(svc.saveDumpster(db, ids.co, page({ gallery: [] }))), 'NO_ERROR', 'clearing is always allowed')
  } finally { await free(true) }
})

test('audit 23: a quote "needed by" of the customer\'s own today is accepted all evening (server date can already be tomorrow)', async () => {
  const q = async (k: string, dayOffset: number) => {
    const id = (await pg.query<{ id: string }>("insert into jj.accounts (email,name,role,tier,metro_id,email_verified_at) values ($1,$2,'customer','free','dal',now()) returning id", [`${k}@t.dev`, k])).rows[0].id
    const d = new Date(); d.setUTCDate(d.getUTCDate() + dayOffset)
    return err(svc.addDumpsterLead(db, id, ids.co2, { name: 'Dana', phone: '', email: `${k}@x.com`, metro_id: 'dal', yards: 20, message: 'Kitchen remodel', needed_by: d.toISOString().slice(0, 10) }))
  }
  await svc.saveDumpster(db, ids.co2, page({ published: true }))
  assert.equal(await q('needa', -1), 'NO_ERROR')
  assert.equal(await q('needb', -2), 'bad_date')
})
