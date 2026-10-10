import { handleEvent, verifySignature } from '../_lib/billing.js'
import { getDb } from '../_lib/db.js'
import { handle, json } from '../_lib/http.js'
import { ApiError } from '../_lib/errors.js'

/** Stripe calls this. Nothing is trusted until the signature on the raw body checks out. */
export const POST = (req: Request) =>
  handle(async () => {
    const raw = await req.text()
    if (raw.length > 1_000_000 || !verifySignature(raw, req.headers.get('stripe-signature'), process.env.STRIPE_WEBHOOK_SECRET)) throw new ApiError(400, 'bad_signature', 'Bad signature.')
    let ev: any
    try { ev = JSON.parse(raw) } catch { throw new ApiError(400, 'bad_json', 'Bad body.') }
    if (typeof ev?.id !== 'string' || typeof ev?.type !== 'string' || !ev.data?.object) throw new ApiError(400, 'bad_json', 'Bad body.')
    return json({ received: true, result: await handleEvent(getDb(), ev) })
  })
