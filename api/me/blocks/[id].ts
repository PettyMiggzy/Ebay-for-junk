import { requireAccount } from '../../_lib/auth.js'
import { getDb } from '../../_lib/db.js'
import { handle, idAt, json } from '../../_lib/http.js'
import { unblockPerson } from '../../_lib/service.js'

export const DELETE = (req: Request) =>
  handle(async () => {
    const db = getDb()
    return json(await unblockPerson(db, await requireAccount(req, db), idAt(req, 3)))
  })
