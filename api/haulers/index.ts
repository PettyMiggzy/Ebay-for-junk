import { getDb } from '../_lib/db.js'
import { handle, json } from '../_lib/http.js'
import { listHaulers } from '../_lib/service.js'

export const GET = (req: Request) =>
  handle(async () => {
    const u = new URL(req.url).searchParams
    return json({ haulers: await listHaulers(getDb(), { state: u.get('state') ?? undefined, service: u.get('service') ?? undefined, minRating: Number(u.get('min_rating') ?? 0) || 0, insuredOnly: u.get('insured') === '1' }) })
  })
