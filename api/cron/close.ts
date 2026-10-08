import { getDb } from '../_lib/db.js'
import { ApiError } from '../_lib/errors.js'
import { handle, json } from '../_lib/http.js'
import { closeExpired } from '../_lib/service.js'

// Call on a schedule (Vercel Cron on a Pro plan, or any external pinger). Protected by CRON_SECRET.
export const GET = (req: Request) =>
  handle(async () => {
    const secret = process.env.CRON_SECRET
    if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) throw new ApiError(401, 'unauthorized', 'Unauthorized.')
    return json({ closed: await closeExpired(getDb()) })
  })
