import { requireAccount } from '../_lib/auth'
import { getDb } from '../_lib/db'
import { body, handle, json } from '../_lib/http'
import { createListing, listListings } from '../_lib/service'

export const GET = (req: Request) =>
  handle(async () => {
    const u = new URL(req.url).searchParams
    const radius = u.get('radius')
    return json({ listings: await listListings(getDb(), { metro: u.get('metro') ?? undefined, radius: radius ? Number(radius) : undefined, category: u.get('category') ?? undefined, commercial: u.get('commercial') === '1' }) })
  })

export const POST = (req: Request) =>
  handle(async () => {
    const db = getDb()
    const me = await requireAccount(req, db)
    return json({ listing: await createListing(db, me, await body(req)) }, 201)
  })
