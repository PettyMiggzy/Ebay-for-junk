/**
 * Sends the emails waiting in jj.notification_queue. Works with any SMTP account (your business email provider,
 * a transactional email service, anything that gives you a host, a user and a password).
 *
 *  - only sends to an address whose email channel is still switched on (a withdrawn consent stops the email even if it was already queued)
 *  - a message is claimed before sending, so two workers (or two runs) never send the same one twice
 *  - a failure is retried up to 3 times with a growing pause, then marked failed with the reason
 *  - text only, with user-written words stripped of line breaks, so a job title cannot inject mail headers
 */
import nodemailer from 'nodemailer'
import type { Db } from './db.js'

export interface MailConfig { host: string; port: number; secure: boolean; user?: string; pass?: string; from: string; /** where replies go: the owner's support inbox, so people only ever write to one address */ replyTo?: string }
export interface Outgoing { to: string; subject: string; text: string; html?: string; headers?: Record<string, string> }

export function mailConfig(env: NodeJS.ProcessEnv = process.env): MailConfig | null {
  if (!env.SMTP_HOST || !env.MAIL_FROM) return null
  const port = Number(env.SMTP_PORT ?? 587)
  // 465 and 2465 start encrypted; 587, 2525 and 2587 start plain and upgrade with STARTTLS
  return { host: env.SMTP_HOST, port, secure: env.SMTP_SECURE === '1' || port === 465 || port === 2465, user: env.SMTP_USER || undefined, pass: env.SMTP_PASS || undefined, from: env.MAIL_FROM, replyTo: /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/.test(env.SUPPORT_EMAIL ?? '') ? env.SUPPORT_EMAIL : undefined }
}

export function makeSender(c: MailConfig): (m: Outgoing) => Promise<void> {
  const t = nodemailer.createTransport({ host: c.host, port: c.port, secure: c.secure, auth: c.user ? { user: c.user, pass: c.pass } : undefined, connectionTimeout: 15000, socketTimeout: 30000 })
  return async (m) => {
    await t.sendMail({ from: c.from, replyTo: c.replyTo, to: m.to, subject: m.subject, text: m.text, html: m.html, headers: m.headers })
  }
}

const clean = (v: unknown, max = 100) => String(v ?? '').replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').trim().slice(0, max)
const money = (cents: unknown) => {
  const c = Math.round(Number(cents ?? 0))
  return '$' + (c / 100).toLocaleString('en-US', c % 100 ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { maximumFractionDigits: 0 })
}
const day = (iso: unknown) => (iso ? ` Pickup: ${clean(iso, 10)}.` : '')

/** The company that sends these emails (the legal name, as the sender must be identified); set LEGAL_NAME in .env to change it. */
const LEGAL_NAME = process.env.LEGAL_NAME || 'Junk Junkies Marketplace LLC'
export interface RenderEnv { site: string; name: string; address?: string; /** this person's one-click unsubscribe link */ unsub?: string }

const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const BUTTONS: [RegExp, string][] = [[/\/verify\?/, 'Confirm my email'], [/\/reset\?/, 'Choose a new password'], [/\/my\//, 'Open my job'], [/\/job\//, 'Open the job'], [/\/account\b/, 'Open my account']]

/**
 * A branded HTML version of a plain-text notice: the logo on top, readable text, and a green button for the main link.
 * Built from the text itself, so the two always say the same thing. Everything is escaped (job titles are written by users),
 * and only addresses on our own site become links or buttons. Email clients need tables and inline styles, so this uses both.
 * The plain text still goes along with it, for clients that do not show HTML.
 */
export function toHtml(text: string, env: RenderEnv): string {
  const [main, ...rest] = text.split('\n\n--\n')
  const foot = rest.join('\n\n--\n')
  const site = env.site.replace(/\/$/, '')
  const link = (u: string) => (site && u.startsWith(site + '/') && /^[\w:/.?=&%#~+-]+$/.test(u) ? u : null)
  const blocks = main.split(/\n{2,}/).map((b) => b.trim()).filter(Boolean).map((b) => {
    const url = link(b)
    if (url) {
      const label = BUTTONS.find(([re]) => re.test(url))?.[1] ?? 'Open'
      return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:22px 0"><tr><td style="background:#39FF14;border-radius:8px"><a href="${esc(url)}" style="display:inline-block;padding:14px 26px;font:700 16px Arial,Helvetica,sans-serif;color:#000000;text-decoration:none">${esc(label)}</a></td></tr></table><p style="margin:0 0 16px;font:12px Arial,Helvetica,sans-serif;color:#777777;word-break:break-all">Or paste this into your browser: ${esc(url)}</p>`
    }
    return `<p style="margin:0 0 16px;font:16px/1.5 Arial,Helvetica,sans-serif;color:#111111">${esc(b).replace(/\n/g, '<br>')}</p>`
  })
  const footer = foot ? `<p style="margin:0;font:12px/1.5 Arial,Helvetica,sans-serif;color:#777777">${esc(foot).replace(/\n/g, '<br>')}</p>` : ''
  const logo = site ? `<img src="${esc(site)}/img/email-logo.png" width="180" alt="${esc(env.name)}" style="display:block;margin:0 auto;border:0;height:auto">` : `<span style="font:700 22px Arial,Helvetica,sans-serif;color:#39FF14">${esc(env.name)}</span>`
  return `<!doctype html><html><body style="margin:0;padding:0;background:#f2f2f2"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f2f2f2"><tr><td align="center" style="padding:24px 12px"><table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#ffffff;border-radius:10px;overflow:hidden"><tr><td align="center" style="background:#000000;padding:20px 16px;border-bottom:4px solid #39FF14">${logo}</td></tr><tr><td style="padding:28px 28px 8px">${blocks.join('')}</td></tr>${footer ? `<tr><td style="padding:8px 28px 28px;border-top:1px solid #eeeeee">${footer}</td></tr>` : '<tr><td style="height:20px"></td></tr>'}</table></td></tr></table></body></html>`
}

/** Subject and body for each kind of notice. Returns null for kinds that have no email. */
export function render(kind: string, p: Record<string, any>, env: RenderEnv): { subject: string; text: string } | null {
  const t = clean(p.title, 80)
  const job = `${env.site}/job/${clean(p.listing_id, 40)}`
  const mine = `${env.site}/my/${clean(p.listing_id, 40)}`
  let subject: string, body: string
  switch (kind) {
    case 'new_job': subject = `New job near you: ${t}`; body = `A new job was posted in ${clean(p.city, 40)}: "${t}". The customer's price is ${money(p.price_cents)}.${day(p.pickup_on)}\n\nSee it and bid: ${job}`; break
    case 'saved_search': subject = `New match for "${clean(p.label, 50)}": ${t}`; body = `A new job matches your saved search "${clean(p.label, 50)}": "${t}" in ${clean(p.city, 40)}. The customer's price is ${money(p.price_cents)}.${day(p.pickup_on)}\n\nSee it and bid: ${job}`; break
    case 'outbid': subject = `You were outbid on ${t}`; body = `Someone bid ${money(p.new_low_cents)} on "${t}". Bid lower to get back in front.\n\n${job}`; break
    case 'won': subject = `You won: ${t}`; body = `You are hired for "${t}" at ${money(p.amount_cents)}. Open the job to see the customer's contact details and the pickup day.\n\n${job}`; break
    case 'new_bid': subject = `New bid on ${t}`; body = `A hauler bid ${money(p.amount_cents)} on "${t}".\n\nSee all bids and hire one: ${mine}`; break
    case 'awarded': subject = `Your job is hired: ${t}`; body = `Your hauler is set for "${t}" at ${money(p.amount_cents)}. Open the job for their contact details.\n\n${mine}`; break
    case 'dumpster_lead': subject = `Dumpster quote request from ${clean(p.name, 60)}`; body = `${clean(p.name, 60)} asked for a quote${p.yards ? ` on a ${Number(p.yards)} yard dumpster` : ''} in ${clean(p.city, 40)}${p.needed_by ? `, needed by ${clean(p.needed_by, 10)}` : ''}.${Number(p.discount_pct) >= 10 ? ` They found you on Junk Junkies, where your page promises Junk Junkies customers ${Number(p.discount_pct)}% off, so please apply it.` : ''}\n\nTheir contact details and message are on your dashboard:\n${env.site}/dashboard`; break
    case 'new_offer': subject = `Offer on ${t}`; body = `A hauler offered ${money(p.amount_cents)} for "${t}", which is above your price. Accept or decline it:\n\n${mine}`; break
    case 'offer_declined': subject = `Your offer was declined: ${t}`; body = `The customer declined your offer on "${t}". You can offer a higher amount or bid.\n\n${job}`; break
    case 'quiet': subject = `No bids yet on ${t}`; body = `Your job "${t}" at ${money(p.price_cents)} has no bids yet. A price near the going rate gets bids faster. You can raise your price any time before the first bid.\n\n${mine}`; break
    case 'digest': {
      const rows = Array.isArray(p.lowest) ? p.lowest.slice(0, 3).map((x: any, i: number) => `${i + 1}. ${money(x.amount_cents)} from ${clean(x.hauler, 40)}`).join('\n') : ''
      subject = `Lowest bids on ${t}`; body = `The 3 lowest bids on "${t}" right now:\n\n${rows}\n\nHire one or wait for more: ${mine}`; break
    }
    case 'rated': subject = `You were rated ${clean(p.rating, 1)} of 5`; body = `A customer rated your job "${t}" ${clean(p.rating, 1)} of 5.\n\n${job}`; break
    case 'job_reopened': subject = `Your job is open again: ${t}`; body = `Your hauler for "${t}" did not work out, so the job is open for bids again for 24 hours. The other bids are still there, so you can hire the next hauler right away.\n\n${mine}`; break
    case 'choose': subject = `Pick your hauler: ${t}`; body = `The auction for "${t}" ended and you have bids. Pick the hauler you want. If you do not choose in time, the lowest bid wins.\n\n${mine}`; break
    case 'adjustment_request': subject = `Price change asked on ${t}`; body = `Your hauler found more than was described on "${t}" and asked for ${money(p.amount_cents)}. You can accept or decline. The price only changes if you say yes.\n\n${mine}`; break
    case 'adjustment_answer': subject = p.accepted ? `Price change accepted: ${t}` : `Price change declined: ${t}`; body = p.accepted ? `The customer accepted ${money(p.amount_cents)} for "${t}".\n\n${job}` : `The customer declined the new price on "${t}". You can still do the job at the hired price, or drop it with no strike.\n\n${job}`; break
    default: return null
  }
  const foot = `\n\n--\nYou get this because you turned on email alerts at ${env.name}. ${env.unsub ? `Stop these emails with one tap: ${env.unsub}` : `Turn them off any time: ${env.site}/account`}${env.address ? `\n${LEGAL_NAME}, doing business as ${env.name}, ${clean(env.address, 200)}` : ''}${env.site ? `\n${env.site}` : ''}`
  return { subject: clean(subject, 150), text: body + foot }
}

export interface DrainResult { sent: number; failed: number; retry: number; skipped: number }

/** One pass over the queue. Safe to run from several places at once. */
export async function drainOnce(db: Db, send: (m: Outgoing) => Promise<void>, env: RenderEnv, limit = 20): Promise<DrainResult> {
  const r: DrainResult = { sent: 0, failed: 0, retry: 0, skipped: 0 }
  // a worker that died mid-send leaves rows in 'sending'; put them back after 10 minutes
  await db.query("update jj.notification_queue set status = 'pending' where status = 'sending' and claimed_at < now() - interval '10 minutes'")
  // A job alert that is many hours old is not worth sending late, and a small email plan has a daily limit (MAIL_DAILY_LIMIT, optional):
  // new-job alerts stop at 70% of it and other alerts at 90%, so confirmation and password-reset emails always have room.
  await db.query("update jj.notification_queue set status = 'failed', last_error = 'too old to send' where status = 'pending' and channel = 'email' and kind in ('new_job', 'saved_search') and created_at < now() - interval '12 hours'")
  const cap = Number(process.env.MAIL_DAILY_LIMIT ?? 0)
  let bulkOk = true
  let otherOk = true
  if (cap > 0) {
    const used = (await db.query<{ n: number }>("select ((select count(*) from jj.notification_queue where channel = 'email' and status = 'sent' and sent_at > now() - interval '24 hours') + (select count(*) from jj.system_mail where status = 'sent' and sent_at > now() - interval '24 hours'))::int as n"))[0].n
    bulkOk = used < cap * 0.7
    otherOk = used < cap * 0.9
  }
  const rows = await db.query<{ id: number; kind: string; payload: Record<string, any>; attempts: number; account_id: string; unsub_token: string; address: string | null }>(
    `with pick as (
       select id from jj.notification_queue where status = 'pending' and channel = 'email' and next_try <= now()
          and case when kind in ('new_job', 'saved_search') then $2::boolean else $3::boolean end
        order by id limit $1 for update skip locked
     )
     update jj.notification_queue q set status = 'sending', claimed_at = now(), attempts = q.attempts + 1 from pick
      where q.id = pick.id
  returning q.id, q.kind, q.payload, q.attempts, q.account_id, jj.unsub_token(q.account_id) as unsub_token,
            -- an address nobody has confirmed gets nothing: someone could have signed up with another person's email
            (select ch.address from jj.channels ch join jj.accounts ac on ac.id = ch.account_id
              where ch.account_id = q.account_id and ch.channel = 'email' and ch.enabled
                and (ac.auth_id is null or ac.auth_id not like 'local:%' or ac.email_verified_at is not null)) as address`,
    [limit, bulkOk, otherOk],
  )
  for (const row of rows) {
    const unsub = env.site ? `${env.site}/api/unsubscribe?a=${row.account_id}&t=${row.unsub_token}` : undefined
    const msg = row.address ? render(row.kind, row.payload, { ...env, unsub }) : null
    if (!row.address || !msg) {
      await db.query("update jj.notification_queue set status = 'failed', last_error = $2 where id = $1", [row.id, row.address ? 'no email for this kind' : 'email channel is off or the address is not confirmed'])
      r.skipped++
      continue
    }
    try {
      await send({ to: row.address, ...msg, html: toHtml(msg.text, env), ...(unsub ? { headers: { 'List-Unsubscribe': `<${unsub}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } } : {}) })
      await db.query("update jj.notification_queue set status = 'sent', sent_at = now(), last_error = null where id = $1", [row.id])
      r.sent++
    } catch (e) {
      const reason = (e instanceof Error ? e.message : String(e)).slice(0, 300)
      console.error('alert email failed:', reason)   // no address or body is logged, so a wrong mail password shows up in the logs
      const giveUp = row.attempts >= 3
      await db.query("update jj.notification_queue set status = $2, last_error = $3, next_try = now() + make_interval(mins => $4) where id = $1", [row.id, giveUp ? 'failed' : 'pending', reason, row.attempts * 2])
      giveUp ? r.failed++ : r.retry++
    }
  }
  return r
}

/** Account emails (confirm your email, reset your password). Same safety as drainOnce: claimed before sending, 3 tries, and the one-time link is wiped once sent. */
export async function drainSystemMail(db: Db, send: (m: Outgoing) => Promise<void>, env: RenderEnv = { site: (process.env.SITE_URL ?? '').replace(/\/$/, ''), name: process.env.SITE_NAME ?? 'Junk Junkies' }, limit = 20): Promise<DrainResult> {
  const r: DrainResult = { sent: 0, failed: 0, retry: 0, skipped: 0 }
  await db.query("update jj.system_mail set status = 'pending' where status = 'sending' and claimed_at < now() - interval '10 minutes'")
  const rows = await db.query<{ id: number; to_email: string; subject: string; body: string | null; attempts: number }>(
    `with pick as (select id from jj.system_mail where status = 'pending' and next_try <= now() order by id limit $1 for update skip locked)
     update jj.system_mail q set status = 'sending', claimed_at = now(), attempts = q.attempts + 1 from pick where q.id = pick.id
     returning q.id, q.to_email, q.subject, q.body, q.attempts`,
    [limit],
  )
  for (const row of rows) {
    try {
      await send({ to: clean(row.to_email, 254), subject: clean(row.subject, 150), text: row.body ?? '', html: row.body ? toHtml(row.body, env) : undefined })
      await db.query("update jj.system_mail set status = 'sent', sent_at = now(), body = null, last_error = null where id = $1", [row.id])
      r.sent++
    } catch (e) {
      const reason = (e instanceof Error ? e.message : String(e)).slice(0, 300)
      console.error('account email failed:', reason)
      const giveUp = row.attempts >= 3
      await db.query("update jj.system_mail set status = $2, last_error = $3, next_try = now() + make_interval(mins => $4), body = case when $2 = 'failed' then null else body end where id = $1", [row.id, giveUp ? 'failed' : 'pending', reason, row.attempts * 5])
      giveUp ? r.failed++ : r.retry++
    }
  }
  return r
}
