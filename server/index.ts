/**
 * Self-hosted server: runs the same /api handlers that Vercel runs, serves the built website, and closes finished
 * auctions every minute. Use it on your own machine (for example a DigitalOcean droplet) instead of Vercel + Neon.
 *
 *   npm run build && npm run build:server && node build-server/server/index.js
 *
 * Put it behind a reverse proxy that does HTTPS (see Caddyfile) and bind it to localhost, because the chat rate limit
 * trusts the x-forwarded-for header the proxy sets.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { existsSync, readdirSync, statSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { dirname, extname, join, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { getDb, type Db } from '../api/_lib/db.js'
import { closeExpired } from '../api/_lib/service.js'
import { endUnpaidPlans } from '../api/_lib/square.js'
import { drainOnce, drainSystemMail, mailConfig, makeSender } from '../api/_lib/mail.js'
import { drainPush, loadServiceAccount, makeFcmSender } from '../api/_lib/push.js'

type Handler = (req: Request) => Response | Promise<Response>
interface Route { pattern: RegExp; weight: number; mod: Record<string, Handler>; file: string }

const METHODS = ['GET', 'POST', 'PUT', 'DELETE']
const MAX_BODY = 1_500_000 // photos are uploaded as links, so a job post is tiny; this blocks floods
const here = dirname(fileURLToPath(import.meta.url))

/** Turn api/listings/[id]/bids.ts into /api/listings/:id/bids, the way Vercel does. Static segments win over dynamic ones. */
export async function loadRoutes(apiDir: string): Promise<Route[]> {
  const out: Route[] = []
  const walk = async (dir: string, parts: string[]) => {
    for (const name of readdirSync(dir)) {
      if (name === '_lib') continue
      const full = join(dir, name)
      if (statSync(full).isDirectory()) { await walk(full, [...parts, name]); continue }
      if (!/\.(js|ts)$/.test(name) || name.endsWith('.d.ts')) continue
      const base = name.replace(/\.(js|ts)$/, '')
      const segs = base === 'index' ? parts : [...parts, base]
      const mod = (await import(pathToFileURL(full).href)) as Record<string, Handler>
      const pattern = new RegExp('^/api/' + segs.map((s) => (/^\[.+\]$/.test(s) ? '[^/]+' : s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).join('/') + '/?$')
      out.push({ pattern, weight: segs.filter((s) => /^\[.+\]$/.test(s)).length, mod, file: full })
    }
  }
  await walk(apiDir, [])
  return out.sort((a, b) => a.weight - b.weight)
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon', '.mp4': 'video/mp4',
  '.webm': 'video/webm', '.woff2': 'font/woff2', '.woff': 'font/woff', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml', '.webmanifest': 'application/manifest+json',
}

const SECURITY: Record<string, string> = {
  'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
}

/**
 * The pages the website really has (keep in step with src/App.tsx; tests/server.test.ts checks every route there is accepted).
 * Anything else still gets the app (so the friendly "dead end" page shows) but with a real 404 status, so search engines do not index it.
 */
export const APP_ROUTE = /^\/(?:jobs|join|signin|verify|reset|post|dashboard|account|haulers|pricing|for-haulers|get-bids|dumpsters|terms|privacy|delete-account|job\/[^/]+|my\/[^/]+|hauler\/[^/]+|dumpsters\/[^/]+|junk-removal\/[^/]+|dump-sites\/[^/]+)\/?$/
export const isAppRoute = (pathname: string) => pathname === '/' || APP_ROUTE.test(pathname)

const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/**
 * When someone shares a job link, the chat app or social site reads its preview from the page head without running any JavaScript.
 * So for /job/<id> the server writes that job's title, short description and first photo into the head. Only public job fields are used
 * (nothing about the person who posted it), and every value is HTML-escaped. Needs SITE_URL, because previews need absolute addresses.
 */
export async function jobPreviewHtml(html: string, db: Db, id: string, site: string): Promise<string> {
  if (!site || !/^[0-9a-f-]{36}$/i.test(id)) return html
  const r = (await db.query<{ title: string; description: string; city: string; region: string; get_it_now_cents: number; low_cents: number | null; photo: string | null; status: string }>(
    `select l.title, l.description, m.city, m.region, l.get_it_now_cents, (select min(b.amount_cents) from jj.bids b where b.listing_id = l.id) as low_cents,
            (select url from jj.listing_photos p where p.listing_id = l.id order by position limit 1) as photo, l.status
       from jj.listings l join jj.metros m on m.id = l.metro_id where l.id = $1 and not l.hidden`, [id]).catch(() => []))[0]
  if (!r) return html
  const cents = r.low_cents ?? r.get_it_now_cents
  const price = cents % 100 ? (cents / 100).toFixed(2) : String(cents / 100)
  const title = `${r.title} in ${r.city}, ${r.region} | Junk Junkies`
  const desc = `${r.status === 'open' ? `Haulers are bidding: now $${price}. ` : ''}${r.description.replace(/\s+/g, ' ').slice(0, 140)}`
  const url = `${site}/job/${id}`
  const image = r.photo ? (/^https?:\/\//.test(r.photo) ? r.photo : site + r.photo) : `${site}/img/og.jpg`
  const swap = (h: string, re: RegExp, to: string) => h.replace(re, () => to)
  let h = html
  h = swap(h, /<title>[^<]*<\/title>/, `<title>${esc(title)}</title>`)
  h = swap(h, /<meta name="description" content="[^"]*" \/>/, `<meta name="description" content="${esc(desc)}" />`)
  h = swap(h, /<meta property="og:title" content="[^"]*" \/>/, `<meta property="og:title" content="${esc(title)}" />`)
  h = swap(h, /<meta property="og:description" content="[^"]*" \/>/, `<meta property="og:description" content="${esc(desc)}" />`)
  h = swap(h, /<meta property="og:url" content="[^"]*" \/>/, `<meta property="og:url" content="${esc(url)}" />`)
  h = swap(h, /<meta property="og:image" content="[^"]*" \/>/, `<meta property="og:image" content="${esc(image)}" />`)
  h = swap(h, /<meta name="twitter:title" content="[^"]*" \/>/, `<meta name="twitter:title" content="${esc(title)}" />`)
  h = swap(h, /<meta name="twitter:description" content="[^"]*" \/>/, `<meta name="twitter:description" content="${esc(desc)}" />`)
  h = swap(h, /<meta name="twitter:image" content="[^"]*" \/>/, `<meta name="twitter:image" content="${esc(image)}" />`)
  h = swap(h, /<link rel="canonical" href="[^"]*" \/>/, `<link rel="canonical" href="${esc(url)}" />`)
  return h
}

/**
 * One byte range from a Range header. null = no usable Range header (send the whole file); 'bad' = a range that starts past the end (416).
 * iPhones will not play a video unless the server answers byte-range requests, so the static files must support them.
 */
export function parseRange(header: string | undefined, size: number): { start: number; end: number } | 'bad' | null {
  const m = header ? /^bytes=(\d*)-(\d*)$/.exec(header.trim()) : null
  if (!m || (m[1] === '' && m[2] === '')) return null           // missing, malformed or several ranges: just send everything
  let start: number, end: number
  if (m[1] === '') {
    const n = Number(m[2])
    if (n === 0) return 'bad'
    start = Math.max(0, size - n); end = size - 1
  } else {
    start = Number(m[1]); end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1)
  }
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= size || start > end) return 'bad'
  return { start, end }
}

/** Resolve a URL path to a file inside root, or null. Blocks "..", encoded slashes and NUL bytes. */
export function safeFile(root: string, pathname: string): string | null {
  let p: string
  try { p = decodeURIComponent(pathname) } catch { return null }
  if (p.includes('\0') || p.includes('\\')) return null
  const full = resolve(root, '.' + (p.startsWith('/') ? p : '/' + p))
  if (full !== root && !full.startsWith(root + sep)) return null
  return full
}

async function readBody(req: IncomingMessage): Promise<Buffer | 'too_big'> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const c of req) {
    size += (c as Buffer).length
    if (size <= MAX_BODY) chunks.push(c as Buffer)
    else if (size > MAX_BODY * 20) { req.destroy(); return 'too_big' } // keep reading a little so the sender sees our answer, then hang up on a real flood
  }
  return size > MAX_BODY ? 'too_big' : Buffer.concat(chunks)
}

export interface AppOptions { apiDir?: string; staticDir?: string; jobs?: boolean; db?: Db }

export async function createApp(opts: AppOptions = {}): Promise<Server & { stopJobs: () => void }> {
  const apiDir = resolve(opts.apiDir ?? join(here, '..', 'api'))
  const staticDir = resolve(opts.staticDir ?? process.env.STATIC_DIR ?? join(here, '..', '..', 'dist'))
  const routes = await loadRoutes(apiDir)
  const send = (res: ServerResponse, status: number, body: string | Buffer, type: string, extra: Record<string, string> = {}) => {
    res.writeHead(status, { 'content-type': type, ...SECURITY, ...extra })
    res.end(body)
  }
  const sendJson = (res: ServerResponse, status: number, data: unknown, extra: Record<string, string> = {}) =>
    send(res, status, JSON.stringify(data), 'application/json', { 'cache-control': 'no-store', ...extra })

  const server = createServer(async (nreq, res) => {
    try {
      const host = nreq.headers.host ?? 'localhost'
      let url: URL
      try { url = new URL(nreq.url ?? '/', `http://${host}`) } catch { return sendJson(res, 400, { error: 'bad_request', message: 'That request could not be understood.' }) }
      const method = (nreq.method ?? 'GET').toUpperCase()
      if (url.pathname === '/healthz') return sendJson(res, 200, { ok: true })

      if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
        const route = routes.find((r) => r.pattern.test(url.pathname))
        if (!route) return sendJson(res, 404, { error: 'not_found', message: 'Not found.' })
        const handler = route.mod[method]
        if (!handler) {
          const allow = METHODS.filter((m) => route.mod[m]).join(', ')
          return sendJson(res, 405, { error: 'method_not_allowed', message: 'Method not allowed.' }, { allow })
        }
        let body: Buffer | undefined
        if (method !== 'GET' && method !== 'HEAD') {
          if (Number(nreq.headers['content-length'] ?? 0) > MAX_BODY) return sendJson(res, 413, { error: 'too_big', message: 'That request is too large.' }, { connection: 'close' })
          const b = await readBody(nreq)
          if (b === 'too_big') return sendJson(res, 413, { error: 'too_big', message: 'That request is too large.' })
          body = b
        }
        const headers = new Headers()
        for (const [k, v] of Object.entries(nreq.headers)) if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(', ') : v)
        const response = await handler(new Request(url, { method, headers, body: body && body.length ? new Uint8Array(body) : undefined }))
        const out: Record<string, string | string[]> = { ...SECURITY }
        response.headers.forEach((v, k) => { if (k !== 'set-cookie') out[k] = v })
        const cookies = response.headers.getSetCookie()
        if (cookies.length) out['set-cookie'] = cookies   // each cookie stays its own header
        res.writeHead(response.status, out)
        res.end(Buffer.from(await response.arrayBuffer()))
        return
      }

      if (method !== 'GET' && method !== 'HEAD') return sendJson(res, 405, { error: 'method_not_allowed', message: 'Method not allowed.' }, { allow: 'GET, HEAD' })
      // photos people uploaded: only names we generated, served as the image type we checked when they were saved
      const up = /^\/uploads\/([a-f0-9]{32})\.(jpg|png|webp)$/.exec(url.pathname)
      if (up && process.env.UPLOAD_DIR) {
        const f = join(resolve(process.env.UPLOAD_DIR), `${up[1]}.${up[2]}`)
        if (!existsSync(f)) return send(res, 404, 'Not found', 'text/plain')
        const type = up[2] === 'jpg' ? 'image/jpeg' : up[2] === 'png' ? 'image/png' : 'image/webp'
        return send(res, 200, method === 'HEAD' ? '' : await readFile(f), type, { 'cache-control': 'public, max-age=31536000, immutable', 'content-security-policy': "default-src 'none'; sandbox" })
      }
      const file = safeFile(staticDir, url.pathname)
      if (!file) return send(res, 400, 'Bad request', 'text/plain')
      const tryFiles = [file, join(file, 'index.html')]
      for (const f of tryFiles) {
        if (existsSync(f) && statSync(f).isFile()) {
          const type = MIME[extname(f).toLowerCase()] ?? 'application/octet-stream'
          const immutable = url.pathname.startsWith('/assets/')
          const cache = { 'cache-control': immutable ? 'public, max-age=31536000, immutable' : f.endsWith('.html') ? 'no-cache' : 'public, max-age=86400', 'accept-ranges': 'bytes' }
          const size = statSync(f).size
          const range = parseRange(nreq.headers.range, size)
          if (range === 'bad') return send(res, 416, '', type, { 'content-range': `bytes */${size}` })
          if (range) {
            const part = (await readFile(f)).subarray(range.start, range.end + 1)
            return send(res, 206, method === 'HEAD' ? '' : part, type, { ...cache, 'content-range': `bytes ${range.start}-${range.end}/${size}`, 'content-length': String(part.length) })
          }
          return send(res, 200, method === 'HEAD' ? '' : await readFile(f), type, cache)
        }
      }
      // anything with a file extension that does not exist is a real 404; app routes fall back to the single page app
      if (extname(url.pathname)) return send(res, 404, 'Not found', 'text/plain')
      const index = join(staticDir, 'index.html')
      if (!existsSync(index)) return send(res, 404, 'Website not built. Run npm run build first.', 'text/plain')
      let page = (await readFile(index)).toString('utf8')
      const jm = /^\/job\/([^/]+)\/?$/.exec(url.pathname)
      if (jm) page = await jobPreviewHtml(page, opts.db ?? getDb(), jm[1], (process.env.SITE_URL ?? '').replace(/\/$/, ''))
      return send(res, isAppRoute(url.pathname) ? 200 : 404, method === 'HEAD' ? '' : page, MIME['.html'], { 'cache-control': 'no-cache' })
    } catch (e) {
      console.error('request failed', e instanceof Error ? e.message : e) // never send internals to the browser
      if (!res.headersSent) sendJson(res, 500, { error: 'server_error', message: 'Something went wrong on our side.' })
      else res.end()
    }
  })

  // finished auctions are closed (and quiet-job nudges and digests queued) once a minute
  let timer: NodeJS.Timeout | undefined
  if (opts.jobs ?? true) {
    timer = setInterval(() => closeExpired(opts.db ?? getDb()).catch((e) => console.error('close job failed', e instanceof Error ? e.message : e)), 60_000)
    timer.unref()
  }
  // plans whose card keeps failing are ended once an hour (Square leaves such subscriptions ACTIVE)
  let payTimer: NodeJS.Timeout | undefined
  if (opts.jobs ?? true) {
    payTimer = setInterval(() => endUnpaidPlans(opts.db ?? getDb()).catch((e) => console.error('payment check failed', e instanceof Error ? e.message : e)), 3_600_000)
    payTimer.unref()
  }
  // queued emails go out every 15 seconds when an SMTP account is configured (SMTP_HOST, SMTP_USER, SMTP_PASS, MAIL_FROM)
  let mailTimer: NodeJS.Timeout | undefined
  const mc = opts.jobs ?? true ? mailConfig() : null
  if (mc) {
    const send = makeSender(mc)
    const env = { site: (process.env.SITE_URL ?? '').replace(/\/$/, ''), name: process.env.SITE_NAME ?? 'Junk Junkies', address: process.env.MAIL_FOOTER_ADDRESS || '6516 Tampa Lane, Indianapolis, IN 46241' }   // a postal address is required in marketing email; this is the one in the Terms
    let busy = false
    mailTimer = setInterval(() => {
      if (busy) return
      busy = true
      drainSystemMail(opts.db ?? getDb(), send).then(() => drainOnce(opts.db ?? getDb(), send, env)).catch((e) => console.error('email job failed', e instanceof Error ? e.message : e)).finally(() => { busy = false })
    }, 15_000)
    mailTimer.unref()
    console.log(`email sending is on (${mc.host}:${mc.port})`)
  } else if (opts.jobs ?? true) console.log('email sending is off: set SMTP_HOST, SMTP_USER, SMTP_PASS and MAIL_FROM to turn it on')
  // phone notifications go out every 15 seconds when the Firebase service account is configured (FCM_SERVICE_ACCOUNT_FILE)
  let pushTimer: NodeJS.Timeout | undefined
  const fcm = opts.jobs ?? true ? loadServiceAccount() : null
  if (fcm) {
    const sendPush = makeFcmSender(fcm)
    const penv = { site: (process.env.SITE_URL ?? '').replace(/\/$/, ''), name: process.env.SITE_NAME ?? 'Junk Junkies' }
    let pbusy = false
    pushTimer = setInterval(() => {
      if (pbusy) return
      pbusy = true
      drainPush(opts.db ?? getDb(), sendPush, penv).catch((e) => console.error('push job failed', e instanceof Error ? e.message : e)).finally(() => { pbusy = false })
    }, 15_000)
    pushTimer.unref()
    console.log('phone notifications are on')
  }
  return Object.assign(server, { stopJobs: () => { if (timer) clearInterval(timer); if (mailTimer) clearInterval(mailTimer); if (pushTimer) clearInterval(pushTimer); if (payTimer) clearInterval(payTimer) } })
}

// start when run directly (not when imported by tests)
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const port = Number(process.env.PORT ?? 3000)
  const host = process.env.HOST ?? '127.0.0.1'
  createApp().then((s) => s.listen(port, host, () => console.log(`Junk Junkies listening on http://${host}:${port}`)))
}
