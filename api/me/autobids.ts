import { requireAccount } from '../_lib/auth.js'
import { getDb } from '../_lib/db.js'
import { handle, json } from '../_lib/http.js'
import { listAutoBids } from '../_lib/service.js'

export const GET = (req: Request) =>
  handle(async () => {
    const db = getDb()
    return json({ autobids: await listAutoBids(db, await requireAccount(req, db)) })
  })
