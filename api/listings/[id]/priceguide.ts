import { requireAccount } from '../../_lib/auth.js'
import { getDb } from '../../_lib/db.js'
import { handle, idAt, json } from '../../_lib/http.js'
import { priceGuide } from '../../_lib/service.js'

/** What similar jobs in this city really hired for. Hauler accounts only; a Pro feature after the free launch. */
export const GET = (req: Request) =>
  handle(async () => {
    const db = getDb()
    return json({ guide: await priceGuide(db, await requireAccount(req, db), idAt(req, 2)) })
  })
