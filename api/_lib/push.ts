/**
 * Phone notifications through Firebase Cloud Messaging (HTTP v1). Needs the Firebase service account on the server:
 *   FCM_SERVICE_ACCOUNT_FILE   path to the service account JSON (or FCM_SERVICE_ACCOUNT with the JSON itself)
 * The access token comes from a signed JWT (Google's documented service account flow), no extra package.
 * Sending never blocks anything else: a failed push is retried like an email, and a phone that Firebase says no longer exists is forgotten.
 */
import { createSign } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type { Db } from './db.js'
import { ApiError } from './errors.js'
import { render, type RenderEnv } from './mail.js'

type Fetch = typeof fetch
let fetcher: Fetch = (...a) => fetch(...a)
/** Tests replace the network with a fake Firebase. */
export const setPushFetch = (f: Fetch | null) => { fetcher = f ?? ((...a) => fetch(...a)) }

interface ServiceAccount { project_id: string; client_email: string; private_key: string }
export function loadServiceAccount(env = process.env): ServiceAccount | null {
  try {
    const raw = env.FCM_SERVICE_ACCOUNT ?? (env.FCM_SERVICE_ACCOUNT_FILE ? readFileSync(env.FCM_SERVICE_ACCOUNT_FILE, 'utf8') : '')
    if (!raw) return null
    const j = JSON.parse(raw)
    return typeof j.project_id === 'string' && typeof j.client_email === 'string' && typeof j.private_key === 'string' ? j : null
  } catch (e) {
    // set but unusable: say so in the log (nothing secret in the message), otherwise phone notifications just never arrive
    if (env.FCM_SERVICE_ACCOUNT || env.FCM_SERVICE_ACCOUNT_FILE) console.error('Phone notifications are OFF: the Firebase service account could not be read.', (e as Error).message.replace(/\{[\s\S]*/, '').slice(0, 120))
    return null
  }
}

const b64u = (b: Buffer | string) => Buffer.from(b).toString('base64url')
let cached: { token: string; until: number } | null = null
async function accessToken(sa: ServiceAccount): Promise<string> {
  if (cached && cached.until > Date.now() + 60_000) return cached.token
  const now = Math.floor(Date.now() / 1000)
  const head = b64u(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const claims = b64u(JSON.stringify({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3300 }))
  const sig = createSign('RSA-SHA256').update(`${head}.${claims}`).sign(sa.private_key).toString('base64url')
  const res = await fetcher('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `grant_type=${encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer')}&assertion=${head}.${claims}.${sig}` })
  const j = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number }
  if (!res.ok || !j.access_token) throw new Error('could not get a Firebase access token')
  cached = { token: j.access_token, until: Date.now() + (j.expires_in ?? 3600) * 1000 }
  return j.access_token
}

export interface PushMessage { title: string; body: string; url: string }
/** 'ok', or 'gone' when Firebase says this phone's token no longer exists (HTTP 404: the app was removed or reset). */
export type PushSender = (token: string, m: PushMessage) => Promise<'ok' | 'gone'>
export function makeFcmSender(sa: ServiceAccount): PushSender {
  return async (token, m) => {
    const res = await fetcher(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(sa.project_id)}/messages:send`, {
      method: 'POST',
      headers: { authorization: `Bearer ${await accessToken(sa)}`, 'content-type': 'application/json' },
      body: JSON.stringify({ message: { token, notification: { title: m.title, body: m.body }, data: { url: m.url } } }),
    })
    if (res.ok) return 'ok'
    if (res.status === 404) return 'gone'
    throw new Error(`push service said ${res.status}`)
  }
}

const MINE = new Set(['new_bid', 'awarded', 'new_offer', 'quiet', 'digest', 'job_reopened', 'choose', 'adjustment_request', 'adjustment_answer'])
/** The page a tap opens, always a path on our own site. */
export function pushPath(kind: string, p: Record<string, any>): string {
  if (kind === 'dumpster_lead') return '/dashboard'
  const id = String(p.listing_id ?? '')
  if (!/^[0-9a-f-]{36}$/i.test(id)) return '/dashboard'
  return `${MINE.has(kind) ? '/my/' : '/job/'}${id}`
}

export interface PushResult { sent: number; failed: number; retry: number; skipped: number }
/** Send queued phone notifications. Same safety as email: claimed before sending, 3 tries, nothing stuck. */
export async function drainPush(db: Db, send: PushSender, env: RenderEnv, limit = 20): Promise<PushResult> {
  const r: PushResult = { sent: 0, failed: 0, retry: 0, skipped: 0 }
  await db.query("update jj.notification_queue set status = 'pending' where status = 'sending' and channel = 'push' and claimed_at < now() - interval '10 minutes'")
  const rows = await db.query<{ id: number; account_id: string; kind: string; payload: Record<string, any>; attempts: number }>(
    `with pick as (select id from jj.notification_queue where status = 'pending' and channel = 'push' and next_try <= now() order by id limit $1 for update skip locked)
     update jj.notification_queue q set status = 'sending', claimed_at = now(), attempts = q.attempts + 1 from pick where q.id = pick.id
     returning q.id, q.account_id, q.kind, q.payload, q.attempts`, [limit])
  for (const row of rows) {
    const msg = render(row.kind, row.payload, env)
    const tokens = (await db.query<{ token: string }>('select token from jj.push_tokens where account_id = $1 order by last_seen desc limit 5', [row.account_id])).map((t) => t.token)
    if (!msg || !tokens.length) {
      await db.query("update jj.notification_queue set status = 'failed', last_error = $2 where id = $1", [row.id, msg ? 'no phone registered' : 'no message for this kind'])
      r.skipped++
      continue
    }
    const title = msg.subject.slice(0, 80)
    const body = msg.text.split('\n\n')[0].replace(/\s+/g, ' ').slice(0, 140)
    let ok = 0
    let lastErr = ''
    for (const t of tokens) {
      try {
        const out = await send(t, { title, body, url: pushPath(row.kind, row.payload) })
        if (out === 'ok') ok++
        else await db.query('delete from jj.push_tokens where token = $1', [t])
      } catch (e) { lastErr = (e instanceof Error ? e.message : String(e)).slice(0, 300) }
    }
    if (ok > 0 || !lastErr) {
      await db.query("update jj.notification_queue set status = $2, sent_at = now(), last_error = null where id = $1", [row.id, ok > 0 ? 'sent' : 'failed'])
      ok > 0 ? r.sent++ : r.skipped++
    } else {
      const giveUp = row.attempts >= 3
      await db.query("update jj.notification_queue set status = $2, last_error = $3, next_try = now() + make_interval(mins => $4) where id = $1", [row.id, giveUp ? 'failed' : 'pending', lastErr, row.attempts * 2])
      giveUp ? r.failed++ : r.retry++
    }
  }
  return r
}

const TOKEN = /^[A-Za-z0-9:_\-.]{20,4096}$/
/** A phone says "send me notifications". The same token on another account moves to the new one. */
export async function registerPush(db: Db, accountId: string, b: Record<string, unknown>) {
  if (typeof b.token !== 'string' || !TOKEN.test(b.token)) throw new ApiError(400, 'bad_token', 'That phone could not be registered.')
  if (b.platform !== 'android' && b.platform !== 'ios') throw new ApiError(400, 'bad_token', 'That phone could not be registered.')
  await db.query(`insert into jj.push_tokens (token, account_id, platform) values ($1,$2,$3)
    on conflict (token) do update set account_id = excluded.account_id, platform = excluded.platform, last_seen = now()`, [b.token, accountId, b.platform])
  // at most 5 phones per account: the oldest are dropped
  await db.query('delete from jj.push_tokens where account_id = $1 and token not in (select token from jj.push_tokens where account_id = $1 order by last_seen desc limit 5)', [accountId])
  return { ok: true }
}
export async function unregisterPush(db: Db, accountId: string, b: Record<string, unknown>) {
  if (typeof b.token === 'string') await db.query('delete from jj.push_tokens where token = $1 and account_id = $2', [b.token, accountId])
  else await db.query('delete from jj.push_tokens where account_id = $1', [accountId])
  return { ok: true }
}
