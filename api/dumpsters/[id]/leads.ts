import { requireAccount } from '../../_lib/auth.js'
import { getDb } from '../../_lib/db.js'
import { body, handle, idAt, json } from '../../_lib/http.js'
import { addDumpsterLead } from '../../_lib/service.js'

/** POST: a signed-in customer asks the company for a quote. */
export const POST = (req: Request) =>
  handle(async () => {
    const db = getDb()
    return json(await addDumpsterLead(db, await requireAccount(req, db), idAt(req, 2), await body(req)), 201)
  })
