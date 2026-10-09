import { getDb } from '../_lib/db.js'
import { ApiError } from '../_lib/errors.js'
import { body, handle, json } from '../_lib/http.js'
import { resetPassword, sameSite, sessionCookie } from '../_lib/localauth.js'

/** POST {token, password}: set a new password from the emailed link. Signs out every device, then signs this one in. */
export const POST = (req: Request) =>
  handle(async () => {
    if (!sameSite(req, false)) throw new ApiError(403, 'cross_site', 'That request came from another site, so it was blocked.')
    const { token } = await resetPassword(getDb(), req, await body(req))
    const res = json({ ok: true })
    res.headers.append('set-cookie', sessionCookie(token, req))
    return res
  })
