import { requireAccount } from '../_lib/auth.js'
import { getDb } from '../_lib/db.js'
import { body, handle, json } from '../_lib/http.js'
import { updateHaulerProfile } from '../_lib/service.js'

/** PUT {bio, services, states, insured, licensed, fleet}: edit the public hauler profile. */
export const PUT = (req: Request) =>
  handle(async () => {
    const db = getDb()
    return json({ profile: await updateHaulerProfile(db, await requireAccount(req, db), await body(req)) })
  })
