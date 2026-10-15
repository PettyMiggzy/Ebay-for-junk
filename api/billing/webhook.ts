import { handleEvent, verifySignature } from '../_lib/billing.js'
import { getDb } from '../_lib/db.js'
import { handle, json } from '../_lib/http.js'
import { ApiError } from '../_lib/errors.js'
import { handleSquareEvent, squareWebhookUrl, verifySquareSignature } from '../_lib/square.js'

/** Square (and the dormant Stripe setup) call this. Nothing is trusted until the signature on the raw body checks out. */
export const POST = (req: Request) =>
  handle(async () => {
    const raw = await req.text()
    if (raw.length > 1_000_000) throw new ApiError(400, 'bad_signature', 'Bad signature.')
    const squareSig = req.headers.get('x-square-hmacsha256-signature')
    const ok = squareSig !== null
      ? verifySquareSignature(raw, squareSig, process.env.SQUARE_WEBHOOK_SIGNATURE_KEY, squareWebhookUrl())
      : verifySignature(raw, req.headers.get('stripe-signature'), process.env.STRIPE_WEBHOOK_SECRET)
    if (!ok) throw new ApiError(400, 'bad_signature', 'Bad signature.')
    let ev: any
    try { ev = JSON.parse(raw) } catch { throw new ApiError(400, 'bad_json', 'Bad body.') }
    if (squareSig !== null) return json({ received: true, result: await handleSquareEvent(getDb(), ev) })
    if (typeof ev?.id !== 'string' || typeof ev?.type !== 'string' || !ev.data?.object) throw new ApiError(400, 'bad_json', 'Bad body.')
    return json({ received: true, result: await handleEvent(getDb(), ev) })
  })
