import { requireAccount } from '../../_lib/auth.js'
import { getDb } from '../../_lib/db.js'
import { handle, idAt, json } from '../../_lib/http.js'
import { cancelListing } from '../../_lib/service.js'

/** POST: the owner pulls a job that has no bids. */
export const POST = (req: Request) =>
  handle(async () => {
    const db = getDb()
    const me = await requireAccount(req, db)
    return json({ listing: await cancelListing(db, me, idAt(req, 2)) })
  })
