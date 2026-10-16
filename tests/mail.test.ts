/** Email sending, tested against a fake SMTP server on this machine (nothing leaves the computer). */
import assert from 'node:assert/strict'
import type { AddressInfo } from 'node:net'
import { after, before, test } from 'node:test'
import { SMTPServer } from 'smtp-server'
import type { Db } from '../api/_lib/db.js'
import { drainOnce, makeSender, mailConfig, render, toHtml } from '../api/_lib/mail.js'
import { freshDb } from './helpers.js'

let db: Db
let pg: Awaited<ReturnType<typeof freshDb>>['pg']
let server: SMTPServer
let port = 0
const inbox: { to: string; raw: string }[] = []
const ENV = { site: 'https://site.test', name: 'Junk Junkies', address: '1 Main St, Dallas, TX' }
const ids: Record<string, string> = {}

const queue = async (account: string, kind: string, payload: Record<string, unknown>) =>
  (await pg.query<{ id: number }>("insert into jj.notification_queue (account_id, channel, kind, payload) values ($1,'email',$2,$3) returning id", [ids[account], kind, JSON.stringify(payload)])).rows[0].id
const row = async (id: number) => (await pg.query<any>('select status, attempts, last_error from jj.notification_queue where id=$1', [id])).rows[0]
const sender = () => makeSender({ host: '127.0.0.1', port, secure: false, from: 'Junk Junkies <alerts@site.test>' })

before(async () => {
  ;({ pg, db } = await freshDb())
  server = new SMTPServer({
    authOptional: true, disabledCommands: ['STARTTLS'],
    onRcptTo: (a, _s, cb) => { if (a.address.startsWith('reject@')) return cb(Object.assign(new Error('mailbox unavailable'), { responseCode: 550 })); cb() },
    onData(stream, session, cb) {
      let raw = ''
      stream.on('data', (c: Buffer) => (raw += c.toString()))
      stream.on('end', () => { inbox.push({ to: session.envelope.rcptTo.map((r) => r.address).join(','), raw }); cb() })
    },
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  port = (server.server.address() as AddressInfo).port
  for (const k of ['a', 'b', 'reject', 'off']) {
    ids[k] = (await pg.query<{ id: string }>('insert into jj.accounts (email,name,role,tier,metro_id,phone) values ($1,$2,$3,$4,$5,$6) returning id', [`${k}@t.dev`, k, 'customer', 'free', 'dal', '2145550100'])).rows[0].id
    await pg.query("insert into jj.channels (account_id, channel, address, enabled) values ($1,'email',$2,$3)", [ids[k], `${k}@t.dev`, k !== 'off'])
  }
})
after(() => { server.close() })

test('config comes from the environment and is off when incomplete', () => {
  assert.equal(mailConfig({}), null)
  assert.equal(mailConfig({ SMTP_HOST: 'smtp.example.com' }), null)                                  // needs a From address too
  const c = mailConfig({ SMTP_HOST: 'smtp.example.com', MAIL_FROM: 'a@b.com', SMTP_USER: 'u', SMTP_PASS: 'p', SMTP_PORT: '465' })!
  assert.equal(c.secure, true); assert.equal(c.port, 465)
  assert.equal(mailConfig({ SMTP_HOST: 'h', MAIL_FROM: 'a@b.com' })!.port, 587)
  for (const [port, secure] of [['2465', true], ['2587', false], ['2525', false], ['587', false]] as const) assert.equal(mailConfig({ SMTP_HOST: 'h', MAIL_FROM: 'a@b.com', SMTP_PORT: port })!.secure, secure, `port ${port}`)
})

test('every kind of notice has a subject, a link to the right page, and the reason you got it', () => {
  for (const kind of ['new_job', 'saved_search', 'outbid', 'won', 'new_bid', 'awarded', 'new_offer', 'offer_declined', 'quiet', 'digest', 'rated', 'job_reopened']) {
    const m = render(kind, { listing_id: 'abc', title: 'Old couch', amount_cents: 12000, price_cents: 20000, new_low_cents: 11000, city: 'Dallas', rating: 5, lowest: [{ amount_cents: 9000, hauler: 'Marcus' }] }, ENV)!
    assert.ok(m.subject.length > 3, kind); assert.match(m.text, /https:\/\/site\.test\/(job|my)\/abc/, kind); assert.match(m.text, /email alerts at Junk Junkies/, kind); assert.match(m.text, /1 Main St/, kind)
  }
  assert.equal(render('mystery', {}, ENV), null)
  assert.match(render('digest', { listing_id: 'x', title: 't', lowest: [{ amount_cents: 9000, hauler: 'Marcus' }, { amount_cents: 11000, hauler: 'Dee' }] }, ENV)!.text, /1\. \$90 from Marcus\n2\. \$110 from Dee/)
  assert.doesNotMatch(render('won', { listing_id: 'x', title: 't' }, { site: 'https://s', name: 'N' })!.text, /undefined/)
})

test('queued mail is sent once to the right address and marked sent', async () => {
  const id = await queue('a', 'new_bid', { listing_id: 'j1', title: 'Fridge in driveway', amount_cents: 9500 })
  const r = await drainOnce(db, sender(), ENV)
  assert.equal(r.sent, 1)
  assert.equal((await row(id)).status, 'sent')
  const m = inbox.find((x) => x.to === 'a@t.dev')!
  assert.match(m.raw, /Subject: New bid on Fridge in driveway/); assert.match(m.raw, /\$95/); assert.match(m.raw, /\/my\/j1/)
  assert.equal((await drainOnce(db, sender(), ENV)).sent, 0)                                          // nothing is sent twice
})

test('two workers running at the same moment never send the same message twice', async () => {
  const before = inbox.length
  for (let i = 0; i < 6; i++) await queue('b', 'won', { listing_id: 'j' + i, title: 'Job ' + i, amount_cents: 10000 })
  await Promise.all([drainOnce(db, sender(), ENV), drainOnce(db, sender(), ENV), drainOnce(db, sender(), ENV)])
  const mine = inbox.slice(before).filter((x) => x.to === 'b@t.dev')
  assert.equal(mine.length, 6)
  assert.equal(new Set(mine.map((m) => m.raw.match(/Subject: .*/)![0])).size, 6)
})

test('a withdrawn email channel stops queued mail; an unknown kind is skipped, not sent', async () => {
  const before = inbox.length
  const a = await queue('off', 'new_bid', { listing_id: 'x', title: 'Hidden' })
  const b = await queue('a', 'not_a_real_kind', {})
  const r = await drainOnce(db, sender(), ENV)
  assert.equal(r.skipped, 2); assert.equal(inbox.length, before)
  assert.equal((await row(a)).status, 'failed'); assert.match((await row(a)).last_error, /channel is off/)
  assert.equal((await row(b)).status, 'failed')
})

test('a failing address is retried with a pause, then given up on, and others still go out', async () => {
  const bad = await queue('reject', 'new_bid', { listing_id: 'z', title: 'Bounce' })
  const good = await queue('a', 'new_bid', { listing_id: 'g', title: 'Good one' })
  let r = await drainOnce(db, sender(), ENV)
  assert.equal(r.retry, 1); assert.equal(r.sent, 1)
  assert.equal((await row(good)).status, 'sent')
  assert.equal((await row(bad)).status, 'pending'); assert.equal((await row(bad)).attempts, 1); assert.match((await row(bad)).last_error, /550|unavailable/i)
  assert.equal((await drainOnce(db, sender(), ENV)).retry, 0)                                          // paused, not hammered
  for (let i = 0; i < 2; i++) { await pg.query('update jj.notification_queue set next_try = now() where id=$1', [bad]); r = await drainOnce(db, sender(), ENV) }
  assert.equal((await row(bad)).status, 'failed'); assert.equal((await row(bad)).attempts, 3)
  // a down server behaves the same way
  const down = makeSender({ host: '127.0.0.1', port: 1, secure: false, from: 'x@y.z' })
  const id = await queue('a', 'new_bid', { listing_id: 'q', title: 'Server down' })
  assert.equal((await drainOnce(db, down, ENV)).retry, 1)
  assert.equal((await row(id)).status, 'pending')
})

test('red team: line breaks and control characters in a job title cannot add headers or extra recipients', async () => {
  const before = inbox.length
  await queue('a', 'new_bid', { listing_id: 'evil', title: 'Nice couch\r\nBcc: victim@evil.example\r\nSubject: You won a prize', amount_cents: 5000 })
  await drainOnce(db, sender(), ENV)
  const m = inbox.slice(before)[0]
  assert.equal(m.to, 'a@t.dev')
  const head = m.raw.split(/\r?\n\r?\n/)[0]
  assert.doesNotMatch(head, /^Bcc:/m); assert.equal((head.match(/^Subject:/gm) ?? []).length, 1)
  assert.equal(render('new_bid', { listing_id: 'a\nb', title: 'x\u0000y z' }, ENV)!.subject.includes('\n'), false)
})

test('a stuck "sending" message is picked up again after ten minutes', async () => {
  const id = await queue('a', 'new_bid', { listing_id: 'stuck', title: 'Crash recovery' })
  await pg.query("update jj.notification_queue set status='sending', claimed_at = now() - interval '11 minutes' where id=$1", [id])
  assert.equal((await drainOnce(db, sender(), ENV)).sent, 1)
})

test('the HTML version has the logo, a button for the main link, escapes everything, and links only to our own site', () => {
  const env = { site: 'https://site.test', name: 'Junk Junkies' }
  const verify = toHtml('Hi Dana,\n\nConfirm your email:\n\nhttps://site.test/verify?token=abc_DEF-123\n\nThe link works for 48 hours.', env)
  assert.match(verify, /<img src="https:\/\/site\.test\/img\/email-logo\.png"[^>]*alt="Junk Junkies"/)
  assert.match(verify, /<a href="https:\/\/site\.test\/verify\?token=abc_DEF-123"[^>]*>Confirm my email<\/a>/)
  assert.match(verify, /Hi Dana,/)
  const evil = toHtml('Job "<script>alert(1)</script><img src=x onerror=1>" got a bid.\n\nhttps://evil.test/steal\n\njavascript:alert(1)\n\nhttps://site.test/x"onmouseover="1', env)
  assert.doesNotMatch(evil, /<script|<img src=x|onerror=1>/)
  assert.doesNotMatch(evil, /href="https:\/\/evil/); assert.doesNotMatch(evil, /href="javascript/); assert.doesNotMatch(evil, /href="https:\/\/site\.test\/x/)
  const alert = toHtml(render('outbid', { title: 'Old couch', listing_id: 'abc', new_low_cents: 9000 }, { ...env, address: '1 Main St' })!.text, env)
  assert.match(alert, />Open the job<\/a>/); assert.match(alert, /1 Main St/); assert.match(alert, /Turn them off any time/)
  assert.match(toHtml('plain text', { site: '', name: 'Junk Junkies' }), /Junk Junkies/)   // without a site address there is no logo link, only the name
})

test('mail goes out as text plus HTML', async () => {
  const before = inbox.length
  const id = await queue('a', 'outbid', { title: 'Old couch', listing_id: 'abc', new_low_cents: 9000 })
  await drainOnce(db, sender(), ENV)
  assert.equal((await row(id)).status, 'sent')
  const raw = inbox[before]?.raw ?? ''
  assert.match(raw, /text\/plain/); assert.match(raw, /text\/html/); assert.match(raw, /email-logo\.png/)
})

test('an alert address nobody confirmed gets nothing (someone could have signed up with another person\'s email)', async () => {
  const a = (await pg.query<{ id: string }>("insert into jj.accounts (email,name,role,auth_id,email_verified_at) values ('victim@example.com','Victim','hauler','local:abc',null) returning id")).rows[0].id
  ids.victim = a
  await pg.query("insert into jj.channels (account_id, channel, address, enabled) values ($1,'email','victim@example.com',true)", [a])
  const q = await queue('victim', 'new_job', { listing_id: 'x', title: 'Couch', price_cents: 20000, city: 'Dallas' })
  const before = inbox.length
  const r = await drainOnce(db, sender(), ENV)
  assert.equal(inbox.length, before, 'nothing was sent')
  assert.equal(r.skipped >= 1, true)
  assert.match((await row(q)).last_error, /not confirmed/)
  // once confirmed, later alerts go out
  await pg.query('update jj.accounts set email_verified_at = now() where id=$1', [a])
  await queue('victim', 'new_job', { listing_id: 'y', title: 'Couch 2', price_cents: 20000, city: 'Dallas' })
  await drainOnce(db, sender(), ENV)
  assert.equal(inbox.length, before + 1)
})

test('a daily email limit keeps room for sign-up emails: job alerts stop first, old alerts are dropped', async () => {
  const a = (await pg.query<{ id: string }>("insert into jj.accounts (email,name,role) values ('cap@example.com','Cap','hauler') returning id")).rows[0].id
  ids.cap = a
  await pg.query("insert into jj.channels (account_id, channel, address, enabled) values ($1,'email','cap@example.com',true)", [a])
  process.env.MAIL_DAILY_LIMIT = '100'
  try {
    for (let i = 0; i < 70; i++) await pg.query("insert into jj.notification_queue (account_id, channel, kind, payload, status, sent_at) values ($1,'email','new_job','{}','sent', now())", [a])   // about 70% used: job alerts are done for today
    const job = await queue('cap', 'new_job', { listing_id: 'a', title: 'Couch', price_cents: 20000, city: 'Dallas' })
    const out = await queue('cap', 'outbid', { listing_id: 'a', title: 'Couch', new_low_cents: 15000 })
    const old = await queue('cap', 'new_job', { listing_id: 'b', title: 'Old', price_cents: 20000, city: 'Dallas' })
    await pg.query("update jj.notification_queue set created_at = now() - interval '20 hours' where id=$1", [old])
    await drainOnce(db, sender(), ENV)
    assert.equal((await row(job)).status, 'pending', 'job alerts wait')
    assert.equal((await row(out)).status, 'sent', 'other alerts still go until 90%')
    assert.equal((await row(old)).status, 'failed', 'a job alert that old is dropped')
  } finally { delete process.env.MAIL_DAILY_LIMIT }
})

test('replies to every email go to the owner\'s support inbox (SUPPORT_EMAIL), and a bad value is ignored', () => {
  const base = { SMTP_HOST: 'smtp.example.com', MAIL_FROM: 'Junk Junkies <alerts@example.com>' }
  assert.equal(mailConfig({ ...base, SUPPORT_EMAIL: 'support@example.com' } as any)?.replyTo, 'support@example.com')
  for (const bad of ['', 'not an email', 'a@b.com, c@d.com', 'x@y.com\r\nBcc: evil@z.com', '<a@b.com>']) assert.equal(mailConfig({ ...base, SUPPORT_EMAIL: bad } as any)?.replyTo, undefined, JSON.stringify(bad))
  assert.equal(mailConfig(base as any)?.replyTo, undefined)
})
