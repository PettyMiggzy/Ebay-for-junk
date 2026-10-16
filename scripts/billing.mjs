// Open or close paid plans (Stripe checkout). Closed means nobody can start a payment, whatever the website shows.
//   docker compose exec app node scripts/billing.mjs on       open paid plans (do this only after the date was announced)
//   docker compose exec app node scripts/billing.mjs off      close them again (people who already pay keep their plan)
//   docker compose exec app node scripts/billing.mjs status
import pg from 'pg'

const cmd = process.argv[2]
if (!['on', 'off', 'status'].includes(cmd ?? '')) {
  console.error('Usage: billing.mjs on | off | status')
  process.exit(1)
}
const url = process.env.DATABASE_URL
if (!url) {
  console.error('Set DATABASE_URL first.')
  process.exit(1)
}
const ssl = process.env.DATABASE_SSL === '1' ? { rejectUnauthorized: process.env.DATABASE_SSL_VERIFY !== '0' } : undefined
const c = new pg.Client({ connectionString: url, ssl })
await c.connect()
try {
  const provider = (await c.query("select value from jj.settings where key = 'billing_provider'")).rows[0]?.value === 'stripe' ? 'stripe' : 'square'
  const need = provider === 'stripe' ? ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET'] : ['SQUARE_ACCESS_TOKEN', 'SQUARE_APPLICATION_ID', 'SQUARE_LOCATION_ID', 'SQUARE_WEBHOOK_SIGNATURE_KEY']
  const missing = need.filter((k) => !process.env[k])
  if (cmd === 'on' && missing.length) {
    console.error(`Paid plans use ${provider}, and ${missing.join(', ')} ${missing.length > 1 ? 'are' : 'is'} not set on this server, so checkout would fail. Add them to .env first.`)
    process.exit(1)
  }
  if (cmd === 'on' && process.env.SQUARE_ENV === 'sandbox' && provider === 'square') {
    console.error('SQUARE_ENV is set to sandbox, which is Square\'s play-money mode: anyone with Square\'s public test card number would get a paid plan, and real cards would be declined. Put your real (production) Square keys in .env, remove SQUARE_ENV=sandbox, restart the app, then run this again.')
    process.exit(1)
  }
  if (cmd !== 'status') await c.query("insert into jj.settings (key, value) values ('billing_open', $1) on conflict (key) do update set value = excluded.value, updated_at = now()", [cmd === 'on' ? '1' : '0'])
  const r = await c.query("select key, value from jj.settings where key in ('billing_open','launch_free','subscriptions_start') order by key")
  const out = Object.fromEntries(r.rows.map((x) => [x.key, x.value]))
  console.log(out)
  if (cmd === 'on' && out.launch_free === '1') console.log('Note: the free launch is still ON, so the Pricing page still says "Free during launch" and hauler plans are not offered yet. Turn it off when the announced date arrives: node scripts/launch.mjs off')
} finally {
  await c.end()
}
