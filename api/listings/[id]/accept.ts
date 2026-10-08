import { requireAccount } from '../../_lib/auth.js'
import { getDb } from '../../_lib/db.js'
import { body, handle, idAt, json } from '../../_lib/http.js'
import { acceptBid } from '../../_lib/service.js'
import { ApiError } from '../../_lib/errors.js'

export const POST = (req: Request) =>
  handle(async () => {
    const db = getDb()
    const me = await requireAccount(req, db)
    const b = await body(req)
    if (typeof b.bid_id !== 'string') throw new ApiError(400, 'bad_input', 'bid_id is required.')
    return json({ award: await acceptBid(db, me, idAt(req, 2), b.bid_id) })
  })
