import { requireAccount } from '../_lib/auth.js'
import { getDb } from '../_lib/db.js'
import { body, handle, json } from '../_lib/http.js'
import { setAreas } from '../_lib/service.js'

export const PUT = (req: Request) =>
  handle(async () => {
    const db = getDb()
    return json({ areas: await setAreas(db, await requireAccount(req, db), await body(req)) })
  })
