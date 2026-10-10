import { getDb } from '../../_lib/db.js'
import { handle, idAt, json } from '../../_lib/http.js'
import { getDumpster } from '../../_lib/service.js'

export const GET = (req: Request) => handle(async () => json({ company: await getDumpster(getDb(), idAt(req, 2)) }))
