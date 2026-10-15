import { getDb } from './_lib/db.js'
import { handle } from './_lib/http.js'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const page = (title: string, body: string, status = 200) =>
  new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title><style>body{background:#000;color:#fff;font:18px/1.5 system-ui,sans-serif;margin:0;padding:24px;max-width:520px}h1{color:#39ff14}button{background:#39ff14;border:0;border-radius:8px;padding:14px 20px;font:700 18px system-ui;cursor:pointer}a{color:#39ff14}</style></head><body><h1>${title}</h1>${body}</body></html>`, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } })

const read = async (req: Request) => {
  const u = new URL(req.url).searchParams
  let a = u.get('a') ?? ''
  let t = u.get('t') ?? ''
  if (req.method === 'POST' && !a) {
    const form = await req.formData().catch(() => null)
    a = String(form?.get('a') ?? '')
    t = String(form?.get('t') ?? '')
  }
  return { a, t }
}

/** GET shows a button (so an email scanner that opens links cannot unsubscribe anyone by accident). */
export const GET = (req: Request) =>
  handle(async () => {
    const { a, t } = await read(req)
    if (!UUID.test(a) || !/^[0-9a-f]{64}$/.test(t)) return page('That link did not work', '<p>The link is incomplete. You can turn email alerts off in your account instead.</p>', 400)
    return page('Stop these emails?', `<p>Tap the button and we will stop sending you alert emails.</p><form method="post" action="/api/unsubscribe?a=${a}&amp;t=${t}"><button type="submit">Stop the emails</button></form>`)
  })

/** POST does it. Mail apps' one-tap unsubscribe (List-Unsubscribe-Post) sends POST straight here. */
export const POST = (req: Request) =>
  handle(async () => {
    const { a, t } = await read(req)
    if (!UUID.test(a) || !/^[0-9a-f]{64}$/.test(t)) return page('That link did not work', '<p>The link is incomplete. You can turn email alerts off in your account instead.</p>', 400)
    const ok = (await getDb().query<{ ok: boolean }>('select jj.unsubscribe_email($1,$2) as ok', [a, t]))[0].ok
    return ok ? page('You are unsubscribed', '<p>We will not send you alert emails any more. You can turn them back on in your account.</p>') : page('That link did not work', '<p>The link is not valid any more. You can turn email alerts off in your account instead.</p>', 400)
  })
