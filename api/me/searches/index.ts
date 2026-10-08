import { requireAccount } from '../../_lib/auth.js'
import { getDb } from '../../_lib/db.js'
import { body, handle, json } from '../../_lib/http.js'
import { addSearch } from '../../_lib/service.js'

export const POST = (req: Request) =>
  handle(async () => {
    const db = getDb()
    return json({ search: await addSearch(db, await requireAccount(req, db), await body(req)) }, 201)
  })
