import { requireAccount } from '../../_lib/auth'
import { getDb } from '../../_lib/db'
import { body, handle, idAt, json } from '../../_lib/http'
import { acceptBid } from '../../_lib/service'
import { ApiError } from '../../_lib/errors'

export const POST = (req: Request) =>
  handle(async () => {
    const db = getDb()
    const me = await requireAccount(req, db)
    const b = await body(req)
    if (typeof b.bid_id !== 'string') throw new ApiError(400, 'bad_input', 'bid_id is required.')
    return json({ award: await acceptBid(db, me, idAt(req, 2), b.bid_id) })
  })
