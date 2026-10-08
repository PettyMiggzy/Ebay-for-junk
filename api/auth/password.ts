import { requireAccount } from '../_lib/auth.js'
import { getDb } from '../_lib/db.js'
import { body, handle, json } from '../_lib/http.js'
import { changePassword, sessionCookie } from '../_lib/localauth.js'

/** POST {current, next}: change the password. Signs out every other device. */
export const POST = (req: Request) =>
  handle(async () => {
    const db = getDb()
    const me = await requireAccount(req, db)
    const token = await changePassword(db, req, me, await body(req))
    const res = json({ ok: true })
    res.headers.append('set-cookie', sessionCookie(token, req))
    return res
  })
