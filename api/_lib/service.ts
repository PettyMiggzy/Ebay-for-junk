import { screenBody } from './content.js'
import type { Db } from './db.js'
import { ApiError } from './errors.js'
import { int, str } from './http.js'
import { emailEnabled, requireVerified } from './localauth.js'

const CATEGORIES = ['Furniture', 'Appliances', 'Mattress', 'Yard waste', 'Construction', 'Garage cleanout', 'Commercial cleanout', 'Electronics', 'Other']
const SIZES = ['A few items', '1/4 truck', '1/2 truck', 'Full truck', 'Multiple loads']
export const SPECIAL = ['freon', 'tires', 'mattress', 'electronics', 'paint', 'propane', 'heavy', 'bulky']
const ACCESS = ['Curbside', 'Driveway or garage', 'Inside, no stairs', 'Inside, stairs']
const pick = (v: unknown, name: string, list: string[]) => {
  if (typeof v !== 'string' || !list.includes(v)) throw new ApiError(400, 'bad_input', `Invalid ${name}.`)
  return v
}

/** The same sweep for page loads: if it fails (say two sweeps collided), the page still loads and the next one catches up. */
export const sweepQuietly = (db: Db) => closeExpired(db).catch((e) => { console.error('close sweep failed', e instanceof Error ? e.message : e); return 0 })

export async function closeExpired(db: Db) {
  const r = await db.query<{ n: number }>('select jj.close_expired() as n')
  return r[0]?.n ?? 0
}

export type Sort = 'ending' | 'new' | 'low' | 'near'
export interface ListQuery { metro?: string; radius?: number; category?: string; commercial?: boolean; q?: string; sort?: string; limit?: number; offset?: number; since?: string; state?: string }

/** Photos uploaded to this site (api/uploads.ts) are stored as /uploads/<32 hex>.<ext>. Anything else must be an https address. */
export const UPLOAD_URL = /^\/uploads\/[a-f0-9]{32}\.(jpg|png|webp)$/
const likeEscape = (v: string) => v.replace(/[\\%_]/g, '\\$&')

export async function listListings(db: Db, q: ListQuery) {
  await sweepQuietly(db)
  const limit = Math.min(Math.max(Math.floor(q.limit ?? 24), 1), 100)
  const offset = Math.min(Math.max(Math.floor(q.offset ?? 0), 0), 10000)
  const term = (q.q ?? '').trim().slice(0, 80)
  const since = q.since && !Number.isNaN(Date.parse(q.since)) ? new Date(q.since).toISOString() : null
  const sort: Sort = (['ending', 'new', 'low', 'near'] as const).includes(q.sort as Sort) ? (q.sort as Sort) : 'ending'
  // ORDER BY comes from this fixed map, never from user input
  const order: Record<Sort, string> = {
    ending: 's.ends_at asc',
    new: 's.created_at desc',
    low: 'coalesce(s.low_cents, s.get_it_now_cents) asc',
    near: q.metro ? 'jj.miles(m.lat, m.lng, s.lat, s.lng) asc' : 's.ends_at asc',
  }
  const rows = await db.query(
    `select s.id, s.title, s.category, s.size, s.access, s.metro_id, s.lat, s.lng, s.get_it_now_cents, s.floor_cents,
            s.created_at, s.ends_at, s.early_until, s.early_access, s.status, s.low_cents, s.bid_count,
            s.commercial_company, s.recurrence, s.special, s.pickup_on, s.auto_accept_cents,
            (select url from jj.listing_photos p where p.listing_id = s.id order by position limit 1) as photo,
            case when $1::text is null then null else round(jj.miles(m.lat, m.lng, s.lat, s.lng))::int end as distance_mi,
            count(*) over()::int as total
       from jj.listing_summary s
       left join jj.metros m on m.id = $1
      where s.status = 'open' and not s.hidden
        and ($2::text is null or s.category = $2)
        and (not $3::boolean or s.commercial_company is not null)
        and ($1::text is null or $4::int is null or jj.miles(m.lat, m.lng, s.lat, s.lng) <= $4)
        and ($7::text is null or s.title ilike $7 or s.description ilike $7 or s.category ilike $7)
        and ($8::timestamptz is null or s.created_at > $8)
        and ($9::text is null or s.metro_id in (select id from jj.metros where region = $9))
      order by ${order[sort]}, s.id
      limit $5 offset $6`,
    [q.metro ?? null, q.category ?? null, q.commercial ?? false, q.radius === undefined ? null : Math.min(Math.max(Math.round(q.radius), 1), 5000), limit, offset, term ? `%${likeEscape(term)}%` : null, since, q.state ?? null],
  )
  return { listings: rows, total: rows[0]?.total ?? 0 }
}

export async function getListing(db: Db, id: string) {
  await sweepQuietly(db)
  // explicit columns: owner id, digest and nudge settings are private
  const rows = await db.query(
    `select id, title, description, category, size, access, metro_id, lat, lng, get_it_now_cents, floor_cents, created_at, ends_at, early_until,
            early_access, status, low_cents, bid_count, commercial_company, recurrence, special, pickup_on, auto_accept_cents
       from jj.listing_summary where id = $1 and not hidden`,
    [id],
  )
  if (!rows[0]) throw new ApiError(404, 'listing_not_found', 'Listing not found.')
  const [photos, bids, award] = await Promise.all([
    db.query('select url from jj.listing_photos where listing_id = $1 order by position', [id]),
    db.query(
      `select b.id, b.amount_cents, b.created_at, a.id as hauler_id, a.name as hauler_name, a.tier
         from jj.bids b join jj.accounts a on a.id = b.hauler_id where b.listing_id = $1 order by b.created_at desc`,
      [id],
    ),
    db.query('select hauler_id, amount_cents, via, at from jj.awards where listing_id = $1', [id]),
  ])
  return { ...rows[0], photos: photos.map((p) => p.url), bids, award: award[0] ?? null }
}

/** A photo address longer than this is refused: addresses are sent to every visitor, so a huge one would slow the site for everybody. */
const MAX_PHOTO_URL = 500
/** Pictures must be ones uploaded here. A picture hosted on someone else's server would tell that server the address of everyone who views the job (a tracking pixel). Only tests switch this on. */
const REMOTE_PHOTOS_OK = () => process.env.ALLOW_REMOTE_PHOTOS === '1'
export async function createListing(db: Db, ownerId: string, b: Record<string, unknown>) {
  screenBody(b)
  await requireVerified(db, ownerId)
  const token = typeof b.client_token === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(b.client_token) ? b.client_token : null
  if (token) {
    // the same form sent again (the first answer was lost): hand back the job that was already created
    const again = (await db.query("select l.* from jj.post_tokens t join jj.listings l on l.id = t.listing_id where t.owner_id = $1 and t.token = $2 and l.status not in ('cancelled', 'expired')", [ownerId, token]))[0]
    if (again) return again
  }
  const wanted = Array.isArray(b.photos) ? (b.photos as unknown[]).filter((u): u is string => typeof u === 'string' && u.length <= MAX_PHOTO_URL && ((REMOTE_PHOTOS_OK() && /^https:\/\//.test(u)) || UPLOAD_URL.test(u))).slice(0, 6) : []
  // a picture on this site must be one this person uploaded (nobody can attach somebody else's upload)
  const mine = wanted.some((u) => UPLOAD_URL.test(u)) ? new Set((await db.query<{ name: string }>('select name from jj.uploads where account_id = $1 and name = any($2::text[])', [ownerId, wanted.filter((u) => UPLOAD_URL.test(u)).map((u) => u.slice('/uploads/'.length))])).map((r) => '/uploads/' + r.name)) : new Set<string>()
  const photos = wanted.filter((u) => !UPLOAD_URL.test(u) || mine.has(u))
  const rows = await db.query(
    'select * from jj.create_listing($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)',
    [
      ownerId, str(b.title, 'Title', 4, 80), str(b.description, 'Description', 10, 1000), pick(b.category, 'category', CATEGORIES),
      pick(b.size, 'size', SIZES), pick(b.access, 'access', ACCESS), str(b.metro_id, 'City', 2, 10),
      int(b.get_it_now_cents, 'Get It Now price', 5000, 500000), int(b.hours, 'Auction length', 2, 72), photos,
      typeof b.commercial_company === 'string' ? b.commercial_company.trim().slice(0, 80) || null : null,
      typeof b.recurrence === 'string' ? b.recurrence.slice(0, 30) : null,
      Array.isArray(b.special) ? [...new Set((b.special as unknown[]).filter((x): x is string => typeof x === 'string' && SPECIAL.includes(x)))] : [],
      b.pickup_on == null || b.pickup_on === '' ? null : typeof b.pickup_on === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.pickup_on) ? b.pickup_on : (() => { throw new ApiError(400, 'bad_input', 'Pickup day must look like 2026-10-09.') })(),
      b.auto_accept_cents == null ? null : int(b.auto_accept_cents, 'Auto-hire price', 2500, 500000),
      b.digest === true,
    ],
  )
  if (token) await db.query('insert into jj.post_tokens (owner_id, token, listing_id) values ($1,$2,$3) on conflict (owner_id, token) do update set listing_id = excluded.listing_id', [ownerId, token, (rows[0] as { id: string }).id]).catch(() => undefined)
  return rows[0]
}

export async function cancelListing(db: Db, ownerId: string, listingId: string) {
  return (await db.query('select * from jj.cancel_listing($1,$2)', [listingId, ownerId]))[0]
}

/** The price-change request on a hired job, for the customer and the hired hauler only. */
export async function getAdjustment(db: Db, accountId: string, listingId: string) {
  return (await db.query(
    `select a.id, a.amount_cents, a.note, a.status, a.created_at, a.answered_at
       from jj.adjustments a join jj.listings l on l.id = a.listing_id
      where a.listing_id = $1 and (l.owner_id = $2 or a.hauler_id = $2)`,
    [listingId, accountId],
  ))[0] ?? null
}

export async function jobContact(db: Db, accountId: string, listingId: string) {
  return (await db.query('select * from jj.job_contact($1,$2)', [listingId, accountId]))[0]
}
/** One door for everything that happens after a job is hired. */
export async function jobOutcome(db: Db, accountId: string, listingId: string, b: Record<string, unknown>) {
  screenBody(b)
  switch (b.action) {
    case 'complete': return { award: (await db.query('select * from jj.complete_job($1,$2,$3,$4)', [listingId, accountId, int(b.rating, 'Rating', 1, 5), typeof b.review === 'string' ? b.review.slice(0, 500) : null]))[0] }
    case 'no_show': return { listing: (await db.query('select * from jj.report_no_show($1,$2)', [listingId, accountId]))[0] }
    case 'hauler_cancel': {
      const before = (await db.query<{ strikes: number }>('select strikes from jj.accounts where id = $1', [accountId]))[0]?.strikes ?? 0
      const l = (await db.query<any>('select * from jj.hauler_cancel($1,$2)', [listingId, accountId]))[0]
      const after = (await db.query<{ strikes: number }>('select strikes from jj.accounts where id = $1', [accountId]))[0]?.strikes ?? before
      return { listing: { id: l.id, status: l.status }, struck: after > before }   // the real answer, so the screen never calls a strike free
    }   // nothing else about the customer's job is handed back
    case 'contest_no_show': {
      const note = typeof b.note === 'string' ? b.note.trim().slice(0, 500) : ''
      const already = (await db.query('select 1 from jj.no_show_disputes where listing_id = $1', [listingId])).length > 0
      await db.query('select * from jj.contest_no_show($1,$2,$3)', [listingId, accountId, note])
      if (!already) await tellOwner(db, 'A customer disputes a no-show strike', `A customer says a hauler's "customer was not there" report is wrong.\nJob id: ${listingId}\nNote: ${note || '(none)'}\n\nReview it on the server: docker compose exec app node scripts/moderate.mjs disputes   (then clear-strike <job-id> if the customer is right, or uphold <job-id> if not)`)
      return { ok: true }
    }
    case 'customer_no_show': return { award: (await db.query('select * from jj.report_customer_no_show($1,$2)', [listingId, accountId]))[0] }
    case 'adjust_request': return { adjustment: (await db.query('select * from jj.request_adjustment($1,$2,$3,$4)', [listingId, accountId, int(b.amount_cents, 'New price', 1, 5000000), typeof b.note === 'string' ? b.note : '']))[0] }
    case 'adjust_answer':
      if (typeof b.accept !== 'boolean') throw new ApiError(400, 'bad_input', 'accept must be true or false.')
      return { adjustment: (await db.query('select * from jj.answer_adjustment($1,$2,$3)', [listingId, accountId, b.accept]))[0] }
    default: throw new ApiError(400, 'bad_input', 'Action must be complete, no_show, hauler_cancel, customer_no_show, adjust_request or adjust_answer.')
  }
}

/** A short note to the owner's support address when somebody reports something, so reports are seen without polling the server. Never blocks the report. */
async function tellOwner(db: Db, subject: string, body: string) {
  const to = process.env.SUPPORT_EMAIL
  if (!to) return
  // at most 20 such notes an hour, so nobody can use reports to flood the owner's inbox or the sign-up mail queue
  try { await db.query("insert into jj.system_mail (to_email, subject, body) select $1,$2,$3 where (select count(*) from jj.system_mail where to_email = $1 and created_at > now() - interval '1 hour') < 20", [to, subject.slice(0, 120), body.slice(0, 1500)]) } catch { /* the report itself already succeeded */ }
}
export async function reportListing(db: Db, accountId: string, listingId: string, b: Record<string, unknown>) {
  const reason = typeof b.reason === 'string' ? b.reason : ''
  const note = typeof b.note === 'string' ? b.note.trim().slice(0, 500) : ''
  const before = (await db.query('select 1 from jj.reports where listing_id = $1 and reporter_id = $2', [listingId, accountId])).length > 0
  const r = (await db.query('select * from jj.report_listing($1,$2,$3,$4)', [listingId, accountId, reason, note]))[0]
  if (!before) await tellOwner(db, 'New report on a job', `A job was reported (${reason}).\nJob id: ${listingId}\nNote: ${note || '(none)'}\n\nReview it on the server: docker compose exec app node scripts/moderate.mjs list`)
  return { ok: true, id: r.id }
}

/** Report a hauler profile or a dumpster company page (reasons as for listings). */
export async function reportAccount(db: Db, accountId: string, kind: 'hauler' | 'dumpster', targetId: string, b: Record<string, unknown>) {
  const reason = typeof b.reason === 'string' ? b.reason : ''
  const note = typeof b.note === 'string' ? b.note.trim().slice(0, 500) : ''
  const before = (await db.query('select 1 from jj.user_reports where reporter_id = $1 and target_id = $2 and kind = $3', [accountId, targetId, kind])).length > 0
  const r = (await db.query('select * from jj.report_account($1,$2,$3,$4,$5)', [accountId, kind, targetId, reason, note]))[0]
  if (!before) await tellOwner(db, `New report on a ${kind} page`, `A ${kind} page was reported (${reason}).\nAccount id: ${targetId}\nNote: ${note || '(none)'}\n\nReview it on the server: docker compose exec app node scripts/moderate.mjs accounts`)
  return { ok: true, id: r.id }
}
/** Block a person by account id, or the owner of a listing by listing id. */
export async function blockPerson(db: Db, accountId: string, b: Record<string, unknown>) {
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
  let target: string | undefined
  if (typeof b.listing_id === 'string' && UUID.test(b.listing_id)) target = (await db.query<{ owner_id: string }>('select owner_id from jj.listings where id = $1', [b.listing_id]))[0]?.owner_id
  else if (typeof b.account_id === 'string' && UUID.test(b.account_id)) target = b.account_id
  if (!target) throw new ApiError(404, 'target_not_found', 'That person or page was not found.')
  await db.query('select jj.block_account($1,$2)', [accountId, target])
  // blocked from a job page: the poster stays anonymous in the block list, whoever they are
  if (typeof b.listing_id === 'string') await db.query("update jj.user_blocks set label = 'Customer' where blocker_id = $1 and blocked_id = $2", [accountId, target])
  return { blocked: true }
}
export async function unblockPerson(db: Db, accountId: string, blockId: string) {
  await db.query('delete from jj.user_blocks where blocker_id = $1 and id = $2', [accountId, blockId])
  return { blocked: false }
}
export async function listBlocks(db: Db, accountId: string) {
  // a label and the block's own id: never the other person's real name or account id
  return db.query("select b.id, b.label as name, b.created_at from jj.user_blocks b where b.blocker_id = $1 order by b.created_at desc", [accountId])
}

export async function placeBid(db: Db, haulerId: string, listingId: string, amountCents: unknown) {
  await requireVerified(db, haulerId)
  const rows = await db.query('select * from jj.place_bid($1,$2,$3)', [listingId, haulerId, int(amountCents, 'Bid', 1, 500000)])
  return rows[0]
}
/** Auto-bid: keep this hauler in the lead on one job, never below their floor. It places ordinary bids, so every bidding rule still applies. */
export async function setAutoBid(db: Db, haulerId: string, listingId: string, b: Record<string, unknown>) {
  await requireVerified(db, haulerId)
  const rows = await db.query('select * from jj.set_auto_bid($1,$2,$3)', [haulerId, listingId, int(b.floor_cents, 'Lowest price (in cents)', 100, 500000)])
  return rows[0]
}
export async function removeAutoBid(db: Db, haulerId: string, listingId: string) {
  await db.query('delete from jj.auto_bids where listing_id = $1 and hauler_id = $2', [listingId, haulerId])
  return { removed: true }
}
/** My auto-bids on open jobs, with where I stand on each. */
export async function listAutoBids(db: Db, haulerId: string) {
  return db.query(
    `select a.listing_id, a.floor_cents, a.active, a.note, l.title, l.ends_at,
            (select min(amount_cents) from jj.bids where listing_id = l.id) as low_cents,
            exists (select 1 from jj.bids b where b.listing_id = l.id and b.hauler_id = a.hauler_id
                     and b.amount_cents = (select min(amount_cents) from jj.bids where listing_id = l.id)) as leading
       from jj.auto_bids a join jj.listings l on l.id = a.listing_id
      where a.hauler_id = $1 and l.status = 'open' and l.ends_at > now() order by l.ends_at`,
    [haulerId],
  )
}
/** What similar jobs in this city really hired for (see jj.price_guide for the rules). */
export async function priceGuide(db: Db, haulerId: string, listingId: string) {
  return (await db.query<{ g: unknown }>('select jj.price_guide($1,$2) as g', [haulerId, listingId]))[0].g
}
export async function buyNow(db: Db, haulerId: string, listingId: string) {
  await requireVerified(db, haulerId)
  return (await db.query('select * from jj.buy_now($1,$2)', [listingId, haulerId]))[0]
}
export async function acceptBid(db: Db, ownerId: string, listingId: string, bidId: string) {
  return (await db.query('select * from jj.accept_bid($1,$2,$3)', [listingId, ownerId, bidId]))[0]
}

export async function makeOffer(db: Db, haulerId: string, listingId: string, b: Record<string, unknown>) {
  screenBody(b)
  await requireVerified(db, haulerId)
  const note = typeof b.note === 'string' ? b.note.trim().slice(0, 280) : ''
  return (await db.query('select * from jj.make_offer($1,$2,$3,$4)', [listingId, haulerId, int(b.amount_cents, 'Offer', 1, 1500000), note]))[0]
}
/** The owner sees every offer on their listing; anyone else sees only their own. */
export async function listOffers(db: Db, accountId: string, listingId: string) {
  return db.query(
    `select o.id, o.amount_cents, o.note, o.status, o.created_at, a.id as hauler_id, a.name as hauler_name, a.tier
       from jj.offers o join jj.listings l on l.id = o.listing_id join jj.accounts a on a.id = o.hauler_id
      where o.listing_id = $1 and (l.owner_id = $2 or o.hauler_id = $2) order by o.amount_cents asc`,
    [listingId, accountId],
  )
}
export async function decideOffer(db: Db, ownerId: string, listingId: string, offerId: string, action: unknown) {
  if (action === 'accept') return { award: (await db.query('select * from jj.accept_offer($1,$2,$3)', [listingId, ownerId, offerId]))[0] }
  if (action === 'decline') return { offer: (await db.query('select * from jj.decline_offer($1,$2,$3)', [listingId, ownerId, offerId]))[0] }
  throw new ApiError(400, 'bad_input', 'Action must be accept or decline.')
}
export async function raisePrice(db: Db, ownerId: string, listingId: string, priceCents: unknown) {
  return (await db.query('select * from jj.raise_price($1,$2,$3)', [listingId, ownerId, int(priceCents, 'Price', 2000, 5000000)]))[0]
}

export const CONSENT_VERSION = 'v3-2026-10'
export async function setChannel(db: Db, accountId: string, b: Record<string, unknown>) {
  const channel = pick(b.channel, 'channel', ['email', 'sms'])
  const enabled = b.enabled === true
  await requireVerified(db, accountId)
  const address = enabled ? str(b.address, 'Address', 5, 120) : typeof b.address === 'string' ? b.address.slice(0, 120) : ''
  // the wording the person actually saw is stored with the consent record
  const text = typeof b.consent_text === 'string' ? b.consent_text.slice(0, 2000) : ''
  return (await db.query('select * from jj.set_channel($1,$2,$3,$4,$5,$6)', [accountId, channel, enabled, address, CONSENT_VERSION, text]))[0]
}

export interface DirQuery { state?: string; service?: string; minRating?: number; insuredOnly?: boolean }
export async function listHaulers(db: Db, q: DirQuery) {
  return db.query(
    `select * from jj.hauler_directory
      where ($1::text is null or $1 = any(states))
        and ($2::text is null or $2 = any(services))
        and rating >= $3 and (not $4::boolean or insured)
      order by featured desc, rating desc, review_count desc limit 100`,
    [q.state ?? null, q.service ?? null, q.minRating ?? 0, q.insuredOnly ?? false],
  )
}

// ---------- the signed-in person ----------
export async function getMe(db: Db, id: string) {
  const [acct, channels, watching, searches, profile, areas, subscription] = await Promise.all([
    db.query(`select id, email, name, role, tier, metro_id, radius_mi, phone, strikes, company, industry, terms_version, last_visit, (auth_id is null or auth_id not like 'local:%' or email_verified_at is not null or not $2::boolean) as email_verified from jj.accounts where id = $1`, [id, emailEnabled()]),
    db.query('select channel, address, enabled from jj.channels where account_id = $1', [id]),
    db.query('select listing_id from jj.watchlist where account_id = $1 order by created_at desc', [id]),
    db.query('select id, label, q, category, metro_id, radius_mi, alerts from jj.saved_searches where account_id = $1 order by created_at', [id]),
    db.query('select bio, services, states, insured, licensed, fleet, photos, rating::float as rating, review_count, (verified_at is not null) as verified, jj.top_rated_acct(account_id) as top_rated from jj.hauler_profiles where account_id = $1', [id]),
    db.query('select metro_id, radius_mi, (row_number() over (order by metro_id)) <= greatest(jj.area_limit((select tier from jj.accounts where id = $1)) - 1, 0) as active from jj.service_areas where account_id = $1 order by metro_id', [id]),
    db.query("select tier, status, current_period_end from jj.subscriptions where account_id = $1 and status in ('active','trialing','past_due')", [id]),
  ])
  if (!acct[0]) throw new ApiError(404, 'account_not_found', 'Account not found.')
  return { account: acct[0], channels, watching: watching.map((w) => w.listing_id), searches, hauler_profile: profile[0] ?? null, areas, subscription: subscription[0] ?? null, area_limit: (await db.query<{ n: number }>('select jj.area_limit($1) as n', [(acct[0] as any)?.tier]))[0].n, billing_test: (await import('./square.js')).isBillingTester(String((acct[0] as any)?.email ?? '')) }
}

export async function setAreas(db: Db, id: string, b: Record<string, unknown>) {
  if (!Array.isArray(b.areas)) throw new ApiError(400, 'bad_input', 'Send a list of cities.')
  return await db.query('select * from jj.set_service_areas($1,$2::jsonb)', [id, JSON.stringify(b.areas)])
}

// ---------- dumpster companies ----------
const DUMP_SQL = `select p.id, p.company, p.tagline, p.about, p.phone, p.website, p.metro_ids, p.delivery_cents, p.extra_day_cents, p.discount_ok, p.discount_pct, p.photo_url, p.gallery,
  coalesce((select json_agg(json_build_object('yards', s.yards, 'price_cents', s.price_cents, 'rental_days', s.rental_days, 'included_tons', s.included_tons) order by s.yards) from jj.dumpster_sizes s where s.account_id = p.id), '[]'::json) as sizes
  from jj.dumpster_public p`
export const listDumpsters = (db: Db, q: { metro?: string | null; yards?: number | null }) =>
  db.query(`${DUMP_SQL} where ($1::text is null or $1 = any(p.metro_ids)) and ($2::int is null or exists (select 1 from jj.dumpster_sizes s where s.account_id = p.id and s.yards = $2)) order by p.discount_pct desc, p.company limit 100`, [q.metro || null, q.yards || null])
export async function getDumpster(db: Db, id: string) {
  const r = (await db.query(`${DUMP_SQL} where p.id = $1`, [id]))[0]
  if (!r) throw new ApiError(404, 'company_not_found', 'That company is not listed.')
  return r
}
/** The company's own page (even as a draft) and the quote requests sent to it. */
export async function myDumpster(db: Db, id: string) {
  const c = (await db.query(`select c.account_id as id, c.company, c.tagline, c.about, c.phone, c.website, c.metro_ids, c.delivery_cents, c.extra_day_cents, c.published, c.discount_ok, c.discount_pct, c.photo_url, c.gallery,
    coalesce((select json_agg(json_build_object('yards', s.yards, 'price_cents', s.price_cents, 'rental_days', s.rental_days, 'included_tons', s.included_tons) order by s.yards) from jj.dumpster_sizes s where s.account_id = c.account_id), '[]'::json) as sizes
    from jj.dumpster_companies c where c.account_id = $1`, [id]))[0] ?? null
  const leads = c ? await db.query('select id, name, phone, email, metro_id, yards, needed_by, message, created_at from jj.dumpster_leads where company_id = $1 order by created_at desc limit 200', [id]) : []
  return { company: c, leads }
}
export async function saveDumpster(db: Db, id: string, b: Record<string, unknown>) {
  screenBody(b)
  await requireVerified(db, id)
  await db.query('select * from jj.save_dumpster($1,$2::jsonb)', [id, JSON.stringify(b)])
  return myDumpster(db, id)
}
export async function addDumpsterLead(db: Db, accountId: string, companyId: string, b: Record<string, unknown>) {
  await requireVerified(db, accountId)
  const t = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : null)
  const yards = typeof b.yards === 'number' && Number.isInteger(b.yards) ? b.yards : null
  const needed = typeof b.needed_by === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.needed_by) ? b.needed_by : null
  const r = await db.query('select * from jj.add_dumpster_lead($1,$2,$3,$4,$5,$6,$7,$8,$9)', [accountId, companyId, t(b.name, 60), t(b.phone, 30), t(b.email, 120), t(b.metro_id, 10), yards, needed, t(b.message, 400)])
  return { id: r[0].id }
}

export async function updateMe(db: Db, id: string, b: Record<string, unknown>) {
  screenBody(b)
  // tier is never accepted from the client; only the billing webhook can change a plan
  const s = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : null)
  const rows = await db.query('select * from jj.update_profile($1,$2,$3,$4,$5,$6,$7,$8,$9)', [
    id, s(b.name, 60), s(b.role, 20), s(b.metro_id, 10),
    typeof b.radius_mi === 'number' && Number.isInteger(b.radius_mi) ? b.radius_mi : null,
    s(b.company, 80), s(b.industry, 80), s(b.terms_version, 40), s(b.phone, 30),
  ])
  await db.query('update jj.accounts set last_visit = now() where id = $1', [id])
  return rows[0]
}

/** A hauler edits the public profile other people see. Rating, job counts and the Verified badge can never be set from here. */
export async function updateHaulerProfile(db: Db, id: string, b: Record<string, unknown>) {
  screenBody(b)
  await requireVerified(db, id)   // a public profile needs a confirmed email, like posting and bidding
  const role = (await db.query<{ role: string }>('select role from jj.accounts where id = $1', [id]))[0]?.role
  if (role !== 'hauler') throw new ApiError(403, 'not_hauler', 'Only hauler accounts have a public hauler profile.')
  const list = (v: unknown, max: number, len: number) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string').map((x) => x.trim().slice(0, len)).filter(Boolean))].slice(0, max) : [])
  const states = list(b.states, 60, 4).map((x) => x.toUpperCase())
  // work photos are only changed when the request sends a list (an older app version that does not send one leaves them alone)
  const photos = Array.isArray(b.photos) ? (await db.query<{ p: string[] }>('select jj.set_hauler_photos($1, $2::text[]) as p', [id, (b.photos as unknown[]).filter((u): u is string => typeof u === 'string').slice(0, 20)]))[0].p : (await db.query<{ p: string[] }>('select photos as p from jj.hauler_profiles where account_id = $1', [id]))[0]?.p ?? []
  const rows = await db.query(
    `insert into jj.hauler_profiles (account_id, bio, services, states, insured, licensed, fleet) values ($1,$2,$3,$4,$5,$6,$7)
     on conflict (account_id) do update set bio = excluded.bio, services = excluded.services, states = excluded.states, insured = excluded.insured, licensed = excluded.licensed, fleet = excluded.fleet
     returning bio, services, states, insured, licensed, fleet, (verified_at is not null) as verified`,
    [id, typeof b.bio === 'string' ? b.bio.trim().slice(0, 600) : '', list(b.services, 12, 60), states, b.insured === true, b.licensed === true, typeof b.fleet === 'string' ? b.fleet.trim().slice(0, 200) : ''],
  )
  return { ...rows[0], photos }
}

export async function watch(db: Db, id: string, listingId: string, on: boolean) {
  if (on) {
    if (!(await db.query('select 1 from jj.listings where id = $1', [listingId]))[0]) throw new ApiError(404, 'listing_not_found', 'Listing not found.')
    await db.query('insert into jj.watchlist (account_id, listing_id) values ($1,$2) on conflict do nothing', [id, listingId])
  } else await db.query('delete from jj.watchlist where account_id = $1 and listing_id = $2', [id, listingId])
  return { watching: on }
}

export async function addSearch(db: Db, id: string, b: Record<string, unknown>) {
  const label = str(b.label, 'Label', 1, 80)
  const radius = typeof b.radius_mi === 'number' ? b.radius_mi : 25
  const rows = await db.query('select * from jj.add_search($1,$2,$3,$4,$5,$6)', [
    id, label, typeof b.q === 'string' ? b.q : '', typeof b.category === 'string' ? b.category : 'All', typeof b.metro_id === 'string' ? b.metro_id : null, int(radius, 'Radius', 5, 3000),
  ])
  return rows[0]
}
/** A spreadsheet cell that cannot run as a formula when opened in Excel or Sheets, and is quoted so commas and line breaks stay inside it. */
export const csvCell = (v: unknown): string => {
  let s = v === null || v === undefined ? '' : String(v)
  if (/^[=+\-@\t\r\v\f]/.test(s)) s = "'" + s
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s
}
export async function jobsCsv(db: Db, id: string): Promise<string> {
  const rows = await db.query<any>(`
    select 'I did this job' as role, w.at::date as day, l.title, m.city, m.region, w.amount_cents, w.status, w.rating, l.pickup_on
      from jj.awards w join jj.listings l on l.id = w.listing_id join jj.metros m on m.id = l.metro_id where w.hauler_id = $1
    union all
    select 'I posted this job', l.created_at::date, l.title, m.city, m.region, coalesce(w.amount_cents, l.get_it_now_cents), coalesce(w.status, l.status), w.rating, l.pickup_on
      from jj.listings l join jj.metros m on m.id = l.metro_id left join jj.awards w on w.listing_id = l.id where l.owner_id = $1
    order by day desc, title limit 5000`, [id])
  const head = ['Role', 'Date', 'Job', 'City', 'State or province', 'Price (USD)', 'Status', 'Rating', 'Pickup day']
  const lines = rows.map((r) => [r.role, r.day instanceof Date ? r.day.toISOString().slice(0, 10) : r.day, r.title, r.city, r.region, (Number(r.amount_cents) / 100).toFixed(2), r.status, r.rating ?? '', r.pickup_on instanceof Date ? r.pickup_on.toISOString().slice(0, 10) : r.pickup_on ?? ''].map(csvCell).join(','))
  return [head.join(','), ...lines].join('\r\n') + '\r\n'
}
export async function setSearchAlerts(db: Db, id: string, searchId: string, b: Record<string, unknown>) {
  await db.query('select jj.set_search_alerts($1,$2,$3)', [id, searchId, b.alerts === true])
  return { alerts: b.alerts === true }
}
export async function removeSearch(db: Db, id: string, searchId: string) {
  await db.query('delete from jj.saved_searches where id = $1 and account_id = $2', [searchId, id])
  return { removed: true }
}
