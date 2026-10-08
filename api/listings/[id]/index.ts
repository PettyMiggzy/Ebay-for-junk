import { getDb } from '../../_lib/db.js'
import { handle, idAt, json } from '../../_lib/http.js'
import { getListing } from '../../_lib/service.js'

export const GET = (req: Request) => handle(async () => json({ listing: await getListing(getDb(), idAt(req, 2)) }))
