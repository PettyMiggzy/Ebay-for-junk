import { requireAccount } from '../_lib/auth'
import { getDb } from '../_lib/db'
import { body, handle, json } from '../_lib/http'
import { setChannel } from '../_lib/service'

export const PUT = (req: Request) =>
  handle(async () => {
    const db = getDb()
    return json({ channel: await setChannel(db, await requireAccount(req, db), await body(req)) })
  })
