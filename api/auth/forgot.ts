import { getDb } from '../_lib/db.js'
import { ApiError } from '../_lib/errors.js'
import { body, handle, json } from '../_lib/http.js'
import { forgotPassword, sameSite } from '../_lib/localauth.js'

/** POST {email}: email a password reset link. The answer is the same whether or not the email has an account. */
export const POST = (req: Request) =>
  handle(async () => {
    if (!sameSite(req, false)) throw new ApiError(403, 'cross_site', 'That request came from another site, so it was blocked.')
    return json(await forgotPassword(getDb(), req, await body(req)))
  })
