import { requireAccount } from '../../../_lib/auth.js'
import { getDb } from '../../../_lib/db.js'
import { body, handle, idAt, json } from '../../../_lib/http.js'
import { listOffers, makeOffer } from '../../../_lib/service.js'

export const GET = (req: Request) =>
  handle(async () => {
    const db = getDb()
    const me = await requireAccount(req, db)
    return json({ offers: await listOffers(db, me, idAt(req, 2)) })
  })

export const POST = (req: Request) =>
  handle(async () => {
    const db = getDb()
    const me = await requireAccount(req, db)
    return json({ offer: await makeOffer(db, me, idAt(req, 2), await body(req)) }, 201)
  })
