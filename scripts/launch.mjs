// Turn the free launch on or off, and set the date paid plans begin.
//   npm run launch:free -- on 2026-12-01     free bidding and free email alerts for everyone; show that date
//   npm run launch:free -- on                free, with no date yet
//   npm run launch:free -- off               back to paid plans
//   npm run launch:free -- status
// Run on the server:  docker compose exec app node scripts/launch.mjs on 2026-12-01   (DATABASE_URL is already set there)
import pg from 'pg'

const [cmd, date] = process.argv.slice(2)
if (!['on', 'off', 'status'].includes(cmd ?? '')) {
  console.error('Usage: launch.mjs on [YYYY-MM-DD] | off | status')
  process.exit(1)
}
if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
  console.error('The date must look like 2026-12-01')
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
  if (cmd !== 'status') {
    await c.query("insert into jj.settings (key, value) values ('launch_free', $1) on conflict (key) do update set value = excluded.value, updated_at = now()", [cmd === 'on' ? '1' : '0'])
    // the date is only changed when you give one, so turning free launch on again keeps the date you already set
    if (cmd === 'on' && date) await c.query("insert into jj.settings (key, value) values ('subscriptions_start', $1) on conflict (key) do update set value = excluded.value, updated_at = now()", [date])
  }
  const { rows } = await c.query("select key, value from jj.settings where key <> 'unsub_secret' order by key")   // never print the unsubscribe secret: terminal output gets pasted into chats
  console.log(Object.fromEntries(rows.map((r) => [r.key, r.value || '(none)'])))
} finally {
  await c.end()
}
