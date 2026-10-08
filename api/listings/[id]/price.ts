import { requireAccount } from '../../_lib/auth.js'
import { getDb } from '../../_lib/db.js'
import { body, handle, idAt, json } from '../../_lib/http.js'
import { raisePrice } from '../../_lib/service.js'

/** PUT {price_cents}: the owner raises their Get It Now price while there are no bids. */
export const PUT = (req: Request) =>
  handle(async () => {
    const db = getDb()
    const me = await requireAccount(req, db)
    const b = await body(req)
    return json({ listing: await raisePrice(db, me, idAt(req, 2), b.price_cents) })
  })
