import { requireAccount } from '../../_lib/auth.js'
import { getDb } from '../../_lib/db.js'
import { handle, idAt, json } from '../../_lib/http.js'
import { getAdjustment } from '../../_lib/service.js'

/** GET: the price-change request on this hired job, for the customer and the hired hauler only. */
export const GET = (req: Request) =>
  handle(async () => {
    const db = getDb()
    const me = await requireAccount(req, db)
    return json({ adjustment: await getAdjustment(db, me, idAt(req, 2)) })
  })
