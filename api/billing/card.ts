import { requireAccount } from '../_lib/auth.js'
import { getDb } from '../_lib/db.js'
import { body, handle, json } from '../_lib/http.js'
import { changeCard } from '../_lib/square.js'

/** POST {source_id, verification_token?}: use a new card for my subscription. */
export const POST = (req: Request) =>
  handle(async () => {
    const db = getDb()
    const me = await requireAccount(req, db)
    const b = await body(req)
    return json(await changeCard(db, me, b.source_id, b.verification_token))
  })
