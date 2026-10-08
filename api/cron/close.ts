import { getDb } from '../_lib/db'
import { ApiError } from '../_lib/errors'
import { handle, json } from '../_lib/http'
import { closeExpired } from '../_lib/service'

// Call on a schedule (Vercel Cron on a Pro plan, or any external pinger). Protected by CRON_SECRET.
export const GET = (req: Request) =>
  handle(async () => {
    const secret = process.env.CRON_SECRET
    if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) throw new ApiError(401, 'unauthorized', 'Unauthorized.')
    return json({ closed: await closeExpired(getDb()) })
  })
