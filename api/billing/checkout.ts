import { requireAccount } from '../_lib/auth.js'
import { startCheckout } from '../_lib/billing.js'
import { getDb } from '../_lib/db.js'
import { body, handle, json } from '../_lib/http.js'

/** POST {plan}: start a Stripe Checkout and return its address. Refused while paid plans are closed. */
export const POST = (req: Request) =>
  handle(async () => {
    const db = getDb()
    const me = await requireAccount(req, db)
    return json(await startCheckout(db, me, (await body(req)).plan))
  })
