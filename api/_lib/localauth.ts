/**
 * Built-in sign-in: email + password, with a random session token in an HttpOnly cookie.
 * Used when no outside sign-in provider is configured. Not tied to any vendor.
 *
 * What it does on purpose:
 *  - passwords are stored only as salted scrypt hashes (Node's built-in crypto, no extra packages)
 *  - session tokens are 256 random bits; only their SHA-256 is stored, so a database leak gives no working sessions
 *  - wrong email and wrong password give the same answer and take similar time
 *  - guesses are throttled per email and per IP address, signups per IP address
 *  - cookie sessions only work for requests that come from this site (Origin check), which blocks cross-site request forgery
 * What it does not do yet: confirm an email address or reset a forgotten password. Both need email sending,
 * which is not connected. Until then an account holder who forgets the password needs help from support.
 */
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import type { Db } from './db.js'
import { ApiError, fromDbError } from './errors.js'
import { plainText } from './http.js'
import { screenBody } from './content.js'

export const COOKIE = 'jj_session'
/** The exact wording a person agrees to when they tick the email box at sign-up. It is stored with the consent record. */
export const ALERT_CONSENT_TEXT = 'I agree to receive email alerts from Junk Junkies Marketplace LLC, doing business as Junk Junkies (6516 Tampa Lane, Indianapolis, IN 46241, junkjunkiesmarket.online) about new jobs and my bids. I can unsubscribe at any time with the link in any email or in my account settings.'   // identical to EMAIL_CONSENT in src/lib/legal.ts (tests/legal.test.ts checks)
const SESSION_DAYS = 30
const MAX_SESSIONS = 10
const SCRYPT = { N: 32768, r: 8, p: 1, keylen: 32, maxmem: 96 * 1024 * 1024 }

const scryptAsync = (pw: string, salt: Buffer, keylen: number, opts: object) =>
  new Promise<Buffer>((res, rej) => scrypt(pw, salt, keylen, opts, (e, k) => (e ? rej(e) : res(k))))

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16)
  const key = await scryptAsync(pw, salt, SCRYPT.keylen, SCRYPT)
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${key.toString('base64')}`
}

export async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const [alg, N, r, p, salt, hash] = stored.split('$')
  if (alg !== 'scrypt' || !salt || !hash) return false
  const want = Buffer.from(hash, 'base64')
  const got = await scryptAsync(pw, Buffer.from(salt, 'base64'), want.length, { N: +N, r: +r, p: +p, maxmem: SCRYPT.maxmem })
  return got.length === want.length && timingSafeEqual(got, want)
}

let dummy: Promise<string> | null = null
/** A real hash to compare against when the email is unknown, so unknown and known emails take the same time. */
const dummyHash = () => (dummy ??= hashPassword('not-a-real-password-' + randomBytes(8).toString('hex')))

// A short list of the passwords everyone tries first. This is a floor, not a full breach check.
const COMMON = new Set(['password1234', '1234567890', 'qwertyuiop', 'password123', 'iloveyou123', 'letmein1234', 'welcome1234', '0123456789', 'abcdefghij', 'passw0rd123', 'admin12345', 'junkjunkies', 'junkjunkies1'])

export function checkPassword(pw: unknown, email: string): string {
  if (typeof pw !== 'string') throw new ApiError(400, 'weak_password', 'Enter a password.')
  const p = pw.normalize('NFKC')
  if (p.length < 10) throw new ApiError(400, 'weak_password', 'Use at least 10 characters.')
  if (p.length > 128 || Buffer.byteLength(p) > 512) throw new ApiError(400, 'weak_password', 'That password is too long (128 characters at most).')
  if (COMMON.has(p.toLowerCase()) || /^(.)\1+$/.test(p)) throw new ApiError(400, 'weak_password', 'That password is too easy to guess. Pick another.')
  const local = email.split('@')[0].toLowerCase()
  if (local.length >= 4 && p.toLowerCase().includes(local)) throw new ApiError(400, 'weak_password', 'Do not use your email name in your password.')
  return p
}

export function checkEmail(v: unknown): string {
  if (typeof v !== 'string') throw new ApiError(400, 'bad_email', 'Enter a valid email address.')
  const e = v.trim().toLowerCase()
  if (e.length > 254 || !/^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]{2,}$/.test(e)) throw new ApiError(400, 'bad_email', 'Enter a valid email address.')
  return e
}

export const clientIp = (req: Request) => (req.headers.get('x-forwarded-for')?.split(',')[0].trim() || req.headers.get('x-real-ip') || 'unknown').slice(0, 64)

async function attempts(db: Db, key: string, windowSecs: number) {
  const r = await db.query<{ n: number }>('select count(*)::int n from jj.auth_attempts where key = $1 and at > now() - make_interval(secs => $2)', [key, windowSecs])
  return r[0].n
}
const note = (db: Db, key: string) => db.query('insert into jj.auth_attempts (key) values ($1)', [key])
const tooMany = () => new ApiError(429, 'throttled', 'Too many attempts. Wait 15 minutes and try again.')

const sha = (t: string) => createHash('sha256').update(t).digest('hex')

export const isSecure = (req: Request) => new URL(req.url).protocol === 'https:' || req.headers.get('x-forwarded-proto') === 'https'
export const sessionCookie = (token: string, req: Request, maxAge = SESSION_DAYS * 86400) =>
  `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${isSecure(req) ? '; Secure' : ''}`

export function readCookie(req: Request, name = COOKIE): string | null {
  for (const part of (req.headers.get('cookie') ?? '').split(';')) {
    const i = part.indexOf('=')
    if (i > 0 && part.slice(0, i).trim() === name) {
      const v = part.slice(i + 1).trim()
      return v.length > 0 && v.length <= 200 ? v : null
    }
  }
  return null
}

/** Browsers send Origin (or Sec-Fetch-Site) on writes. Cookie sessions only work when the request comes from this same site. */
export function sameSite(req: Request, requireProof: boolean): boolean {
  const origin = req.headers.get('origin')
  const host = req.headers.get('host') ?? new URL(req.url).host
  if (origin) {
    try { return new URL(origin).host === host } catch { return false }
  }
  const fetchSite = req.headers.get('sec-fetch-site')
  if (fetchSite) return fetchSite === 'same-origin' || fetchSite === 'none'
  return !requireProof
}

async function newSession(db: Db, accountId: string): Promise<string> {
  const token = randomBytes(32).toString('base64url')
  await db.query("insert into jj.sessions (account_id, token_hash, expires_at) values ($1, $2, now() + make_interval(days => $3))", [accountId, sha(token), SESSION_DAYS])
  // keep only the newest sessions per account
  await db.query('delete from jj.sessions where account_id = $1 and id not in (select id from jj.sessions where account_id = $1 order by created_at desc limit $2)', [accountId, MAX_SESSIONS])
  return token
}

export async function signup(db: Db, req: Request, b: Record<string, unknown>) {
  screenBody(b)   // display names are public (on bids and in the directory)
  const ip = clientIp(req)
  if ((await attempts(db, `signup-ip:${ip}`, 3600)) >= 10) throw tooMany()
  await note(db, `signup-ip:${ip}`)
  const email = checkEmail(b.email)
  const password = checkPassword(b.password, email)
  if (typeof b.name !== 'string') throw new ApiError(400, 'bad_name', 'Enter your name.')
  if (b.terms !== true) throw new ApiError(400, 'terms_required', 'Agree to the Terms of Service and Privacy Policy to continue.')
  const terms = typeof b.terms_version === 'string' && b.terms_version.length <= 40 ? b.terms_version : 'v4-2026-10'
  const role = b.role === undefined ? 'customer' : b.role
  if (typeof role !== 'string' || !['customer', 'hauler', 'commercial', 'dumpster'].includes(role)) throw new ApiError(400, 'bad_role', 'Choose a valid account type.')
  // the home city decides which jobs a hauler can bid on, so it is checked before anything is created
  let metro: string | null = null
  if (b.metro_id !== undefined && b.metro_id !== null && b.metro_id !== '') {
    if (typeof b.metro_id !== 'string' || !(await db.query('select 1 from jj.metros where id = $1', [b.metro_id.slice(0, 10)]))[0]) throw new ApiError(400, 'bad_city', 'Choose a city from the list.')
    metro = b.metro_id.slice(0, 10)
  }
  // haulers may choose how far they work and get alerts (5 to 25 miles at signup; the plan caps it)
  const radius = role === 'hauler' && typeof b.radius_mi === 'number' && Number.isInteger(b.radius_mi) && b.radius_mi >= 5 && b.radius_mi <= 25 ? b.radius_mi : null
  const hash = await hashPassword(password)
  let account: { id: string; email: string; name: string; role: string }
  try {
    account = (await db.query<typeof account>('select id, email, name, role from jj.create_local_account($1,$2,$3,$4,$5)', [email, plainText(b.name), hash, terms, role]))[0]
  } catch (e) {
    throw fromDbError(e) ?? e
  }
  if (metro) await db.query('update jj.accounts set metro_id = $2 where id = $1', [account.id, metro])
  if (radius) await db.query('update jj.accounts set radius_mi = least($2, jj.tier_radius(jj.effective_tier(tier))) where id = $1', [account.id, radius])
  // email alerts are opt-in. The wording they saw is stored with the consent record. If the plan does not allow email alerts, signing up still works.
  if (b.alerts === true) {
    try {
      await db.query('select * from jj.set_channel($1,$2,$3,$4,$5,$6)', [account.id, 'email', true, email, terms, ALERT_CONSENT_TEXT])
    } catch (e) {
      if (!(fromDbError(e)?.code === 'channel_not_in_plan')) throw e
    }
  }
  try { await sendVerifyEmail(db, account.id) } catch (e) { console.error('verification email not queued', e instanceof Error ? e.message : e) }   // signing up must still work
  return { account, token: await newSession(db, account.id) }
}

export async function login(db: Db, req: Request, b: Record<string, unknown>) {
  const ip = clientIp(req)
  const email = typeof b.email === 'string' ? b.email.trim().toLowerCase().slice(0, 254) : ''
  const password = typeof b.password === 'string' ? b.password.normalize('NFKC') : ''
  if (!email || !password || password.length > 512) throw new ApiError(401, 'invalid_credentials', 'Wrong email or password.')
  // Record the try BEFORE the slow password check, then count: a burst of parallel guesses cannot all read "0 tries so far".
  const mine = await db.query<{ id: number }>('insert into jj.auth_attempts (key) values ($1), ($2) returning id', [`login-email:${email}`, `login-ip:${ip}`])
  if ((await attempts(db, `login-email:${email}`, 900)) > 10 || (await attempts(db, `login-ip:${ip}`, 900)) > 30) throw tooMany()
  const row = (await db.query<{ id: string; password_hash: string; name: string; email: string; role: string }>(
    'select a.id, a.name, a.email, a.role, c.password_hash from jj.accounts a join jj.credentials c on c.account_id = a.id where lower(a.email) = $1',
    [email],
  ))[0]
  const ok = await verifyPassword(password, row?.password_hash ?? (await dummyHash()))
  if (!row || !ok) throw new ApiError(401, 'invalid_credentials', 'Wrong email or password.')
  // a correct password clears the failures for this email and gives back this try's IP count
  await db.query('delete from jj.auth_attempts where key = $1', [`login-email:${email}`])
  await db.query('delete from jj.auth_attempts where id = any($1::bigint[])', [mine.map((r) => r.id)])
  return { account: { id: row.id, email: row.email, name: row.name, role: row.role }, token: await newSession(db, row.id) }
}

/** The account behind the session cookie, or null. */
export async function sessionAccount(db: Db, req: Request): Promise<string | null> {
  const token = readCookie(req)
  if (!token) return null
  const r = await db.query<{ account_id: string }>('update jj.sessions set last_seen = now() where token_hash = $1 and expires_at > now() returning account_id', [sha(token)])
  return r[0]?.account_id ?? null
}

export async function logout(db: Db, req: Request) {
  const token = readCookie(req)
  if (token) await db.query('delete from jj.sessions where token_hash = $1', [sha(token)])
}

export async function changePassword(db: Db, req: Request, accountId: string, b: Record<string, unknown>) {
  const acct = (await db.query<{ email: string; password_hash: string }>('select a.email, c.password_hash from jj.accounts a join jj.credentials c on c.account_id = a.id where a.id = $1', [accountId]))[0]
  if (!acct) throw new ApiError(400, 'no_password', 'This account signs in through another provider.')
  if ((await attempts(db, `pw-account:${accountId}`, 900)) >= 10) throw tooMany()
  if (typeof b.current !== 'string' || b.current.length > 512 || !(await verifyPassword(b.current.normalize('NFKC'), acct.password_hash))) {
    await note(db, `pw-account:${accountId}`)
    throw new ApiError(401, 'invalid_credentials', 'Wrong email or password.')
  }
  const next = checkPassword(b.next, acct.email)
  await db.query('update jj.credentials set password_hash = $2, updated_at = now() where account_id = $1', [accountId, await hashPassword(next)])
  // every other device is signed out; this one gets a fresh session
  await db.query('delete from jj.sessions where account_id = $1', [accountId])
  await db.query('delete from jj.push_tokens where account_id = $1', [accountId])      // a lost or stolen phone stops getting alerts too
  return newSession(db, accountId)
}

/**
 * Delete my account (the app stores require this). Needs the password and the word DELETE. A live paid plan is cancelled first;
 * the database refuses while a job is in progress. Uploaded photos are removed from disk.
 */
export async function deleteMyAccount(db: Db, accountId: string, b: Record<string, unknown>) {
  if (b.confirm !== 'DELETE') throw new ApiError(400, 'confirm_required', 'Type DELETE to confirm.')
  const acct = (await db.query<{ password_hash: string }>('select c.password_hash from jj.accounts a join jj.credentials c on c.account_id = a.id where a.id = $1 and a.deleted_at is null', [accountId]))[0]
  if (!acct) throw new ApiError(400, 'no_password', 'This account signs in through another provider. Email us to delete it.')
  if ((await attempts(db, `pw-account:${accountId}`, 900)) >= 10) throw tooMany()
  if (typeof b.password !== 'string' || b.password.length > 512 || !(await verifyPassword(b.password.normalize('NFKC'), acct.password_hash))) {
    await note(db, `pw-account:${accountId}`)
    throw new ApiError(401, 'invalid_credentials', 'Wrong password.')
  }
  // jobs in progress stop the deletion, so find out before the plan is cancelled
  if ((await db.query<{ b: boolean }>('select jj.delete_blocked_by_jobs($1) as b', [accountId]))[0].b) throw new ApiError(409, 'open_jobs', 'Finish or cancel your jobs in progress first, then you can delete your account. A job that has bids stays until its auction ends.')
  const live = (await db.query<{ provider: string }>("select provider from jj.subscriptions where account_id = $1 and status in ('active','trialing','past_due')", [accountId]))[0]
  if (live) {
    if (live.provider !== 'square') throw new ApiError(409, 'subscription_active', 'Cancel your plan first, then delete your account.')
    const { cancelSubscription } = await import('./square.js')
    await cancelSubscription(db, accountId)
    await db.query("update jj.subscriptions set status = 'canceled', updated_at = now() where account_id = $1", [accountId])
    await db.query("select jj.set_tier($1, 'free')", [accountId])
  }
  const files = (await db.query<{ name: string }>('select name from jj.uploads where account_id = $1', [accountId])).map((r) => r.name)
  await db.query('select jj.delete_account($1)', [accountId])
  const dir = process.env.UPLOAD_DIR
  if (dir) {
    const { unlink } = await import('node:fs/promises')
    const { join } = await import('node:path')
    await Promise.all(files.filter((n) => /^[a-f0-9]{32}\.(jpg|png|webp)$/.test(n)).map((n) => unlink(join(dir, n)).catch(() => undefined)))
  }
}

// ---------- confirming an email address and resetting a forgotten password ----------
const VERIFY_HOURS = 48
const RESET_MINUTES = 60

/** The site address used in email links. It comes from SITE_URL only, never from the request, so a forged Host header cannot point a reset link at another site. */
function siteUrl(): string {
  const u = (process.env.SITE_URL ?? '').replace(/\/$/, '')
  if (!/^https?:\/\/[^\s/]+$/.test(u)) throw new ApiError(501, 'email_not_set_up', 'Email is not set up on this server yet.')
  return u
}
const siteName = () => (process.env.SITE_NAME ?? 'Junk Junkies').replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').slice(0, 60)
export const emailEnabled = () => !!process.env.SMTP_HOST && !!process.env.MAIL_FROM

async function newToken(db: Db, accountId: string, kind: 'verify' | 'reset'): Promise<string> {
  const token = randomBytes(32).toString('base64url')
  await db.query("update jj.email_tokens set used_at = now() where account_id = $1 and kind = $2 and used_at is null", [accountId, kind])   // only the newest link works
  await db.query("insert into jj.email_tokens (token_hash, account_id, kind, expires_at) values ($1,$2,$3, now() + make_interval(mins => $4))", [sha(token), accountId, kind, kind === 'verify' ? VERIFY_HOURS * 60 : RESET_MINUTES])
  return token
}
const queueMail = (db: Db, to: string, subject: string, body: string) => db.query('insert into jj.system_mail (to_email, subject, body) values ($1,$2,$3)', [to, subject, body])

/** Email the confirmation link. Quietly does nothing when email is not set up, so sign-up still works on a server without email. */
export async function sendVerifyEmail(db: Db, accountId: string) {
  if (!emailEnabled()) return false
  const a = (await db.query<{ email: string; name: string }>('select email, name from jj.accounts where id = $1 and email_verified_at is null', [accountId]))[0]
  if (!a) return false
  const link = `${siteUrl()}/verify?token=${await newToken(db, accountId, 'verify')}`
  await queueMail(db, a.email, `Confirm your email for ${siteName()}`, `Hi ${a.name.replace(/[\r\n]+/g, ' ').slice(0, 60)},\n\nConfirm your email address to start posting and bidding:\n\n${link}\n\nThe link works for ${VERIFY_HOURS} hours. If you did not create an account, ignore this email.`)
  return true
}

export async function resendVerify(db: Db, accountId: string) {
  if (!emailEnabled()) throw new ApiError(501, 'email_not_set_up', 'Email is not set up on this server yet.')
  if ((await attempts(db, `verify-resend:${accountId}`, 3600)) >= 3) throw tooMany()
  await note(db, `verify-resend:${accountId}`)
  return { sent: await sendVerifyEmail(db, accountId) }
}

export async function verifyEmail(db: Db, b: Record<string, unknown>) {
  if (typeof b.token !== 'string' || b.token.length < 20 || b.token.length > 100) throw new ApiError(400, 'bad_link', 'That link is not valid. Ask for a new one.')
  const r = await db.query<{ account_id: string }>("update jj.email_tokens set used_at = now() where token_hash = $1 and kind = 'verify' and used_at is null and expires_at > now() returning account_id", [sha(b.token)])
  if (!r[0]) throw new ApiError(400, 'bad_link', 'That link has expired or was already used. Ask for a new one.')
  await db.query('update jj.accounts set email_verified_at = now() where id = $1 and email_verified_at is null', [r[0].account_id])
  return { verified: true }
}

/** Always answers the same, so nobody can use this to find out which emails have accounts. */
export async function forgotPassword(db: Db, req: Request, b: Record<string, unknown>) {
  const same = { ok: true, message: 'If that email has an account, a reset link is on its way.' }
  const ip = clientIp(req)
  const email = typeof b.email === 'string' ? b.email.trim().toLowerCase().slice(0, 254) : ''
  if ((await attempts(db, `forgot-ip:${ip}`, 3600)) >= 10 || (await attempts(db, `forgot-email:${email}`, 3600)) >= 3) throw tooMany()
  await note(db, `forgot-ip:${ip}`)
  await note(db, `forgot-email:${email}`)
  if (!emailEnabled()) throw new ApiError(501, 'email_not_set_up', 'Email is not set up on this server yet. Ask the site owner to reset your password.')
  const site = siteUrl()   // checked for every email, so a misconfigured server answers the same for known and unknown addresses
  const a = (await db.query<{ id: string }>('select a.id from jj.accounts a join jj.credentials c on c.account_id = a.id where lower(a.email) = $1', [email]))[0]
  if (a) {
    const link = `${site}/reset?token=${await newToken(db, a.id, 'reset')}`
    await queueMail(db, email, `Reset your ${siteName()} password`, `Someone asked to reset the password for this email address.\n\nChoose a new password:\n\n${link}\n\nThe link works for ${RESET_MINUTES} minutes and only once. If it was not you, ignore this email and your password stays the same.`)
  }
  return same
}

export async function resetPassword(db: Db, req: Request, b: Record<string, unknown>) {
  const ip = clientIp(req)
  if ((await attempts(db, `reset-ip:${ip}`, 3600)) >= 20) throw tooMany()
  await note(db, `reset-ip:${ip}`)
  if (typeof b.token !== 'string' || b.token.length < 20 || b.token.length > 100) throw new ApiError(400, 'bad_link', 'That link is not valid. Ask for a new one.')
  const t = (await db.query<{ account_id: string; email: string }>("select t.account_id, a.email from jj.email_tokens t join jj.accounts a on a.id = t.account_id where t.token_hash = $1 and t.kind = 'reset' and t.used_at is null and t.expires_at > now()", [sha(b.token)]))[0]
  if (!t) throw new ApiError(400, 'bad_link', 'That link has expired or was already used. Ask for a new one.')
  const next = checkPassword(b.password, t.email)    // a weak password is refused BEFORE the link is spent
  const used = await db.query("update jj.email_tokens set used_at = now() where token_hash = $1 and used_at is null returning 1", [sha(b.token)])
  if (!used[0]) throw new ApiError(400, 'bad_link', 'That link has expired or was already used. Ask for a new one.')   // lost a race with a second click
  await db.query('update jj.credentials set password_hash = $2, updated_at = now() where account_id = $1', [t.account_id, await hashPassword(next)])
  await db.query('update jj.accounts set email_verified_at = coalesce(email_verified_at, now()) where id = $1', [t.account_id])   // they just proved they own the inbox
  await db.query('delete from jj.push_tokens where account_id = $1', [t.account_id])
  await db.query('delete from jj.sessions where account_id = $1', [t.account_id])                                              // every device is signed out
  await db.query("update jj.email_tokens set used_at = now() where account_id = $1 and used_at is null", [t.account_id])
  return { token: await newSession(db, t.account_id) }
}

/** When email is set up, accounts made with the built-in sign-in must confirm their email before posting or bidding. */
export async function requireVerified(db: Db, accountId: string) {
  if (!emailEnabled()) return
  const a = (await db.query<{ auth_id: string | null; email_verified_at: string | null }>('select auth_id, email_verified_at from jj.accounts where id = $1', [accountId]))[0]
  if (a && a.auth_id?.startsWith('local:') && !a.email_verified_at) throw new ApiError(403, 'verify_email', 'Confirm your email address first. We sent you a link when you signed up.')
}
