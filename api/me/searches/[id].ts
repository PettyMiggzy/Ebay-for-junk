import { requireAccount } from '../../_lib/auth.js'
import { getDb } from '../../_lib/db.js'
import { handle, idAt, json } from '../../_lib/http.js'
import { removeSearch, setSearchAlerts } from '../../_lib/service.js'
import { body } from '../../_lib/http.js'

export const DELETE = (req: Request) =>
  handle(async () => {
    const db = getDb()
    return json(await removeSearch(db, await requireAccount(req, db), idAt(req, 3)))
  })

/** PUT {alerts: true|false}: email me new jobs that match this saved search. */
export const PUT = (req: Request) =>
  handle(async () => {
    const db = getDb()
    return json(await setSearchAlerts(db, await requireAccount(req, db), idAt(req, 3), await body(req)))
  })
