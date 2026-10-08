import { requireAccount } from '../../_lib/auth.js'
import { getDb } from '../../_lib/db.js'
import { body, handle, idAt, json } from '../../_lib/http.js'
import { jobOutcome } from '../../_lib/service.js'

/** POST {action: complete | no_show | hauler_cancel | customer_no_show, rating?, review?} */
export const POST = (req: Request) =>
  handle(async () => {
    const db = getDb()
    const me = await requireAccount(req, db)
    return json(await jobOutcome(db, me, idAt(req, 2), await body(req)))
  })
