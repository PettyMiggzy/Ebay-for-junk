// Make a password reset link by hand, for someone who cannot get the email (or when email is not set up yet).
//   docker compose exec app node scripts/reset-link.mjs someone@example.com
// Send them the link yourself (text, DM). It works once, for 60 minutes, and signs out their other devices. Check it is really them first.
import { createHash, randomBytes } from 'node:crypto'
import pg from 'pg'

const email = (process.argv[2] ?? '').trim().toLowerCase()
if (!email.includes('@')) { console.error('Usage: reset-link.mjs <email>'); process.exit(1) }
const url = process.env.DATABASE_URL
const site = (process.env.SITE_URL ?? '').replace(/\/$/, '')
if (!url) { console.error('Set DATABASE_URL first.'); process.exit(1) }
if (!/^https?:\/\/[^\s/]+$/.test(site)) { console.error('Set SITE_URL first (like https://yoursite.com).'); process.exit(1) }
const ssl = process.env.DATABASE_SSL === '1' ? { rejectUnauthorized: process.env.DATABASE_SSL_VERIFY !== '0' } : undefined
const c = new pg.Client({ connectionString: url, ssl })
await c.connect()
try {
  const a = await c.query('select a.id from jj.accounts a join jj.credentials c on c.account_id = a.id where lower(a.email) = $1', [email])
  if (!a.rowCount) { console.log('no account with a password for that email'); process.exit(1) }
  const token = randomBytes(32).toString('base64url')
  await c.query("update jj.email_tokens set used_at = now() where account_id = $1 and kind = 'reset' and used_at is null", [a.rows[0].id])
  await c.query("insert into jj.email_tokens (token_hash, account_id, kind, expires_at) values ($1,$2,'reset', now() + interval '60 minutes')", [createHash('sha256').update(token).digest('hex'), a.rows[0].id])
  console.log(`${site}/reset?token=${token}`)
} finally {
  await c.end()
}
