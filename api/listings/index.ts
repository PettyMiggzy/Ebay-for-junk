import { requireAccount } from '../_lib/auth.js'
import { getDb } from '../_lib/db.js'
import { body, handle, json } from '../_lib/http.js'
import { createListing, listListings } from '../_lib/service.js'

export const GET = (req: Request) =>
  handle(async () => {
    const u = new URL(req.url).searchParams
    const num = (k: string) => (u.get(k) !== null && u.get(k) !== '' && Number.isFinite(Number(u.get(k))) ? Number(u.get(k)) : undefined)
    return json(await listListings(getDb(), { metro: u.get('metro') ?? undefined, radius: num('radius'), category: u.get('category') ?? undefined, commercial: u.get('commercial') === '1', q: u.get('q') ?? undefined, sort: u.get('sort') ?? undefined, limit: num('limit'), offset: num('offset'), since: u.get('since') ?? undefined, state: (u.get('state') ?? '').slice(0, 3) || undefined }))
  })

export const POST = (req: Request) =>
  handle(async () => {
    const db = getDb()
    const me = await requireAccount(req, db)
    return json({ listing: await createListing(db, me, await body(req)) }, 201)
  })
