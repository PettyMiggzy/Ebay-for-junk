import { requireAccount } from '../../_lib/auth.js'
import { getDb } from '../../_lib/db.js'
import { body, handle, idAt, json } from '../../_lib/http.js'
import { reportListing } from '../../_lib/service.js'

/** POST {reason: prohibited | scam | wrong_info | other, note?}: report a listing. */
export const POST = (req: Request) =>
  handle(async () => {
    const db = getDb()
    const me = await requireAccount(req, db)
    return json(await reportListing(db, me, idAt(req, 2), await body(req)), 201)
  })
