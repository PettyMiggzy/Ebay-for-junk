import { requireAccount } from '../_lib/auth.js'
import { getDb } from '../_lib/db.js'
import { handle, idAt, json } from '../_lib/http.js'
import { watch } from '../_lib/service.js'

export const PUT = (req: Request) =>
  handle(async () => {
    const db = getDb()
    return json(await watch(db, await requireAccount(req, db), idAt(req, 2), true))
  })

export const DELETE = (req: Request) =>
  handle(async () => {
    const db = getDb()
    return json(await watch(db, await requireAccount(req, db), idAt(req, 2), false))
  })
