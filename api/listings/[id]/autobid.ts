import { requireAccount } from '../../_lib/auth.js'
import { getDb } from '../../_lib/db.js'
import { body, handle, idAt, json } from '../../_lib/http.js'
import { removeAutoBid, setAutoBid } from '../../_lib/service.js'

/** PUT {floor_cents}: keep me in the lead on this job, but never bid below this price. */
export const PUT = (req: Request) =>
  handle(async () => {
    const db = getDb()
    const me = await requireAccount(req, db)
    return json({ autobid: await setAutoBid(db, me, idAt(req, 2), await body(req)) })
  })

export const DELETE = (req: Request) =>
  handle(async () => {
    const db = getDb()
    return json(await removeAutoBid(db, await requireAccount(req, db), idAt(req, 2)))
  })
