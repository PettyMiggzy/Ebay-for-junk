import type { Db } from './db.js'
import { sweepQuietly } from './service.js'

/**
 * Everything the website screens need in ONE call, already in the shape the React app uses (dollars, milliseconds).
 * Public part: open jobs. Private part (only when signed in): every job the person posted, bid on, offered on or won,
 * with offers, price-change requests and the hired hauler. Other people's private fields are never included:
 * no owner ids (the person's own jobs are marked with their id), no phone numbers, and offers only for the owner or the offering hauler.
 */
const ms = (d: Date | string | null) => (d ? new Date(d).getTime() : undefined)
const dollars = (cents: number | null) => (cents === null || cents === undefined ? undefined : cents / 100)

export async function clientView(db: Db, me: string | null, wantJob: string | null = null) {
  await sweepQuietly(db)
  const ids = (
    await db.query<{ id: string }>(
      `with bl as (select ub.blocked_id as x from jj.user_blocks ub where ub.blocker_id = $1::uuid union select ub.blocker_id from jj.user_blocks ub where ub.blocked_id = $1::uuid),
        ok as not materialized (
          select l0.id, l0.created_at, l0.ends_at, m0.region, m0.country from jj.listings l0 join jj.metros m0 on m0.id = l0.metro_id
           where l0.status = 'open' and not l0.hidden and l0.owner_id not in (select x from bl)),
        home as (select hm.region, hm.country from jj.accounts ha join jj.metros hm on hm.id = ha.metro_id where ha.id = $1::uuid)
       -- the viewer's own state or province first (a hauler works in one), plus the newest jobs anywhere, plus the ones ending soonest: so a busy country never hides the newest jobs
       (select id from ok where (region, country) in (select region, country from home) order by ends_at limit 300)
       union (select id from ok where (region, country) in (select region, country from home) order by created_at desc limit 150)
       union (select id from ok order by created_at desc limit 150)
       union (select id from ok order by ends_at limit 150)
       union (select id from ok where id = $2::uuid)
       union
       (select l.id from jj.listings l where $1::uuid is not null and (
          l.owner_id = $1
          or exists (select 1 from jj.bids b where b.listing_id = l.id and b.hauler_id = $1)
          or exists (select 1 from jj.offers o where o.listing_id = l.id and o.hauler_id = $1)
          or exists (select 1 from jj.awards a where a.listing_id = l.id and a.hauler_id = $1))
        order by l.created_at desc limit 100)`,
      [me, wantJob],
    )
  ).map((r) => r.id)
  if (!ids.length) return { listings: [] }
  const [rows, photos, bids, offers, awards, adjusts, blocks] = await Promise.all([
    db.query(
      `select l.*, m.city, m.region, m.country, a.name as owner_name, a.id as owner_account, (now() < l.early_until) as early_access
         from jj.listings l join jj.metros m on m.id = l.metro_id join jj.accounts a on a.id = l.owner_id where l.id = any($1::uuid[])`,
      [ids],
    ),
    db.query('select listing_id, url from jj.listing_photos where listing_id = any($1::uuid[]) order by position', [ids]),
    db.query(
      `select b.id, b.listing_id, b.hauler_id, b.amount_cents, b.created_at, a.name, a.tier, coalesce(p.rating, 0)::float as rating, jj.top_rated_acct(b.hauler_id) as top_rated
         from jj.bids b join jj.accounts a on a.id = b.hauler_id left join jj.hauler_profiles p on p.account_id = a.id
        where b.listing_id = any($1::uuid[]) order by b.created_at`,
      [ids],
    ),
    db.query(
      `select o.id, o.listing_id, o.hauler_id, o.amount_cents, o.note, o.status, o.created_at, a.name, a.tier, coalesce(p.rating, 0)::float as rating, l.owner_id
         from jj.offers o join jj.listings l on l.id = o.listing_id join jj.accounts a on a.id = o.hauler_id left join jj.hauler_profiles p on p.account_id = a.id
        where o.listing_id = any($1::uuid[]) and $2::uuid is not null and (l.owner_id = $2 or o.hauler_id = $2) order by o.created_at`,
      [ids, me],
    ),
    db.query('select w.*, a.name from jj.awards w join jj.accounts a on a.id = w.hauler_id where w.listing_id = any($1::uuid[])', [ids]),
    db.query('select j.* from jj.adjustments j join jj.listings l on l.id = j.listing_id where j.listing_id = any($1::uuid[]) and $2::uuid is not null and (l.owner_id = $2 or j.hauler_id = $2)', [ids, me]),
    db.query('select listing_id from jj.listing_blocks where account_id = $1::uuid and listing_id = any($2::uuid[])', [me, ids]),
  ])
  const by = <T extends { listing_id: string }>(list: T[]) => {
    const m = new Map<string, T[]>()
    for (const x of list) m.set(x.listing_id, [...(m.get(x.listing_id) ?? []), x])
    return m
  }
  const P = by(photos as any[]), B = by(bids as any[]), O = by(offers as any[]), W = new Map((awards as any[]).map((w) => [w.listing_id, w])), J = new Map((adjusts as any[]).map((j) => [j.listing_id, j]))
  const blocked = new Set((blocks as any[]).map((b) => b.listing_id))
  const order = new Map(ids.map((id, i) => [id, i]))
  const listings = (rows as any[])
    .sort((x, y) => (order.get(x.id)! - order.get(y.id)!))
    .map((l) => {
      const mine = me !== null && l.owner_id === me
      const w = W.get(l.id)
      const adj = J.get(l.id)
      return {
        id: l.id, title: l.title, desc: l.description, category: l.category, size: l.size, access: l.access,
        photos: (P.get(l.id) ?? []).map((p: any) => p.url), area: l.city, city: l.city, region: l.region, country: l.country, lat: l.lat, lng: l.lng,
        createdAt: ms(l.created_at), earlyUntil: ms(l.early_until), endsAt: ms(l.ends_at), getItNow: dollars(l.get_it_now_cents), floor: dollars(l.floor_cents),
        bids: (B.get(l.id) ?? []).map((b: any) => ({ id: b.id, haulerId: b.hauler_id, haulerName: b.name, rating: b.rating, topRated: b.top_rated === true, tier: b.tier, amount: dollars(b.amount_cents), at: ms(b.created_at) })),
        offers: (O.get(l.id) ?? []).map((o: any) => ({ id: o.id, haulerId: o.hauler_id, haulerName: o.name, rating: o.rating, tier: o.tier, amount: dollars(o.amount_cents), note: o.note, at: ms(o.created_at), status: o.status })),
        pickUntil: ms(l.pick_until),
        adjustment: adj ? { amount: dollars(adj.amount_cents), note: adj.note, status: adj.status, at: ms(adj.created_at) } : undefined,
        blocked: blocked.has(l.id) && me ? [me] : [],
        special: l.special, pickupOn: l.pickup_on ? new Date(l.pickup_on).toISOString().slice(0, 10) : undefined,
        autoAccept: mine ? dollars(l.auto_accept_cents) : undefined, digest: mine ? l.digest : undefined,
        status: l.status,
        // the customer's rating and review are private to them and the hired hauler
        winner: w ? { haulerId: w.hauler_id, haulerName: w.name, amount: dollars(w.amount_cents), at: ms(w.at), via: w.via, status: w.status, originalAmount: dollars(w.original_cents), rating: mine || w.hauler_id === me ? w.rating ?? undefined : undefined, review: mine || w.hauler_id === me ? w.review ?? undefined : undefined } : undefined,
        // the person's own jobs carry their id so the screens know who owns them; everyone else's owner id stays private
        ownerId: mine ? me : 'other', ownerName: mine ? 'You' : w && me && w.hauler_id === me ? l.owner_name : 'Customer',   // a customer's name is shown only to the hauler who got the job
        commercial: l.commercial_company ? { company: l.commercial_company, recurring: l.recurrence ?? '' } : undefined,
      }
    })
  return { listings }
}
