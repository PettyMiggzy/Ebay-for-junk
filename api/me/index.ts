import { requireAccount } from '../_lib/auth.js'
import { getDb } from '../_lib/db.js'
import { body, handle, json } from '../_lib/http.js'
import { getMe, updateMe } from '../_lib/service.js'

export const GET = (req: Request) =>
  handle(async () => {
    const db = getDb()
    return json(await getMe(db, await requireAccount(req, db)))
  })

export const PUT = (req: Request) =>
  handle(async () => {
    const db = getDb()
    const id = await requireAccount(req, db)
    await updateMe(db, id, await body(req))
    return json(await getMe(db, id))
  })
