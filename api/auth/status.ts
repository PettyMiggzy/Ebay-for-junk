import { getDb } from '../_lib/db.js'
import { handle, json } from '../_lib/http.js'
import { sessionAccount } from '../_lib/localauth.js'

/** GET: is the built-in sign-in available, and is this browser signed in? */
export const GET = (req: Request) =>
  handle(async () => {
    const id = await sessionAccount(getDb(), req)
    return json({ enabled: true, signedIn: id !== null })
  })
