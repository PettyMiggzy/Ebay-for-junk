import { handle, json } from './_lib/http.js'

/** POST {message, stack, path}: the website reports a crash so we can see it in the server log. Short, throttled, and never stored. */
const seen = new Map<string, number[]>()
export const POST = (req: Request) =>
  handle(async () => {
    const ip = (req.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'unknown').slice(0, 64)
    const now = Date.now()
    const recent = (seen.get(ip) ?? []).filter((t) => now - t < 3600_000)
    if (seen.size > 5000) seen.clear()
    if (recent.length >= 20) return json({ ok: true })       // quietly drop the flood, the person gets no error
    seen.set(ip, [...recent, now])
    let b: Record<string, unknown> = {}
    try { const j = JSON.parse((await req.text()).slice(0, 8000)); if (j && typeof j === 'object') b = j } catch { /* not JSON: log nothing useful */ }
    const t = (v: unknown, n: number) => String(typeof v === 'string' ? v : '').replace(new RegExp('[\\u0000-\\u001f\\u007f\\u2028\\u2029]+', 'g'), ' ').slice(0, n)
    console.error('website error:', JSON.stringify({ message: t(b.message, 300), path: t(b.path, 120), stack: t(b.stack, 1500), ua: t(req.headers.get('user-agent'), 160) }))
    return json({ ok: true })
  })
