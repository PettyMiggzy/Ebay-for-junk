import { getDb } from '../_lib/db.js'
import { handle, json } from '../_lib/http.js'
import { listDumpsters } from '../_lib/service.js'

/** Public list of published dumpster companies. */
export const GET = (req: Request) =>
  handle(async () => {
    const u = new URL(req.url).searchParams
    const yards = Number(u.get('yards') ?? 0)
    return json({ companies: await listDumpsters(getDb(), { metro: u.get('metro'), yards: Number.isInteger(yards) && yards > 0 ? yards : null }) })
  })
