import { requireAccount } from '../../_lib/auth.js'
import { getDb } from '../../_lib/db.js'
import { body, handle, idAt, json } from '../../_lib/http.js'
import { placeBid } from '../../_lib/service.js'

export const POST = (req: Request) =>
  handle(async () => {
    const db = getDb()
    const me = await requireAccount(req, db)
    const b = await body(req)
    return json({ bid: await placeBid(db, me, idAt(req, 2), b.amount_cents) }, 201)
  })
