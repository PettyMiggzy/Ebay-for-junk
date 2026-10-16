import { getDb } from './_lib/db.js'
import { handle, json } from './_lib/http.js'

/** GET: launch settings the website needs (is bidding free right now, and when do subscriptions start). */
export const GET = (_req: Request) =>
  handle(async () => {
    const rows = await getDb().query<{ key: string; value: string }>("select key, value from jj.settings where key in ('launch_free','subscriptions_start','billing_open','billing_provider')")
    const v = Object.fromEntries(rows.map((r) => [r.key, r.value]))
    return json({ launchFree: v.launch_free === '1', subscriptionsStart: v.subscriptions_start || null, billingOpen: v.billing_open === '1', billingProvider: v.billing_provider === 'stripe' ? 'stripe' : 'square', contactEmail: process.env.SUPPORT_EMAIL || null })
  })
