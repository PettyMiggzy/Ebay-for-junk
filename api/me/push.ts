import { requireAccount } from '../_lib/auth.js'
import { getDb } from '../_lib/db.js'
import { body, handle, json } from '../_lib/http.js'
import { registerPush, unregisterPush } from '../_lib/push.js'

/** POST {token, platform}: this phone wants notifications. DELETE {token?}: stop them (this phone, or all). */
export const POST = (req: Request) =>
  handle(async () => {
    const db = getDb()
    return json(await registerPush(db, await requireAccount(req, db), await body(req)))
  })

export const DELETE = (req: Request) =>
  handle(async () => {
    const db = getDb()
    const me = await requireAccount(req, db)
    let b: Record<string, unknown> = {}
    try { b = await body(req) } catch { /* no body means all phones */ }
    return json(await unregisterPush(db, me, b))
  })
