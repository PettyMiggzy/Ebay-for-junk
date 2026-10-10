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
  if (cmd === 'on' && !(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_WEBHOOK_SECRET)) {
    console.error('STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET are not set on this server, so checkout would fail. Add them to .env first.')
    process.exit(1)
  }
  if (cmd !== 'status') await c.query("insert into jj.settings (key, value) values ('billing_open', $1) on conflict (key) do update set value = excluded.value, updated_at = now()", [cmd === 'on' ? '1' : '0'])
  const r = await c.query("select key, value from jj.settings where key in ('billing_open','launch_free','subscriptions_start') order by key")
  console.log(Object.fromEntries(r.rows.map((x) => [x.key, x.value])))
} finally {
  await c.end()
}
