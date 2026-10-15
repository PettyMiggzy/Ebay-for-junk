import { requireAccount } from '../../_lib/auth.js'
import { getDb } from '../../_lib/db.js'
import { body, handle, json } from '../../_lib/http.js'
import { blockPerson, listBlocks } from '../../_lib/service.js'

export const GET = (req: Request) =>
  handle(async () => {
    const db = getDb()
    return json({ blocks: await listBlocks(db, await requireAccount(req, db)) })
  })

/** POST {account_id} or {listing_id}: block that person (or the owner of that job). Neither side can bid on the other's jobs. */
export const POST = (req: Request) =>
  handle(async () => {
    const db = getDb()
    return json(await blockPerson(db, await requireAccount(req, db), await body(req)), 201)
  })
