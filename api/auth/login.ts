import { getDb } from '../_lib/db.js'
import { ApiError } from '../_lib/errors.js'
import { body, handle, json } from '../_lib/http.js'
import { login, sameSite, sessionCookie } from '../_lib/localauth.js'

/** POST {email, password}: sign in. */
export const POST = (req: Request) =>
  handle(async () => {
    if (!sameSite(req, false)) throw new ApiError(403, 'cross_site', 'That request came from another site, so it was blocked.')
    const { account, token } = await login(getDb(), req, await body(req))
    const res = json({ account })
    res.headers.append('set-cookie', sessionCookie(token, req))
    return res
  })
