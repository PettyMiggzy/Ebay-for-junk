import { requireAccount } from '../../_lib/auth'
import { getDb } from '../../_lib/db'
import { handle, idAt, json } from '../../_lib/http'
import { buyNow } from '../../_lib/service'

export const POST = (req: Request) =>
  handle(async () => {
    const db = getDb()
    return json({ award: await buyNow(db, await requireAccount(req, db), idAt(req, 2)) }, 201)
  })
