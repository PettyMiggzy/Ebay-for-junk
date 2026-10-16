/** Fixes from the fourth audit: each one tries the attack that found it. */
import assert from 'node:assert/strict'
import { before, test } from 'node:test'
import type { Db } from '../api/_lib/db.js'
import { setDb } from '../api/_lib/db.js'
import * as svc from '../api/_lib/service.js'
import { clientView } from '../api/_lib/view.js'
import { deleteMyAccount, hashPassword } from '../api/_lib/localauth.js'
import * as acceptRoute from '../api/listings/[id]/accept.js'
import * as listingsRoute from '../api/listings/index.js'
import { err, freshDb } from './helpers.js'

let db: Db
let pg: Awaited<ReturnType<typeof freshDb>>['pg']
const ids: Record<string, string> = {}
const acct = async (k: string, role = 'hauler', tier = 'free', metro = 'dal') => {
  ids[k] = (await pg.query<{ id: string }>("insert into jj.accounts (email,name,role,tier,metro_id,email_verified_at) values ($1,$2,$3,$4,$5,now()) returning id", [`${k}@t.dev`, k, role, tier, metro])).rows[0].id
}
const free = (on: boolean) => pg.query("update jj.settings set value=$1 where key='launch_free'", [on ? '1' : '0'])
const base = { title: 'Old couch at curb', description: 'Three seat couch, no stairs.', category: 'Furniture', size: 'A few items', access: 'Curbside', metro_id: 'dal', get_it_now_cents: 30000, hours: 48, photos: ['https://e.com/a.jpg'] }
const mk = async (owner = 'cust', extra: Record<string, unknown> = {}) => {
  await pg.query("update jj.listings set status='expired' where id in (select id from jj.listings where owner_id=$1 and status='open' order by created_at desc offset 7)", [ids[owner]])
  return ((await svc.createListing(db, ids[owner], { ...base, ...extra })) as any).id as string
}

before(async () => {
  ;({ pg, db } = await freshDb())
  setDb(db)
  await free(true)
  await acct('cust', 'customer'); await acct('h1'); await acct('h2'); await acct('h3')
})

test('a stale price-change request does not follow the job to the next hauler', async () => {
  const id = await mk('cust')
  const b1 = (await svc.placeBid(db, ids.h1, id, 25000)) as any
  await svc.acceptBid(db, ids.cust, id, b1.id)
  await svc.jobOutcome(db, ids.h1, id, { action: 'adjust_request', amount_cents: 29000, note: 'Bigger pile than described' })
  assert.equal((await pg.query<any>('select count(*)::int n from jj.adjustments where listing_id=$1', [id])).rows[0].n, 1)
  await svc.jobOutcome(db, ids.h1, id, { action: 'hauler_cancel' })
  assert.equal((await pg.query<any>('select count(*)::int n from jj.adjustments where listing_id=$1', [id])).rows[0].n, 0, 'the request left with the hauler')
})

test('deleting an account lapses its offers and removes quote requests it sent', async () => {
  await acct('leaver'); await acct('co', 'dumpster')
  const id = await mk('cust')
  await svc.makeOffer(db, ids.leaver, id, { amount_cents: 40000, note: 'x' })
  await pg.query("insert into jj.dumpster_companies (account_id, company, phone, metro_ids, published, discount_ok, discount_pct) values ($1,'Co','2145550101','{dal}',true,true,10)", [ids.co])
  await pg.query("insert into jj.dumpster_sizes (account_id, yards, price_cents, rental_days, included_tons) values ($1,20,35000,7,2)", [ids.co])
  await svc.addDumpsterLead(db, ids.leaver, ids.co, { name: 'Leaver', phone: '2145550199', email: 'l@t.dev', metro_id: 'dal', yards: 20, message: 'hi' })
  await pg.query('select jj.delete_account($1)', [ids.leaver])
  assert.equal((await pg.query<any>("select count(*)::int n from jj.offers where hauler_id=$1 and status='pending'", [ids.leaver])).rows[0].n, 0)
  assert.equal((await pg.query<any>('select count(*)::int n from jj.dumpster_leads where account_id=$1', [ids.leaver])).rows[0].n, 0)
  assert.equal(await err(svc.addDumpsterLead(db, ids.h1, ids.co, { name: 'No city', phone: '2145550198', email: 'n@t.dev', yards: 20 })), 'unknown_city', 'a quote request must name a city the company serves')
})

test('a refused deletion does not cancel the paid plan first', async () => {
  await acct('payer', 'hauler', 'pro')
  const id = await mk('cust')
  const b = (await svc.placeBid(db, ids.payer, id, 25000)) as any
  await svc.acceptBid(db, ids.cust, id, b.id)                                  // hired: a job in progress
  await pg.query("insert into jj.subscriptions (account_id, tier, status, stripe_subscription_id, provider) values ($1,'pro','active','sub_x','square')", [ids.payer])
  await pg.query('insert into jj.credentials (account_id, password_hash) values ($1,$2)', [ids.payer, await hashPassword('a decent long password')])
  assert.match(await err(deleteMyAccount(db, ids.payer, { confirm: 'DELETE', password: 'a decent long password' })), /jobs in progress first/)
  assert.equal((await pg.query<any>("select status from jj.subscriptions where account_id=$1", [ids.payer])).rows[0].status, 'active')
  assert.equal((await pg.query<any>('select tier from jj.accounts where id=$1', [ids.payer])).rows[0].tier, 'pro')
})

test('extra cities beyond what the plan allows stop counting (a downgrade cannot keep them)', async () => {
  await acct('roamer', 'hauler', 'pro')
  await pg.query("insert into jj.service_areas (account_id, metro_id, radius_mi) values ($1,'aus',25), ($1,'hou',25) on conflict do nothing", [ids.roamer])
  const l = (await pg.query<any>("select lat, lng from jj.metros where id='hou'")).rows[0]
  const inArea = async () => (await pg.query<any>('select jj.in_service_area(a, $2, $3) v from jj.accounts a where a.id=$1', [ids.roamer, l.lat, l.lng])).rows[0].v
  await free(false)
  try {
    assert.equal(await inArea(), true, 'Pro allows 10 cities')
    await pg.query("update jj.accounts set tier='hauler' where id=$1", [ids.roamer])            // Hauler allows 3 including home: both extras still count
    assert.equal(await inArea(), true)
    await pg.query("update jj.accounts set tier='free' where id=$1", [ids.roamer])              // Lookie-loo: home city only
    assert.equal(await inArea(), false)
  } finally { await free(true) }
})

test('a job owner\'s name is private except to the hauler who got the job', async () => {
  const id = await mk('cust')
  const b = (await svc.placeBid(db, ids.h2, id, 25000)) as any
  const nameFor = async (me: string | null) => ((await clientView(db, me)) as any).listings.find((x: any) => x.id === id).ownerName
  assert.equal(await nameFor(null), 'Customer')
  assert.equal(await nameFor(ids.h2), 'Customer')
  assert.equal(await nameFor(ids.cust), 'You')
  await svc.acceptBid(db, ids.cust, id, b.id)
  assert.equal(await nameFor(ids.h2), 'cust')
})

test('listing photos on this site must be this person\'s own uploads', async () => {
  const mine = '/uploads/' + 'a1'.repeat(16) + '.jpg'; const theirs = '/uploads/' + 'b2'.repeat(16) + '.jpg'
  await pg.query("insert into jj.uploads (name, account_id, bytes) values ($1,$2,10), ($3,$4,10)", [mine.slice(9), ids.cust, theirs.slice(9), ids.h1])
  const id = await mk('cust', { photos: [theirs, mine, 'https://e.com/ok.jpg', '/uploads/' + 'c3'.repeat(16) + '.jpg'] })
  const row = (await pg.query<any>('select url from jj.listing_photos where listing_id=$1 order by position', [id])).rows.map((r) => r.url)
  assert.deepEqual(row, [mine, 'https://e.com/ok.jpg'])
  assert.equal(await err(mk('cust', { photos: [theirs] })), 'photo_required')
})

test('two auto-bids answering each other send the customer at most 5 new-bid alerts an hour', async () => {
  await pg.query("insert into jj.channels (account_id, channel, address, enabled) values ($1,'email','cust@t.dev',true)", [ids.cust])
  const id = await mk('cust', { get_it_now_cents: 50000 })
  await svc.setAutoBid(db, ids.h1, id, { floor_cents: 20000 })
  await svc.setAutoBid(db, ids.h2, id, { floor_cents: 21000 })
  const bids = (await pg.query<any>('select count(*)::int n from jj.bids where listing_id=$1', [id])).rows[0].n
  const alerts = (await pg.query<any>("select count(*)::int n from jj.notification_queue where account_id=$1 and kind='new_bid' and channel='email' and payload->>'listing_id'=$2", [ids.cust, id])).rows[0].n
  assert.ok(bids > 8, 'the duel really made many bids')
  assert.equal(alerts, 5)
})

test('bad input gets a plain answer, not a server error', async () => {
  const id = await mk('cust')
  // accept with something that is not a bid id
  const r1 = await acceptRoute.POST(new Request(`http://x/api/listings/${id}/accept`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-test-account': ids.cust }, body: JSON.stringify({ bid_id: "x'; drop table jj.bids; --" }) }))
  assert.ok([400, 401].includes(r1.status), String(r1.status))
  // search radius that is not a whole number, or huge
  for (const radius of ['2.5', '1e12', '-5', 'abc']) {
    const r = await listingsRoute.GET(new Request(`http://x/api/listings?metro=dal&radius=${radius}`))
    assert.equal(r.status, 200, radius)
  }
  assert.equal(await err(svc.addSearch(db, ids.h1, { label: 'x', metro_id: 'nowhere' })), 'unknown_city')
  assert.equal(await err(svc.priceGuide(db, ids.cust, id)), 'not_hauler')
})

test('dumpster page still saves after the plan ends when its pictures are unchanged, but new ones need the plan', async () => {
  await acct('co2', 'dumpster')
  const name = 'd4'.repeat(16) + '.jpg'; const name2 = 'e5'.repeat(16) + '.jpg'
  await pg.query('insert into jj.uploads (name, account_id, bytes) values ($1,$3,10), ($2,$3,10)', [name, name2, ids.co2])
  const page = (extra: Record<string, unknown> = {}) => ({ company: 'Co Two', phone: '(214) 555-0101', metro_ids: ['dal'], sizes: [{ yards: 20, price_cents: 35000, rental_days: 7, included_tons: 2 }], published: true, discount_ok: true, ...extra })
  await svc.saveDumpster(db, ids.co2, page({ gallery: ['/uploads/' + name] }))
  await free(false)
  try {
    assert.equal(await err(svc.saveDumpster(db, ids.co2, page({ gallery: ['/uploads/' + name] }))), 'NO_ERROR')
    assert.equal(await err(svc.saveDumpster(db, ids.co2, page({ gallery: ['/uploads/' + name, '/uploads/' + name2] }))), 'gallery_not_in_plan')
  } finally { await free(true) }
})

test('the rating is a true average: lower ratings pull a perfect score down', async () => {
  await acct('rated'); await acct('rc', 'customer')
  const rate = async (stars: number) => {
    const id = await mk('rc')
    const b = (await svc.placeBid(db, ids.rated, id, 25000)) as any
    await svc.acceptBid(db, ids.rc, id, b.id)
    await svc.jobOutcome(db, ids.rc, id, { action: 'complete', rating: stars, review: 'ok' })
  }
  for (let i = 0; i < 12; i++) await rate(5)
  for (let i = 0; i < 12; i++) await rate(4)
  const r = (await pg.query<any>('select rating::float r from jj.hauler_profiles where account_id=$1', [ids.rated])).rows[0].r
  assert.equal(r, 4.5)
})

test('waiting auto-bids answer again when the low bid disappears (the hired hauler drops out)', async () => {
  await acct('ab1'); await acct('ab2'); await acct('ab3'); await acct('abc', 'customer')
  const id = await mk('abc', { get_it_now_cents: 50000, pickup_on: new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10), hours: 72 })
  await svc.placeBid(db, ids.ab2, id, 20000)
  const mine = (await svc.placeBid(db, ids.ab1, id, 19000)) as any
  await pg.query('insert into jj.auto_bids (listing_id, hauler_id, floor_cents) values ($1,$2,19000)', [id, ids.ab3])   // waiting: the next bid would be $185, under its floor
  assert.equal((await pg.query<any>('select count(*)::int n from jj.bids where listing_id=$1 and hauler_id=$2', [id, ids.ab3])).rows[0].n, 0)
  await svc.acceptBid(db, ids.abc, id, mine.id)
  await svc.jobOutcome(db, ids.ab1, id, { action: 'hauler_cancel' })     // the job reopens without ab1's bid
  assert.equal((await pg.query<any>('select count(*)::int n from jj.bids where listing_id=$1 and hauler_id=$2', [id, ids.ab3])).rows[0].n, 1, 'the waiting auto-bid answered')
  assert.equal(((await pg.query<any>('select status from jj.listings where id=$1', [id])).rows[0]).status, 'open')
})

test('a report a moderator closed cannot be filed again to bring the page down a second time', async () => {
  await acct('shady'); await svc.updateHaulerProfile(db, ids.shady, { bio: 'x' })
  const reporters: string[] = []
  for (let i = 0; i < 3; i++) { await acct('rep' + i, 'customer'); reporters.push('rep' + i) }
  await pg.query("update jj.accounts set created_at = now() - interval '3 days'")
  for (const r of reporters) await svc.reportAccount(db, ids[r], 'hauler', ids.shady, { reason: 'scam' })
  assert.equal((await pg.query<any>('select hidden from jj.hauler_profiles where account_id=$1', [ids.shady])).rows[0].hidden, true)
  await pg.query("update jj.hauler_profiles set hidden=false where account_id=$1", [ids.shady])
  await pg.query("update jj.user_reports set status='dismissed' where target_id=$1", [ids.shady])        // the moderator looked and dismissed them
  for (const r of reporters) await svc.reportAccount(db, ids[r], 'hauler', ids.shady, { reason: 'scam' })
  assert.equal((await pg.query<any>('select hidden from jj.hauler_profiles where account_id=$1', [ids.shady])).rows[0].hidden, false, 'the same people cannot re-file')
})

test('blocked haulers get no job alerts for the blocker\'s jobs', async () => {
  await acct('alerted'); await acct('blocker', 'customer')
  await pg.query("insert into jj.channels (account_id, channel, address, enabled) values ($1,'email','alerted@t.dev',true)", [ids.alerted])
  await svc.blockPerson(db, ids.blocker, { account_id: ids.alerted })
  const id = await mk('blocker')
  assert.equal((await pg.query<any>("select count(*)::int n from jj.notification_queue where account_id=$1 and kind='new_job' and payload->>'listing_id'=$2", [ids.alerted, id])).rows[0].n, 0)
})

test('a losing bidder cannot read the winner\'s private review', async () => {
  await acct('win'); await acct('lose'); await acct('wc', 'customer')
  const id = await mk('wc')
  await svc.placeBid(db, ids.lose, id, 28000)
  const b = (await svc.placeBid(db, ids.win, id, 25000)) as any
  await svc.acceptBid(db, ids.wc, id, b.id)
  await svc.jobOutcome(db, ids.wc, id, { action: 'complete', rating: 2, review: 'PRIVATE: arrived late' })
  const seen = async (me: string) => JSON.stringify(((await clientView(db, me)) as any).listings.find((x: any) => x.id === id))
  assert.doesNotMatch(await seen(ids.lose), /PRIVATE/)
  assert.match(await seen(ids.win), /PRIVATE/)
  assert.match(await seen(ids.wc), /PRIVATE/)
})

test('"outbid" alerts are limited to 5 an hour per job, plan names like "constructor" get a plain refusal, and saved-search categories are short', async () => {
  await acct('ob1'); await acct('ob2'); await acct('obc', 'customer')
  await pg.query("insert into jj.channels (account_id, channel, address, enabled) values ($1,'email','ob1@t.dev',true)", [ids.ob1])
  const id = await mk('obc', { get_it_now_cents: 50000 })
  await svc.setAutoBid(db, ids.ob1, id, { floor_cents: 20000 }); await svc.setAutoBid(db, ids.ob2, id, { floor_cents: 21000 })
  assert.ok((await pg.query<any>("select count(*)::int n from jj.notification_queue where account_id=$1 and kind='outbid' and channel='email'", [ids.ob1])).rows[0].n <= 5)
  const { subscribe } = await import('../api/_lib/square.js')
  await pg.query("update jj.settings set value='1' where key='billing_open'")
  for (const bad of ['constructor', '__proto__', 'toString']) assert.match(await err(subscribe(db, ids.ob1, bad, 'cnon:x')), /Choose a plan/)
  await pg.query("update jj.settings set value='0' where key='billing_open'")
  const s = (await svc.addSearch(db, ids.ob1, { label: 'x', category: 'y'.repeat(100000) })) as any
  assert.ok(s.category.length <= 40)
})

test('old sent alerts are cleaned out, and the indexes that keep posting fast exist', async () => {
  await pg.query("insert into jj.notification_queue (account_id, channel, kind, status, created_at) values ($1,'email','new_job','sent', now() - interval '90 days'), ($1,'email','new_job','pending', now() - interval '90 days')", [ids.h1])
  await svc.closeExpired(db)
  const rows = (await pg.query<any>("select status from jj.notification_queue where account_id=$1 and created_at < now() - interval '60 days'", [ids.h1])).rows
  assert.deepEqual(rows.map((r: any) => r.status), ['pending'])
  for (const idx of ['notification_queue_acct_kind_idx', 'listings_owner_idx']) assert.equal((await pg.query<any>("select count(*)::int n from pg_indexes where indexname=$1", [idx])).rows[0].n, 1, idx)
})

test('the 20-a-day job alert limit counts jobs, not channels, and the account page knows which extra cities its plan covers', async () => {
  await acct('multi', 'hauler', 'hauler')
  await pg.query("insert into jj.channels (account_id, channel, address, enabled) values ($1,'email','multi@t.dev',true)", [ids.multi])
  await pg.query("insert into jj.push_tokens (account_id, token, platform) values ($1, $2, 'android')", [ids.multi, 'tok_'.padEnd(40, 'm')])
  await acct('mc', 'customer')
  for (let i = 0; i < 22; i++) await mk('mc')
  const jobs = (await pg.query<any>("select count(distinct payload->>'listing_id')::int n from jj.notification_queue where account_id=$1 and kind='new_job'", [ids.multi])).rows[0].n
  assert.equal(jobs, 20)
  await pg.query("insert into jj.service_areas (account_id, metro_id, radius_mi) values ($1,'aus',25), ($1,'hou',25)", [ids.multi])
  await free(false)
  try {
    await pg.query("update jj.accounts set tier='free' where id=$1", [ids.multi])
    const me = (await svc.getMe(db, ids.multi)) as any
    assert.deepEqual(me.areas.map((a: any) => a.active), [false, false], 'a free account has home city only')
  } finally { await free(true) }
  const me2 = (await svc.getMe(db, ids.multi)) as any
  assert.deepEqual(me2.areas.map((a: any) => a.active), [true, true])
})

test('block list labels, directory roles, deleted posters\' jobs and what hauler_cancel returns', async () => {
  await acct('poster', 'hauler'); await svc.updateHaulerProfile(db, ids.poster, { bio: 'hi' })
  await pg.query("update jj.accounts set name='Dana Realname' where id=$1", [ids.poster])
  await acct('blocker2')
  const l = (await svc.createListing(db, ids.poster, base)) as any
  await svc.blockPerson(db, ids.blocker2, { listing_id: l.id })
  assert.equal(((await svc.listBlocks(db, ids.blocker2)) as any[])[0].name, 'Customer', 'blocked from a job page: always anonymous')
  // a hauler who switched to customer is no longer listed
  assert.ok(((await svc.listHaulers(db, {})) as any[]).some((h) => h.id === ids.poster))
  await pg.query("update jj.accounts set role='customer' where id=$1", [ids.poster])
  assert.ok(!((await svc.listHaulers(db, {})) as any[]).some((h) => h.id === ids.poster))
  // deleting the account blanks the open job's words and photos
  const mine = await mk('poster', { title: 'Pickup at 12 Real Street', description: 'Gate code 4455, ask for Dana' })
  await pg.query('select jj.delete_account($1)', [ids.poster])
  const row = (await pg.query<any>('select title, description, status from jj.listings where id=$1', [mine])).rows[0]
  assert.deepEqual([row.title, row.status], ['Removed job', 'cancelled'])
  assert.doesNotMatch(row.description, /Gate code/)
  assert.equal((await pg.query<any>('select url from jj.listing_photos where listing_id=$1', [mine])).rows[0].url, '/img/favicon-192.png')
})

test('names cannot contain text-direction overrides or zero-width characters', async () => {
  const { plainText } = await import('../api/_lib/http.js')
  assert.equal(plainText('Evil‮man​⁦x'), 'Evilmanx')
})

test('the owner gets an email when something is reported', async () => {
  await acct('reporterX', 'customer'); await acct('targetX', 'hauler'); await svc.updateHaulerProfile(db, ids.targetX, { bio: 'x' })
  process.env.SUPPORT_EMAIL = 'owner@example.com'
  try {
    const id = await mk('cust')
    await svc.reportListing(db, ids.reporterX, id, { reason: 'scam', note: 'looks fake' })
    await svc.reportAccount(db, ids.reporterX, 'hauler', ids.targetX, { reason: 'other' })
    const mails = (await pg.query<any>("select subject, body from jj.system_mail where to_email='owner@example.com' order by id")).rows
    assert.equal(mails.length, 2)
    assert.match(mails[0].body, /looks fake/)
    assert.match(mails[1].subject, /hauler page/)
  } finally { delete process.env.SUPPORT_EMAIL }
})

test('sending the same report again does not email the owner again, and report notes are capped per hour', async () => {
  await acct('flooder', 'customer'); await acct('floodtarget', 'hauler'); await svc.updateHaulerProfile(db, ids.floodtarget, { bio: 'x' })
  process.env.SUPPORT_EMAIL = 'flood-owner@example.com'
  try {
    const id = await mk('cust')
    for (let i = 0; i < 25; i++) await svc.reportListing(db, ids.flooder, id, { reason: 'scam', note: 'again ' + i })
    const n = (await pg.query<any>("select count(*)::int n from jj.system_mail where to_email='flood-owner@example.com'")).rows[0].n
    assert.equal(n, 1, 'one note for one report')
    // many different reports are capped per hour
    for (let i = 0; i < 30; i++) { await acct('fr' + i, 'customer'); await svc.reportListing(db, ids['fr' + i], id, { reason: 'other' }) }
    const m = (await pg.query<any>("select count(*)::int n from jj.system_mail where to_email='flood-owner@example.com'")).rows[0].n
    assert.equal(m, 20)
  } finally { delete process.env.SUPPORT_EMAIL }
})

test('deleting an account leaves no words, photos, mail addresses or quote copies behind', async () => {
  await acct('gone2', 'customer'); await acct('co3', 'dumpster')
  await pg.query("update jj.accounts set email = 'gone2@real.example', name = 'Pat Realname' where id=$1", [ids.gone2])
  await pg.query("insert into jj.system_mail (to_email, subject, body) values ('gone2@real.example','Confirm','link')")
  await pg.query("insert into jj.dumpster_companies (account_id, company, phone, metro_ids, published, discount_ok, discount_pct) values ($1,'Co3','2145550101','{dal}',true,true,10)", [ids.co3])
  await pg.query("insert into jj.dumpster_sizes (account_id, yards, price_cents, rental_days, included_tons) values ($1,20,35000,7,2)", [ids.co3])
  await svc.addDumpsterLead(db, ids.gone2, ids.co3, { name: 'Pat Realname', phone: '2145550177', email: 'gone2@real.example', metro_id: 'dal', yards: 20, message: 'gate code 99' })
  const id = await mk('gone2', { title: 'Pickup at 12 Real Street', description: 'Call Pat on 214 555 0177' })
  await pg.query("update jj.listings set status='expired' where id=$1", [id])
  await pg.query('select jj.delete_account($1)', [ids.gone2])
  const l = (await pg.query<any>('select title, description from jj.listings where id=$1', [id])).rows[0]
  assert.doesNotMatch(JSON.stringify(l), /Real Street|Pat|555/)
  assert.equal((await pg.query<any>("select count(*)::int n from jj.system_mail where to_email='gone2@real.example'")).rows[0].n, 0)
  assert.equal((await pg.query<any>("select count(*)::int n from jj.notification_queue where kind='dumpster_lead' and payload::text like '%Pat Realname%'")).rows[0].n, 0)
})

test('a hauler hired after the pickup day ended cannot be struck for it', async () => {
  await acct('latehaul'); await acct('latecust', 'customer')
  const id = await mk('latecust', { pickup_on: new Date(Date.now() + 86400000).toISOString().slice(0, 10), hours: 48 })
  const b = (await svc.placeBid(db, ids.latehaul, id, 25000)) as any
  await svc.acceptBid(db, ids.latecust, id, b.id)
  // the customer took long to choose: the hire lands after the pickup day, which has now passed
  await pg.query("update jj.listings set pickup_on = current_date - 2 where id=$1", [id])
  await pg.query("update jj.awards set at = now() - interval '1 hour' where listing_id=$1", [id])
  assert.equal(await err(svc.jobOutcome(db, ids.latecust, id, { action: 'no_show' })), 'too_early', 'not struck within hours of a late hire')
  const strikes = async () => (await pg.query<any>('select strikes from jj.accounts where id=$1', [ids.latehaul])).rows[0].strikes
  await svc.jobOutcome(db, ids.latehaul, id, { action: 'hauler_cancel' })
  assert.equal(await strikes(), 0, 'dropping a job that was hired after its day is free')
})

test('the mailing-list export script neutralises formulas hidden behind tabs, carriage returns and vertical tabs', async () => {
  const { readFileSync } = await import('node:fs')
  const src = readFileSync(new URL('../scripts/export-emails.mjs', import.meta.url), 'utf8')
  const esc = new Function(`${src.match(/const esc = [^\n]+/)![0]}; return esc`)() as (v: unknown) => string
  for (const evil of ['=SUM(1)', '+1', '-1', '@x', '\t=HYPERLINK("http://e")', '\r=cmd', '\v+SUM(1)', 'x\r=cmd|calc']) {
    const out = esc(evil)
    assert.ok(!/^[=+\-@\t\r\v\f]/.test(out.replace(/^"/, '')), `${JSON.stringify(evil)} -> ${JSON.stringify(out)}`)
    assert.ok(!/\r/.test(out) || out.startsWith('"'), 'a bare carriage return must be inside quotes')
  }
})

test('an unconfirmed hauler cannot publish a public profile (when email confirmation is on)', async () => {
  await acct('unconf', 'hauler')
  await pg.query("update jj.accounts set email_verified_at = null, auth_id = 'local:xyz' where id=$1", [ids.unconf])
  process.env.SMTP_HOST = 'smtp.test'; process.env.MAIL_FROM = 'a@test'
  try {
    assert.equal(await err(svc.updateHaulerProfile(db, ids.unconf, { bio: 'Call 555-0100 http://scam.example' })), 'Confirm your email address first. We sent you a link when you signed up.')
  } finally { delete process.env.SMTP_HOST; delete process.env.MAIL_FROM }
})

test('sending the same post twice (the first answer was lost) makes one job, not two', async () => {
  await acct('dupcust', 'customer')
  const a = (await svc.createListing(db, ids.dupcust, { ...base, client_token: 'tok-abc12345-def' })) as any
  const b = (await svc.createListing(db, ids.dupcust, { ...base, client_token: 'tok-abc12345-def' })) as any
  assert.equal(a.id, b.id)
  assert.equal((await pg.query<any>('select count(*)::int n from jj.listings where owner_id=$1', [ids.dupcust])).rows[0].n, 1)
  const c = (await svc.createListing(db, ids.dupcust, { ...base, client_token: 'tok-different-1' })) as any
  assert.notEqual(c.id, a.id, 'a new form is a new job')
  await acct('dupother', 'customer')
  const d = (await svc.createListing(db, ids.dupother, { ...base, client_token: 'tok-abc12345-def' })) as any
  assert.notEqual(d.id, a.id, 'tokens are per person')
  const e1 = (await svc.createListing(db, ids.dupcust, { ...base, client_token: 'x' })) as any
  const e2 = (await svc.createListing(db, ids.dupcust, { ...base, client_token: 'x' })) as any
  assert.notEqual(e1.id, e2.id, 'a token that is too short is ignored')
})

test('a taken-down job cannot be hired out or auto-awarded, and a hauler suspended after bidding cannot win', async () => {
  await acct('hidcust', 'customer'); await acct('hidh1'); await acct('hidh2')
  // hidden job with bids
  const l = await mk('hidcust')
  const b = (await svc.placeBid(db, ids.hidh1, l, 25000)) as any
  await pg.query('update jj.listings set hidden = true where id=$1', [l])
  assert.equal(await err(svc.acceptBid(db, ids.hidcust, l, b.id)), 'listing_hidden')
  await pg.query("update jj.listings set ends_at = now() - interval '1 minute' where id=$1", [l])
  await svc.closeExpired(db)
  assert.equal((await pg.query<any>('select status from jj.listings where id=$1', [l])).rows[0].status, 'cancelled')
  assert.equal((await pg.query<any>('select count(*)::int n from jj.awards where listing_id=$1', [l])).rows[0].n, 0)
  // suspended after bidding
  const l2 = await mk('hidcust')
  const b2 = (await svc.placeBid(db, ids.hidh1, l2, 25000)) as any
  await pg.query('update jj.accounts set strikes = 3 where id=$1', [ids.hidh1])
  assert.equal(await err(svc.acceptBid(db, ids.hidcust, l2, b2.id)), 'suspended')
  await svc.placeBid(db, ids.hidh2, l2, 24000).catch(() => undefined)
  await pg.query("update jj.listings set ends_at = now() - interval '1 minute' where id=$1", [l2])
  await svc.closeExpired(db)
  await pg.query("update jj.listings set pick_until = now() - interval '1 minute' where id=$1", [l2])
  await svc.closeExpired(db)
  const win = (await pg.query<any>('select hauler_id from jj.awards where listing_id=$1', [l2])).rows[0]
  assert.ok(!win || win.hauler_id !== ids.hidh1, 'the suspended hauler does not win by default')
})

test('a repeated post token does not hand back a job that was cancelled', async () => {
  await acct('tokcust', 'customer')
  const a = (await svc.createListing(db, ids.tokcust, { ...base, client_token: 'tok-cancel-test-1' })) as any
  await svc.cancelListing(db, ids.tokcust, a.id)
  const b = (await svc.createListing(db, ids.tokcust, { ...base, client_token: 'tok-cancel-test-1' })) as any
  assert.notEqual(b.id, a.id)
  const c = (await svc.createListing(db, ids.tokcust, { ...base, client_token: 'tok-cancel-test-1' })) as any
  assert.equal(c.id, b.id, 'and the new job is what a further retry finds')
})

test('.env.example has no value followed by a comment on the same line (compose would read the comment as the value)', async () => {
  const { readFileSync } = await import('node:fs')
  const lines = readFileSync(new URL('../.env.example', import.meta.url), 'utf8').split('\n')
  for (const l of lines) assert.ok(!/^[A-Z][A-Z0-9_]*=.*\s#/.test(l), `inline comment: ${l}`)
})

test('billing cannot be switched on with Square sandbox keys, and the script says so plainly', async () => {
  const { readFileSync } = await import('node:fs')
  const src = readFileSync(new URL('../scripts/billing.mjs', import.meta.url), 'utf8')
  assert.match(src, /SQUARE_ENV === 'sandbox'/)
  assert.match(src, /process\.exit\(1\)/)
})

test('after a long outage the customer still gets the full choosing window and the hauler is not struck for time that passed while the server was down', async () => {
  await acct('downcust', 'customer'); await acct('downhaul')
  const l = await mk('downcust', { hours: 24 })
  const b = (await svc.placeBid(db, ids.downhaul, l, 25000)) as any
  await pg.query("update jj.listings set created_at = now() - interval '5 days', ends_at = now() - interval '4 days' where id=$1", [l])
  await svc.closeExpired(db)
  const r = (await pg.query<any>('select status, pick_until > now() + interval \'30 minutes\' as full from jj.listings where id=$1', [l])).rows[0]
  assert.equal(r.status, 'choosing', 'not awarded behind the customer\'s back')
  assert.equal(r.full, true, 'the window counts from when the server caught up')
  assert.equal((await pg.query<any>('select count(*)::int n from jj.awards where listing_id=$1', [l])).rows[0].n, 0)
  void b
})

test('audit 21: a hauler is never struck for a cancel their own screen called free (server date is ahead of North America in the evening)', async () => {
  await acct('tzhaul'); await acct('tzcust', 'customer')
  const strikes = async () => (await pg.query<any>('select strikes from jj.accounts where id=$1', [ids.tzhaul])).rows[0].strikes
  const hireFor = async (dayOffset: number) => {
    const id = await mk('tzcust', { pickup_on: new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10), hours: 48 })
    const b = (await svc.placeBid(db, ids.tzhaul, id, 25000)) as any
    await svc.acceptBid(db, ids.tzcust, id, b.id)
    await pg.query('update jj.listings set pickup_on = current_date + $2::int where id=$1', [id, dayOffset])
    await pg.query("update jj.awards set at = now() - interval '3 hours' where listing_id=$1", [id])   // hired a while ago, before the pickup day
    return id
  }
  // offsets are counted from Hawaii's date, the westernmost one served: two days ahead there is two days ahead everywhere
  const hOff = async (n: number) => (await pg.query<any>("select ((now() at time zone 'Pacific/Honolulu')::date - current_date + $1::int) o", [n])).rows[0].o as number
  await svc.jobOutcome(db, ids.tzhaul, await hireFor(await hOff(2)), { action: 'hauler_cancel' })
  assert.equal(await strikes(), 0)
  await svc.jobOutcome(db, ids.tzhaul, await hireFor(await hOff(1)), { action: 'hauler_cancel' })
  assert.equal(await strikes(), 1)
})

test('audit 21: a photo address that is huge is refused, so nobody can make the public job list enormous', async () => {
  await acct('bigcust', 'customer')
  const huge = 'https://e.com/' + 'a'.repeat(240_000) + '.jpg'
  const ok = 'https://e.com/ok.jpg'
  const l = (await svc.createListing(db, ids.bigcust, { ...base, photos: [huge, ok, 'https://e.com/' + 'b'.repeat(600)] })) as any
  const rows = (await pg.query<any>('select url from jj.listing_photos where listing_id=$1', [l.id])).rows
  assert.deepEqual(rows.map((r: any) => r.url), [ok])
  // and the database itself refuses one that gets past the service
  await assert.rejects(pg.query("select jj.create_listing($1,'Couch for hauling','Three seat couch.','Furniture','A few items','Curbside','dal',20000,48,$2::text[])", [ids.bigcust, [huge]]), /bad_photo/)
})

test('audit 22: the screen computes the same lowest-bid floor as the database for every whole-dollar price', async () => {
  const { readFileSync } = await import('node:fs')
  const src = readFileSync(new URL('../src/lib/data.ts', import.meta.url), 'utf8')
  const floorFor = new Function(`${src.match(/export const floorFor = [^\n]+/)![0].replace('export ', '').replace(': number', '')}; return floorFor`)() as (p: number) => number
  const rows = (await pg.query<any>("select p, greatest(2500, round(p * 100 * 0.35 / 500.0)::int * 500) / 100 as f from generate_series(50, 3000) p")).rows
  for (const r of rows) assert.equal(floorFor(Number(r.p)), Number(r.f), `$${r.p}`)
})

test('audit 21: the phone-app plugin object is never returned or awaited bare (it answers "then", so the promise would hang and freeze sign-out), and sign-out never waits long for it', async () => {
  const { readFileSync } = await import('node:fs')
  const push = readFileSync(new URL('../src/lib/push.ts', import.meta.url), 'utf8')
  const fn = push.match(/const plugin = async \(\) => \{[\s\S]*?\n\}\n/)![0]
  assert.match(fn, /return \{\s*checkPermissions:/, 'only a plain wrapper object leaves the function')
  assert.doesNotMatch(push, /=> \(await import\('@capacitor-firebase\/messaging'\)\)\.FirebaseMessaging\s*$/m)
  const store = readFileSync(new URL('../src/lib/store.tsx', import.meta.url), 'utf8')
  assert.match(store, /withLimit\(disablePush\(\), \d+\)\.catch\(\(\) => undefined\)[^\n]*\.then\(\(\) => auth\.logout\(\)\)/, 'logout happens even if the phone never answers')
})

test('audit 24: with more than 150 jobs open across the country, the newest jobs and the hauler\'s own state are still in the view', async () => {
  await pg.query("update jj.listings set status = 'expired' where status = 'open'")
  await acct('vhaul', 'hauler', 'free', 'ind')
  // 160 jobs in Texas that end early, then one fresh Indiana job that ends last
  for (let i = 0; i < 160; i++) {
    await acct(`txc${i}`, 'customer', 'free', 'dal')
    const l = (await svc.createListing(db, ids[`txc${i}`], { ...base, title: `Texas job ${i}`, metro_id: 'dal', hours: 2 })) as any
    void l
  }
  await acct('incust', 'customer', 'free', 'ind')
  const fresh = (await svc.createListing(db, ids.incust, { ...base, title: 'Fresh Indiana job', metro_id: 'ind', hours: 48 })) as any
  const seen = async (me: string | null) => ((await clientView(db, me)) as any).listings.some((x: any) => x.id === fresh.id)
  assert.equal(await seen(ids.vhaul), true, 'the hauler in that state sees it')
  assert.equal(await seen(null), true, 'a visitor sees the newest jobs too')
  assert.equal(((await clientView(db, null)) as any).listings.length <= 300, true, 'the answer stays bounded')
})

test('audit 25: by default a job can only show pictures uploaded to this site, never an address on someone else\'s server (tracking pixel)', async () => {
  await acct('pixcust', 'customer')
  process.env.ALLOW_REMOTE_PHOTOS = ''
  try {
    await assert.rejects(svc.createListing(db, ids.pixcust, { ...base, photos: ['https://tracker.example/p.gif?x=1'] }), /photo|required/i)
  } finally { process.env.ALLOW_REMOTE_PHOTOS = '1' }
})

test('audit 22: every request from the website has a time limit that also works on iOS 15 (no AbortSignal.timeout), so no button can wait forever', async () => {
  const { readFileSync } = await import('node:fs')
  const api = readFileSync(new URL('../src/lib/api.ts', import.meta.url), 'utf8')
  assert.doesNotMatch(api, /AbortSignal\.timeout/)
  assert.match(api, /export function timeLimit/)
  assert.equal((api.match(/signal: tm\.signal/g) ?? []).length, 2, 'normal calls and photo uploads')
  assert.match(readFileSync(new URL('../src/components/ChatWidget.tsx', import.meta.url), 'utf8'), /signal: tm\.signal/)
})

test('audit 27: a hauler cannot hold more than 10 hired jobs, and the fourth free drop in 30 days is a strike (no free harvesting of contact details)', async () => {
  await acct('grab', 'hauler'); await acct('grabcust', 'customer')
  const strikes = async () => (await pg.query<any>('select strikes from jj.accounts where id=$1', [ids.grab])).rows[0].strikes
  const far = new Date(Date.now() + 8 * 86400000).toISOString().slice(0, 10)
  const jobs: string[] = []
  for (let i = 0; i < 10; i++) {
    const id = await mk('grabcust', { pickup_on: far, hours: 48, title: `Grab job ${i}` })
    await svc.buyNow(db, ids.grab, id)
    jobs.push(id)
  }
  const eleventh = await mk('grabcust', { pickup_on: far, hours: 48, title: 'Grab job 11' })
  assert.equal(await err(svc.buyNow(db, ids.grab, eleventh)), 'too_many_jobs')
  assert.equal(await err(svc.placeBid(db, ids.grab, eleventh, 25000)), 'too_many_jobs')
  // free drops: three are free, the fourth within 30 days is a strike
  for (let i = 0; i < 3; i++) await svc.jobOutcome(db, ids.grab, jobs[i], { action: 'hauler_cancel' })
  assert.equal(await strikes(), 0)
  await svc.jobOutcome(db, ids.grab, jobs[3], { action: 'hauler_cancel' })
  assert.equal(await strikes(), 1)
  // and drops older than 30 days do not count against a hauler
  await pg.query("update jj.award_log set at = now() - interval '40 days' where hauler_id = $1", [ids.grab])
  await svc.jobOutcome(db, ids.grab, jobs[4], { action: 'hauler_cancel' })
  assert.equal(await strikes(), 1)
})

test('audit 27: a customer struck by a "customer was not there" report can dispute it; one note to the owner, nothing changes by itself, only the right customer, deletion scrubs the note', async () => {
  process.env.SUPPORT_EMAIL = 'owner@example.com'
  await acct('dishaul', 'hauler'); await acct('discust', 'customer'); await acct('disother', 'customer')
  const id = await mk('discust', { pickup_on: new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10), hours: 48 })
  await svc.buyNow(db, ids.dishaul, id)
  assert.equal(await err(svc.jobOutcome(db, ids.discust, id, { action: 'contest_no_show', note: 'x' })), 'not_contestable', 'nothing to dispute yet')
  await pg.query("update jj.listings set pickup_on = current_date - 3 where id=$1", [id])
  await pg.query("update jj.awards set at = now() - interval '4 days' where listing_id=$1", [id])
  await svc.jobOutcome(db, ids.dishaul, id, { action: 'customer_no_show' })
  const strikes = async () => (await pg.query<any>('select strikes from jj.accounts where id=$1', [ids.discust])).rows[0].strikes
  assert.equal(await strikes(), 1)
  assert.equal(await err(svc.jobOutcome(db, ids.disother, id, { action: 'contest_no_show', note: 'x' })), 'not_owner')
  assert.equal(await err(svc.jobOutcome(db, ids.dishaul, id, { action: 'contest_no_show', note: 'x' })), 'not_owner')
  const before = (await pg.query<any>("select count(*)::int n from jj.system_mail where subject like 'A customer disputes%'")).rows[0].n
  assert.deepEqual(await svc.jobOutcome(db, ids.discust, id, { action: 'contest_no_show', note: 'I was home all day. Call 555-0100' }), { ok: true })
  await svc.jobOutcome(db, ids.discust, id, { action: 'contest_no_show', note: 'again' })
  assert.equal((await pg.query<any>("select count(*)::int n from jj.system_mail where subject like 'A customer disputes%'")).rows[0].n, before + 1, 'the owner is told once')
  assert.equal(await strikes(), 1, 'nothing changes until a person has looked')
  assert.equal((await pg.query<any>('select count(*)::int n from jj.no_show_disputes where listing_id=$1', [id])).rows[0].n, 1)
  await pg.query('update jj.accounts set strikes = 0 where id = $1', [ids.discust])
  await pg.query('select jj.delete_account($1)', [ids.discust])
  assert.equal((await pg.query<any>('select count(*)::int n from jj.no_show_disputes where customer_id=$1', [ids.discust])).rows[0].n, 0, 'the note is gone with the account')
  delete process.env.SUPPORT_EMAIL
})

test('audit 23: a link to a job that fell outside the capped list still opens, because the page asks for it by id (and hidden, closed or blocked jobs still do not)', async () => {
  await pg.query("update jj.listings set status = 'expired' where status = 'open'")
  await acct('wcust', 'customer', 'free', 'dal'); await acct('wblocker', 'hauler', 'free', 'dal')
  const target = (await svc.createListing(db, ids.wcust, { ...base, title: 'Old link job', metro_id: 'dal', hours: 72 })) as any
  for (let i = 0; i < 160; i++) {
    await acct(`wf${i}`, 'customer', 'free', 'dal')
    await svc.createListing(db, ids[`wf${i}`], { ...base, title: `Filler ${i}`, metro_id: 'dal', hours: 2 })
  }
  const has = async (me: string | null, want: string | null) => ((await clientView(db, me, want)) as any).listings.some((x: any) => x.id === target.id)
  assert.equal(await has(null, null), false, 'beyond both caps')
  assert.equal(await has(null, target.id), true, 'asked for by id')
  await pg.query('update jj.listings set hidden = true where id = $1', [target.id])
  assert.equal(await has(null, target.id), false, 'a taken-down job is not served')
  await pg.query('update jj.listings set hidden = false where id = $1', [target.id])
  await pg.query('insert into jj.user_blocks (blocker_id, blocked_id, label) values ($1,$2,$3)', [ids.wblocker, ids.wcust, 'Customer'])
  assert.equal(await has(ids.wblocker, target.id), false, 'a blocked pair never sees each other\'s jobs')
  await pg.query("update jj.listings set status = 'cancelled' where id = $1", [target.id])
  assert.equal(await has(null, target.id), false, 'a closed job is not served')
})

test('audit 28: only jobs still ahead count toward the 10-hired-jobs limit (customers who never tap "done" cannot lock a hauler out), and the hauler is told the real strike answer', async () => {
  await acct('busy', 'hauler'); await acct('busycust', 'customer')
  const ids10: string[] = []
  const far = new Date(Date.now() + 8 * 86400000).toISOString().slice(0, 10)
  for (let i = 0; i < 10; i++) {
    const id = await mk('busycust', { pickup_on: far, hours: 48, title: `Busy job ${i}` })
    await svc.buyNow(db, ids.busy, id)
    ids10.push(id)
  }
  const next = await mk('busycust', { pickup_on: far, hours: 48, title: 'Busy next' })
  assert.equal(await err(svc.buyNow(db, ids.busy, next)), 'too_many_jobs')
  // five of them are long past (pickup 5 days ago, never rated): they no longer hold a slot
  await pg.query("update jj.listings set pickup_on = current_date - 5 where id = any($1::uuid[])", [ids10.slice(0, 5)])
  await svc.buyNow(db, ids.busy, next)
  // the answer to a drop says whether it was a strike
  const r = (await svc.jobOutcome(db, ids.busy, ids10[9], { action: 'hauler_cancel' })) as any
  assert.equal(r.struck, false)
  assert.deepEqual(Object.keys(r.listing).sort(), ['id', 'status'])
})

test('audit 24: bids placed before the hired-jobs limit was reached cannot get around it (customer accept, offer accept, and the default winner)', async () => {
  await acct('early', 'hauler'); await acct('earlycust', 'customer'); await acct('earlyother', 'hauler')
  const far = new Date(Date.now() + 8 * 86400000).toISOString().slice(0, 10)
  const target = await mk('earlycust', { pickup_on: far, hours: 48, title: 'Bid first' })
  const rival = (await svc.placeBid(db, ids.earlyother, target, 29000)) as any   // a higher bid from someone else first
  await svc.placeBid(db, ids.early, target, 28000)
  for (let i = 0; i < 10; i++) {
    const id = await mk('earlycust', { pickup_on: far, hours: 48, title: `Fill ${i}` })
    await svc.buyNow(db, ids.early, id)
  }
  const lowBid = (await pg.query<any>('select id from jj.bids where listing_id=$1 and hauler_id=$2', [target, ids.early])).rows[0].id
  assert.equal(await err(svc.acceptBid(db, ids.earlycust, target, lowBid)), 'hauler_busy')
  // the default winner skips the busy hauler
  await pg.query("update jj.listings set status = 'choosing', pick_until = now() - interval '1 minute' where id = $1", [target])
  await svc.closeExpired(db)
  const w = (await pg.query<any>('select hauler_id from jj.awards where listing_id=$1', [target])).rows[0]
  assert.equal(w.hauler_id, ids.earlyother)
  void rival
  const cfg = (await import('node:fs')).readFileSync(new URL('../src/main.tsx', import.meta.url), 'utf8')
  assert.match(cfg, /typeof c\?\.launchFree !== 'boolean'/, 'an error page or empty answer is not accepted as the launch setting')
})

test('audit 29: banned words are refused on public text (whole words only, owner can add more), stale hired jobs do not block deleting an account, the hired-jobs count takes a per-hauler lock, and the chat asks before sending anything', async () => {
  const { readFileSync } = await import('node:fs')
  const NOPE = 'That text includes words that are not allowed on Junk Junkies. Please reword it.'
  await acct('wordy', 'customer')
  for (const bad of ['Selling cocaine and heroin', 'XXX photos here', 'guns for sale cheap']) {
    assert.equal(await err(svc.createListing(db, ids.wordy, { ...base, title: 'Old couch to haul', description: bad })), NOPE, bad)
  }
  assert.equal(await err(svc.createListing(db, ids.wordy, { ...base, title: 'Cocaine-free couch', description: 'Three seat couch, no stairs. Assessment done.' })), NOPE, 'the word is there even with a hyphen')
  assert.notEqual(await err(svc.createListing(db, ids.wordy, { ...base, title: 'Scunthorpe cabinet', description: 'A methodical, assessed move of a gun safe and a mattress.' })), NOPE, 'ordinary words and "gun safe" are fine')
  process.env.BLOCKED_TERMS = 'banana split, quackery'
  try {
    assert.equal(await err(svc.createListing(db, ids.wordy, { ...base, title: 'Quackery at the curb', description: 'Three seat couch, no stairs.' })), NOPE)
  } finally { delete process.env.BLOCKED_TERMS }
  // stale hired jobs never lock an account in
  await acct('stale', 'hauler'); await acct('stalecust', 'customer')
  const id = await mk('stalecust', { pickup_on: new Date(Date.now() + 8 * 86400000).toISOString().slice(0, 10), hours: 48, title: 'Stale job' })
  await svc.buyNow(db, ids.stale, id)
  assert.equal((await pg.query<any>('select jj.delete_blocked_by_jobs($1) b', [ids.stale])).rows[0].b, true, 'a job still ahead blocks')
  await pg.query("update jj.listings set pickup_on = current_date - 60 where id = $1", [id])
  assert.equal((await pg.query<any>('select jj.delete_blocked_by_jobs($1) b', [ids.stale])).rows[0].b, false, 'a job 60 days past does not')
  assert.equal((await pg.query<any>('select jj.delete_blocked_by_jobs($1) b', [ids.stalecust])).rows[0].b, false)
  const schema = readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf8')
  assert.match(schema.slice(schema.indexOf('function jj._hauler_full')), /^[\s\S]{0,200}language plpgsql[\s\S]{0,120}pg_advisory_xact_lock\(hashtext\('hauler-jobs'\)\)/, 'many parallel requests are counted one after another, under ONE shared lock (per-hauler locks deadlocked)')
  const chat = readFileSync(new URL('../src/components/ChatWidget.tsx', import.meta.url), 'utf8')
  assert.match(chat, /I agree, start chat/)
  assert.match(chat, /\{!agreed \? \(/, 'the message box only appears after the person agreed')
})

test('final audit: every path takes locks in the same order (job row, then the shared hired-jobs lock, then account rows), so deleting an account cannot deadlock with bids', async () => {
  const { readFileSync } = await import('node:fs')
  const schema = readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf8')
  const fn = (name: string) => { const i = schema.indexOf(`function jj.${name}(`); return schema.slice(i, schema.indexOf('end $$;', i)) }
  const lock = "pg_advisory_xact_lock(hashtext('hauler-jobs'))"
  for (const name of ['hauler_cancel', 'report_no_show']) {
    const f = fn(name)
    assert.ok(f.indexOf(lock) > f.indexOf('for update') && f.indexOf(lock) < f.indexOf('_strike'), `${name}: the shared lock comes right after the job row and before any account is touched`)
  }
  const del = fn('delete_account')
  assert.ok(del.indexOf('order by id for update') > -1 && del.indexOf('order by id for update') < del.indexOf(lock) && del.indexOf(lock) < del.indexOf('from jj.accounts where id = p_id and deleted_at is null for update'), 'delete_account: job rows in id order, then the shared lock, then its own account row')
  assert.match(del, /for update skip locked;[^\n]*\n\s*if found then perform jj\._run_autobids\(x\); end if;/, 'it never waits for a job row while holding the shared lock')
})

test('final audit: public display names and service lists are screened too', async () => {
  const NOPE = 'That text includes words that are not allowed on Junk Junkies. Please reword it.'
  await acct('namer', 'hauler')
  assert.equal(await err(svc.updateMe(db, ids.namer, { name: 'Cocaine Express' })), NOPE)
  assert.equal(await err(svc.updateHaulerProfile(db, ids.namer, { bio: 'Fast and fair', services: ['Furniture', 'porn'] })), NOPE)
  assert.notEqual(await err(svc.updateMe(db, ids.namer, { name: 'Pat Q. Hauler' })), NOPE)
})

test('deleting an account also clears the sign-in slowdown rows that hold their email', async () => {
  await acct('slow')
  const email = (await pg.query<any>('select email from jj.accounts where id=$1', [ids.slow])).rows[0].email
  await pg.query("insert into jj.auth_attempts (key) values ($1), ($2), ($3)", [`login-email:${email}`, `forgot-email:${email}`, 'login-email:someone-else@t.dev'])
  await pg.query('select jj.delete_account($1)', [ids.slow])
  const left = (await pg.query<any>("select key from jj.auth_attempts where key like '%-email:%'")).rows.map((r) => r.key)
  assert.ok(!left.some((k: string) => k.endsWith(email)), 'their email is gone from the slowdown list')
  assert.ok(left.includes('login-email:someone-else@t.dev'), 'other people are untouched')
})
