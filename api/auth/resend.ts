import { requireAccount } from '../_lib/auth.js'
import { getDb } from '../_lib/db.js'
import { handle, json } from '../_lib/http.js'
import { resendVerify } from '../_lib/localauth.js'

/** POST: send the confirmation email again (3 an hour). */
export const POST = (req: Request) =>
  handle(async () => {
    const db = getDb()
    return json(await resendVerify(db, await requireAccount(req, db)))
  })
