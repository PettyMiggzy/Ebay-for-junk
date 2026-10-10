import { requireAccount } from '../_lib/auth.js'
import { getDb } from '../_lib/db.js'
import { body, handle, json } from '../_lib/http.js'
import { myDumpster, saveDumpster } from '../_lib/service.js'

/** GET: my company page and the quote requests sent to it. PUT: save the page. */
export const GET = (req: Request) =>
  handle(async () => {
    const db = getDb()
    return json(await myDumpster(db, await requireAccount(req, db)))
  })

export const PUT = (req: Request) =>
  handle(async () => {
    const db = getDb()
    return json(await saveDumpster(db, await requireAccount(req, db), await body(req)))
  })
