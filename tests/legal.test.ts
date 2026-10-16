import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { CONSENT_VERSION } from '../api/_lib/service.js'

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8')

test('the terms version is the same in the website and the server, so consent records match what people accepted', () => {
  const site = read('../src/lib/legal.ts').match(/LEGAL_VERSION = '([^']+)'/)![1]
  assert.equal(CONSENT_VERSION, site)
  assert.match(read('../api/_lib/localauth.ts'), new RegExp(`: '${site}'`))
})

test('the terms cover what a marketplace needs: not a store, reports, no money held, strikes, free launch notice', () => {
  const t = read('../src/pages/Legal.tsx')
  for (const must of ['Junk Junkies is not a store', 'Reports and removal', 'We do not hold or move your money', 'After a job is hired', 'Free launch', 'firearms, ammunition', 'the customer has a limited time to choose', 'only if the customer accepts']) assert.ok(t.includes(must), must)
})

test('the email consent wording shown on the website is exactly what the server stores, and the sign-up box starts empty', async () => {
  const site = read('../src/lib/legal.ts').match(/export const EMAIL_CONSENT =\s*'([^']+)'/)![1]
  const { ALERT_CONSENT_TEXT } = await import('../api/_lib/localauth.js')
  assert.equal(ALERT_CONSENT_TEXT, site)
  assert.match(site, /Junk Junkies Marketplace LLC, doing business as Junk Junkies \(.+\d{5}, junkjunkiesmarket\.online\)/, 'names the sender and gives the postal address')
  const signin = read('../src/pages/SignIn.tsx')
  assert.match(signin, /const \[alerts, setAlerts\] = useState\(false\)/)
  const address = read('../src/lib/legal.ts').match(/address: '([^']+)'/)![1]
  assert.match(read('../server/index.ts'), new RegExp(address.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), 'alert emails always carry the postal address')
})

test('audit 23: the consent sentence and every alert email carry the website address (CASL asks for a mailing address plus a phone, email or web address)', () => {
  const consent = read('../src/lib/legal.ts').match(/EMAIL_CONSENT =\s*'([^']+)'/)![1]
  assert.match(consent, /6516 Tampa Lane/)
  assert.match(consent, /junkjunkiesmarket\.online/)
  const mail = read('../api/_lib/mail.ts')
  assert.match(mail, /doing business as \$\{env\.name\}, \$\{clean\(env\.address, 200\)\}/, 'the footer has the postal address')
  assert.match(mail, /env\.site \? `\\n\$\{env\.site\}`/, 'and the website address')
  assert.match(read('../server/index.ts'), /delete-account/)
})

test('no personal email address is written anywhere in the code the public can load: the contact email is the owner\'s SUPPORT_EMAIL, delivered by /api/config', async () => {
  const { readdirSync, statSync } = await import('node:fs')
  const walk = (dir: string): string[] => readdirSync(new URL(dir, import.meta.url)).flatMap((f) => {
    const p = `${dir}${f}`
    return statSync(new URL(p, import.meta.url)).isDirectory() ? walk(p + '/') : [p]
  })
  const files = [...walk('../src/'), ...walk('../api/'), ...walk('../server/'), ...walk('../public/'), '../index.html'].filter((f) => /\.(tsx?|html|json|txt|xml|webmanifest)$/.test(f))
  for (const f of files) assert.doesNotMatch(read(f), /[A-Za-z0-9._%+-]+@(gmail|yahoo|hotmail|outlook|icloud)\.com/i, f)
  assert.match(read('../src/lib/legal.ts'), /CONTACT = \{ email: ''/)
  assert.match(read('../api/config.ts'), /contactEmail: process\.env\.SUPPORT_EMAIL/)
})

test('the mailing address is not printed on the public Terms and Privacy pages (the law asks for it in the emails and the sign-up consent, which keep it)', () => {
  assert.doesNotMatch(read('../src/pages/Legal.tsx'), /CONTACT\.address|Tampa Lane/)
  assert.match(read('../src/lib/legal.ts'), /EMAIL_CONSENT =\s*'[^']*6516 Tampa Lane/)
})

test('the company is named as who runs the site: Terms, Privacy, the sign-up wording and the email footer say Junk Junkies Marketplace LLC, doing business as Junk Junkies', () => {
  const legal = read('../src/pages/Legal.tsx')
  assert.match(legal, /Junk Junkies Marketplace LLC, doing business as Junk Junkies \("we", "us"\), runs an online marketplace/)
  assert.match(legal, /run by Junk Junkies Marketplace LLC, doing business as Junk Junkies/)
  assert.match(read('../api/_lib/mail.ts'), /\$\{LEGAL_NAME\}, doing business as \$\{env\.name\}/)
  assert.match(read('../src/lib/legal.ts'), /LEGAL_NAME = 'Junk Junkies Marketplace LLC'/)
})

test('the legal pages promise only what exists: no videos, no text messages, deletion wording matches the code', () => {
  const t = read('../src/pages/Legal.tsx')
  assert.doesNotMatch(t, /videos/i, 'the site does not take videos')
  assert.doesNotMatch(t, /Reply STOP/i, 'texting is not built, so no STOP/HELP promise')
  assert.doesNotMatch(t, /SMS_FINE_PRINT/)
  assert.match(t, /open jobs that have no bids/)
  assert.equal(/TEXT_ALERTS_LIVE = false/.test(read('../src/lib/launch.ts')), true, 'the text opt-in card stays hidden until texting is built')
  assert.match(read('../src/pages/Account.tsx'), /TEXT_ALERTS_LIVE &&/)
})

test('the phone app shows no outside money-earning link (Upside card is hidden in the app)', () => {
  assert.match(read('../src/components/FuelCard.tsx'), /if \(IS_NATIVE_APP\) return null/)
})
