import { requireAccount } from '../_lib/auth.js'
import { getDb } from '../_lib/db.js'
import { handle, json } from '../_lib/http.js'
import { cancelSubscription } from '../_lib/square.js'

/** POST: cancel my subscription at the end of the month I paid for. */
export const POST = (req: Request) =>
  handle(async () => {
    const db = getDb()
    return json(await cancelSubscription(db, await requireAccount(req, db)))
  })
