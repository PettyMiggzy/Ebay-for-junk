import { requireAccount } from '../../../_lib/auth.js'
import { getDb } from '../../../_lib/db.js'
import { body, handle, idAt, json } from '../../../_lib/http.js'
import { decideOffer } from '../../../_lib/service.js'

/** PUT {action: 'accept' | 'decline'}: the listing owner answers an offer. */
export const PUT = (req: Request) =>
  handle(async () => {
    const db = getDb()
    const me = await requireAccount(req, db)
    const b = await body(req)
    return json(await decideOffer(db, me, idAt(req, 2), idAt(req, 4), b.action))
  })
