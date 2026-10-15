import { requireAccount } from '../_lib/auth.js'
import { getDb } from '../_lib/db.js'
import { ApiError } from '../_lib/errors.js'
import { body, handle, json } from '../_lib/http.js'
import { deleteMyAccount, sameSite, sessionCookie } from '../_lib/localauth.js'

/** POST {password, confirm: "DELETE"}: delete my account for good (anonymize it) and sign this device out. */
export const POST = (req: Request) =>
  handle(async () => {
    if (!sameSite(req, true)) throw new ApiError(403, 'cross_site', 'That request came from another site, so it was blocked.')
    const db = getDb()
    const me = await requireAccount(req, db)
    await deleteMyAccount(db, me, await body(req))
    const res = json({ ok: true })
    res.headers.append('set-cookie', sessionCookie('', req, 0))
    return res
  })
