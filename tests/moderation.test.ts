/** Reporting hauler profiles and dumpster pages, and blocking people (store rules for user-made content). */
import assert from 'node:assert/strict'
import { before, test } from 'node:test'
import type { Db } from '../api/_lib/db.js'
import { setDb } from '../api/_lib/db.js'
import * as svc from '../api/_lib/service.js'
import { clientView } from '../api/_lib/view.js'
import * as blocksRoute from '../api/me/blocks/index.js'
import * as haulerReport from '../api/haulers/[id]/report.js'
import { err, freshDb } from './helpers.js'

let db: Db
let pg: Awaited<ReturnType<typeof freshDb>>['pg']
const ids: Record<string, string> = {}
const acct = async (k: string, role = 'hauler', age = '2 days') => {
  ids[k] = (await pg.query<{ id: string }>(`insert into jj.accounts (email,name,role,tier,metro_id,email_verified_at,created_at) values ($1,$2,$3,'free','dal',now(), now() - $4::interval) returning id`, [`${k}@t.dev`, k, role, age])).rows[0].id
}
const base = { title: 'Old couch at curb', description: 'Three seat couch, no stairs.', category: 'Furniture', size: 'A few items', access: 'Curbside', metro_id: 'dal', get_it_now_cents: 30000, hours: 48, photos: ['https://e.com/a.jpg'] }
const dirIds = async () => ((await svc.listHaulers(db, {})) as any[]).map((h) => h.id)

before(async () => {
  ;({ pg, db } = await freshDb())
  setDb(db)
  await pg.query("update jj.settings set value='1' where key='launch_free'")
  await acct('target'); await acct('other'); await acct('cust', 'customer'); await acct('cust2', 'customer'); await acct('co', 'dumpster')
  for (const k of ['r1', 'r2', 'r3', 'r4']) await acct(k, 'customer')
  await acct('newbie', 'customer', '1 hour'); await acct('third'); await acct('unverified', 'customer')
  await pg.query('update jj.accounts set email_verified_at = null where id = $1', [ids.unverified])
  await svc.updateHaulerProfile(db, ids.target, { bio: 'x' }); await svc.updateHaulerProfile(db, ids.other, { bio: 'y' })
  await pg.query("insert into jj.dumpster_companies (account_id, company, phone, metro_ids, published, discount_ok, discount_pct) values ($1,'Co','2145550101','{dal}',true,true,10)", [ids.co])
  await pg.query("insert into jj.dumpster_sizes (account_id, yards, price_cents, rental_days, included_tons) values ($1,20,35000,7,2)", [ids.co])
})

test('reporting a profile: valid reasons and real targets only, not yourself, ten a day', async () => {
  assert.equal(await err(svc.reportAccount(db, ids.r1, 'hauler', ids.target, { reason: 'bogus' })), 'bad_reason')
  assert.equal(await err(svc.reportAccount(db, ids.r1, 'hauler' as any, '00000000-0000-4000-8000-000000000000', { reason: 'scam' })), 'target_not_found')
  assert.equal(await err(svc.reportAccount(db, ids.r1, 'hauler', ids.cust, { reason: 'scam' })), 'target_not_found', 'a customer has no public profile')
  assert.equal(await err(svc.reportAccount(db, ids.target, 'hauler', ids.target, { reason: 'scam' })), 'cannot_target_self')
  assert.equal(await err(svc.reportAccount(db, ids.r1, 'admin' as any, ids.target, { reason: 'scam' })), 'bad_kind')
  assert.equal(await err(svc.reportAccount(db, ids.r1, 'hauler', ids.target, { reason: 'wrong_info', note: "x'; drop table jj.accounts; --" })), 'NO_ERROR')
  assert.equal(await err(svc.reportAccount(db, ids.r1, 'hauler', ids.target, { reason: 'wrong_info' })), 'NO_ERROR', 'the same person reporting twice only updates their report')
  assert.equal((await pg.query<any>('select count(*)::int n from jj.user_reports where reporter_id=$1', [ids.r1])).rows[0].n, 1)
  for (let i = 0; i < 9; i++) { await acct('t' + i); await svc.updateHaulerProfile(db, ids['t' + i], { bio: 'z' }); await svc.reportAccount(db, ids.r2, 'hauler', ids['t' + i], { reason: 'other' }) }
  await svc.reportAccount(db, ids.r2, 'hauler', ids.other, { reason: 'other' })
  assert.equal(await err(svc.reportAccount(db, ids.r2, 'hauler', ids.target, { reason: 'other' })), 'too_many_reports')
})

test('three scam/prohibited reports from established accounts hide a hauler profile; brand-new accounts cannot do it', async () => {
  await svc.reportAccount(db, ids.newbie, 'hauler', ids.other, { reason: 'scam' })
  await svc.reportAccount(db, ids.r3, 'hauler', ids.target, { reason: 'scam' })
  await svc.reportAccount(db, ids.r4, 'hauler', ids.target, { reason: 'prohibited' })
  assert.ok((await dirIds()).includes(ids.target), 'two real reports are not enough')
  await svc.reportAccount(db, ids.r1, 'hauler', ids.target, { reason: 'scam' })
  assert.ok(!(await dirIds()).includes(ids.target), 'three take it down')
  assert.ok((await dirIds()).includes(ids.other), 'a new account\'s report does not count')
  await svc.reportAccount(db, ids.unverified, 'hauler', ids.other, { reason: 'scam' })
  assert.ok((await dirIds()).includes(ids.other), 'an unverified account\'s report does not count either')
  await pg.query('update jj.hauler_profiles set hidden=false where account_id=$1', [ids.target])
  assert.ok((await dirIds()).includes(ids.target), 'a moderator can put it back')
})

test('three reports hide a dumpster page', async () => {
  for (const k of ['r1', 'r3', 'r4']) await svc.reportAccount(db, ids[k], 'dumpster', ids.co, { reason: 'scam' })
  assert.equal(((await svc.listDumpsters(db, {})) as any[]).some((d) => d.id === ids.co), false)
  await pg.query('update jj.dumpster_companies set hidden=false where account_id=$1', [ids.co])
  assert.equal(((await svc.listDumpsters(db, {})) as any[]).some((d) => d.id === ids.co), true)
})

test('blocking: nobody can bid across a block in either direction, bids are withdrawn, the job disappears from the blocker\'s list', async () => {
  await pg.query("update jj.accounts set email_verified_at=now()")
  const l = (await svc.createListing(db, ids.cust, base)) as any
  const l2 = (await svc.createListing(db, ids.cust2, base)) as any
  await svc.placeBid(db, ids.other, l.id, 26000)
  await svc.placeBid(db, ids.target, l.id, 25000)                                       // the lowest bid
  await svc.blockPerson(db, ids.cust, { account_id: ids.target })
  assert.equal((await pg.query<any>('select count(*)::int n from jj.bids where listing_id=$1', [l.id])).rows[0].n, 2, 'bids stay: blocking is not a way to withdraw them')
  assert.equal(await err(svc.cancelListing(db, ids.cust, l.id)), 'listing_has_bids')
  assert.equal(await err(svc.placeBid(db, ids.target, l.id, 20000)), 'user_blocked')
  assert.equal(await err(svc.buyNow(db, ids.target, (await svc.createListing(db, ids.cust, base) as any).id)), 'user_blocked')
  assert.equal(await err(svc.setAutoBid(db, ids.target, l.id, { floor_cents: 15000 })), 'user_blocked')
  assert.equal(await err(svc.placeBid(db, ids.target, l2.id, 25000)), 'NO_ERROR', 'other customers are not affected')
  // a hauler blocking a customer: that customer's jobs disappear from the hauler's list; a bid already made stays (it is a commitment)
  await svc.placeBid(db, ids.other, l2.id, 24000)
  const seen = async (k: string) => ((await clientView(db, ids[k])) as any).listings.map((x: any) => x.id)
  assert.ok((await seen('third')).includes(l2.id))
  await svc.blockPerson(db, ids.third, { listing_id: l2.id })
  assert.ok(!(await seen('third')).includes(l2.id), 'the job is gone from the blocker\'s list')
  assert.equal(await err(svc.placeBid(db, ids.third, l2.id, 20000)), 'user_blocked')
  await svc.blockPerson(db, ids.other, { listing_id: l2.id })
  assert.equal((await pg.query<any>('select count(*)::int n from jj.bids where listing_id=$1 and hauler_id=$2', [l2.id, ids.other])).rows[0].n, 1, 'a hauler cannot withdraw a bid by blocking')
  assert.equal(await err(svc.cancelListing(db, ids.cust2, l2.id)), 'listing_has_bids')
  assert.ok((await seen('target')).includes(l2.id), 'unblocked people still see it')
  const l3 = (await svc.createListing(db, ids.cust, base)) as any
  assert.ok(!(await seen('target')).includes(l3.id), 'the blocked hauler no longer sees the blocker\'s new jobs')
  // the blocked hauler's bid cannot win by default: the next bid wins when the customer does not choose
  await pg.query("update jj.listings set ends_at = now() - interval '1 minute' where id=$1", [l.id])
  await svc.closeExpired(db)
  await pg.query("update jj.listings set pick_until = now() - interval '1 minute' where id=$1", [l.id])
  await svc.closeExpired(db)
  assert.equal((await pg.query<any>('select hauler_id from jj.awards where listing_id=$1', [l.id])).rows[0].hauler_id, ids.other)
  // list and undo
  const mine = (await svc.listBlocks(db, ids.cust)) as any[]
  assert.equal(mine.length, 1)
  assert.equal(mine[0].name, 'target', 'a hauler with a public profile shows by name')
  assert.notEqual(mine[0].id, ids.target, 'the list never hands out the other person\'s account id')
  await svc.unblockPerson(db, ids.cust, mine[0].id)
  assert.equal(await err(svc.placeBid(db, ids.target, (await svc.createListing(db, ids.cust, base) as any).id, 20000)), 'NO_ERROR')
})

test('block rules: not yourself, real people only, nobody else can undo it', async () => {
  assert.equal(await err(svc.blockPerson(db, ids.cust, { account_id: ids.cust })), 'cannot_target_self')
  assert.equal(await err(svc.blockPerson(db, ids.cust, { account_id: '00000000-0000-4000-8000-000000000000' })), 'target_not_found')
  assert.equal(await err(svc.blockPerson(db, ids.cust, { account_id: 'nope' })), 'That person or page was not found.')
  assert.equal(await err(svc.blockPerson(db, ids.cust, {})), 'That person or page was not found.')
  await svc.blockPerson(db, ids.cust, { account_id: ids.other })
  const theirs = (await svc.listBlocks(db, ids.cust)) as any[]
  await svc.unblockPerson(db, ids.cust2, theirs[0].id)                                    // somebody else's block id does nothing
  assert.equal(((await svc.listBlocks(db, ids.cust)) as any[]).length, 1)
})

test('routes need a signed-in user', async () => {
  assert.equal((await blocksRoute.GET(new Request('http://x/api/me/blocks'))).status, 401)
  assert.equal((await blocksRoute.POST(new Request('http://x/api/me/blocks', { method: 'POST', body: '{}' }))).status, 401)
  assert.equal((await haulerReport.POST(new Request(`http://x/api/haulers/${ids.target}/report`, { method: 'POST', body: '{"reason":"scam"}' }))).status, 401)
})

test('blocking a customer from a job does not leak their name, and their jobs cannot be handed to a hauler who blocked them', async () => {
  await acct('secretcust', 'customer'); await pg.query("update jj.accounts set name='Margaret Hendricks' where id=$1", [ids.secretcust])
  await acct('blk'); await acct('blkc', 'customer')
  const l = (await svc.createListing(db, ids.secretcust, base)) as any
  await svc.blockPerson(db, ids.blk, { listing_id: l.id })
  const list = (await svc.listBlocks(db, ids.blk)) as any[]
  assert.equal(JSON.stringify(list).includes('Margaret'), false)
  assert.equal(JSON.stringify(list).includes(ids.secretcust), false)
  assert.equal(list[0].name, 'Customer')
  // a bid or offer the hauler made before blocking cannot be accepted or win by default
  const l2 = (await svc.createListing(db, ids.secretcust, base)) as any
  const b = (await svc.placeBid(db, ids.target, l2.id, 26000)) as any
  await svc.blockPerson(db, ids.target, { listing_id: l2.id })
  assert.equal(await err(svc.acceptBid(db, ids.secretcust, l2.id, b.id)), 'user_blocked')
  await pg.query("update jj.listings set ends_at = now() - interval '1 minute' where id=$1", [l2.id])
  await svc.closeExpired(db)
  await pg.query("update jj.listings set pick_until = now() - interval '1 minute' where id=$1", [l2.id])
  await svc.closeExpired(db)
  assert.equal((await pg.query<any>('select count(*)::int n from jj.awards where listing_id=$1', [l2.id])).rows[0].n, 0, 'no award to the hauler who blocked the customer')
  const l3 = (await svc.createListing(db, ids.secretcust, base)) as any
  await svc.makeOffer(db, ids.third, l3.id, { amount_cents: 40000, note: 'x' })
  await svc.blockPerson(db, ids.third, { listing_id: l3.id })
  assert.equal((await pg.query<any>("select status from jj.offers where listing_id=$1 and hauler_id=$2", [l3.id, ids.third])).rows[0].status, 'lapsed')
})

test('report limits count listing reports and page reports together', async () => {
  await acct('spammer', 'customer'); await pg.query("update jj.accounts set created_at = now() - interval '3 days'")
  for (let i = 0; i < 9; i++) { await acct('tt' + i); await svc.updateHaulerProfile(db, ids['tt' + i], { bio: 'z' }); await svc.reportAccount(db, ids.spammer, 'hauler', ids['tt' + i], { reason: 'other' }) }
  const l = (await svc.createListing(db, ids.cust, base)) as any
  await svc.reportListing(db, ids.spammer, l.id, { reason: 'other' })                     // the tenth
  const l2 = (await svc.createListing(db, ids.cust, base)) as any
  assert.equal(await err(svc.reportListing(db, ids.spammer, l2.id, { reason: 'other' })), 'too_many_reports')
})
