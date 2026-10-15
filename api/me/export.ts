import { requireAccount } from '../_lib/auth.js'
import { getDb } from '../_lib/db.js'
import { handle } from '../_lib/http.js'
import { jobsCsv } from '../_lib/service.js'

/** GET: my jobs as a spreadsheet (CSV). It is the person's own data, so it is free on every plan. */
export const GET = (req: Request) =>
  handle(async () => {
    const db = getDb()
    const csv = await jobsCsv(db, await requireAccount(req, db))
    return new Response(csv, { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="junk-junkies-my-jobs.csv"', 'cache-control': 'no-store' } })
  })
