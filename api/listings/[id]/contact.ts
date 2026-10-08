import { requireAccount } from '../../_lib/auth.js'
import { getDb } from '../../_lib/db.js'
import { handle, idAt, json } from '../../_lib/http.js'
import { jobContact } from '../../_lib/service.js'

/** GET: the other side's name and phone, only for the customer and the hired hauler. */
export const GET = (req: Request) =>
  handle(async () => {
    const db = getDb()
    const me = await requireAccount(req, db)
    return json({ contact: await jobContact(db, me, idAt(req, 2)) })
  })
