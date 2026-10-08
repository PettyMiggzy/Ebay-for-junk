import { getDb } from '../../_lib/db'
import { handle, idAt, json } from '../../_lib/http'
import { getListing } from '../../_lib/service'

export const GET = (req: Request) => handle(async () => json({ listing: await getListing(getDb(), idAt(req, 2)) }))
