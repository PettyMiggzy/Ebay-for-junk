import { requireAccount } from '../../_lib/auth.js'
import { getDb } from '../../_lib/db.js'
import { handle, idAt, json } from '../../_lib/http.js'
import { buyNow } from '../../_lib/service.js'

export const POST = (req: Request) =>
  handle(async () => {
    const db = getDb()
    return json({ award: await buyNow(db, await requireAccount(req, db), idAt(req, 2)) }, 201)
  })
