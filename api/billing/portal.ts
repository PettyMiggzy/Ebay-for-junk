import { requireAccount } from '../_lib/auth.js'
import { startPortal } from '../_lib/billing.js'
import { getDb } from '../_lib/db.js'
import { handle, json } from '../_lib/http.js'

/** POST: a link to Stripe's customer portal to change the card or cancel. */
export const POST = (req: Request) =>
  handle(async () => {
    const db = getDb()
    return json(await startPortal(db, await requireAccount(req, db)))
  })
