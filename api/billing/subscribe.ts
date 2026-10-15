import { requireAccount } from '../_lib/auth.js'
import { getDb } from '../_lib/db.js'
import { body, handle, json } from '../_lib/http.js'
import { subscribe } from '../_lib/square.js'

/** POST {plan, source_id, verification_token?}: subscribe with a card the browser tokenized. Refused while paid plans are closed. */
export const POST = (req: Request) =>
  handle(async () => {
    const db = getDb()
    const me = await requireAccount(req, db)
    const b = await body(req)
    return json(await subscribe(db, me, b.plan, b.source_id, b.verification_token))
  })
