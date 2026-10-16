// Prints accounts as CSV so you can announce the day paid plans begin.
//   docker compose exec app node scripts/export-emails.mjs --role hauler > haulers.csv      (--role customer | dumpster | all)
// These are service notices about the plan change. Check the email-marketing rules for your country before sending anything promotional.
import pg from 'pg'

const i = process.argv.indexOf('--role')
const role = i > 0 ? process.argv[i + 1] : 'hauler'
if (!['hauler', 'customer', 'dumpster', 'all'].includes(role)) { console.error('--role must be hauler, customer, dumpster or all'); process.exit(1) }
const url = process.env.DATABASE_URL
if (!url) { console.error('Set DATABASE_URL first.'); process.exit(1) }
const ssl = process.env.DATABASE_SSL === '1' ? { rejectUnauthorized: process.env.DATABASE_SSL_VERIFY !== '0' } : undefined
const c = new pg.Client({ connectionString: url, ssl })
await c.connect()
// Same rule as csvCell in api/_lib/service.ts: a leading = + - @ tab, carriage return, vertical tab or form feed is neutralised so a spreadsheet never runs a name as a formula; line breaks and quotes are quoted.
const esc = (v) => { let s = String(v ?? ''); if (/^[=+\-@\t\r\v\f]/.test(s)) s = "'" + s; return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s }
try {
  const { rows } = await c.query(
    `select a.email, a.name, a.role, coalesce(m.city,'') city, coalesce(m.region,'') region, to_char(a.created_at,'YYYY-MM-DD') joined
       from jj.accounts a left join jj.metros m on m.id=a.metro_id
      where a.deleted_at is null and ($1 = 'all' or (case when $1='hauler' then a.role='hauler' when $1='dumpster' then a.role='dumpster' else a.role in ('customer','commercial') end)) order by a.created_at`, [role])
  console.log('email,name,role,city,region,joined')
  for (const r of rows) console.log([r.email, r.name, r.role, r.city, r.region, r.joined].map(esc).join(','))
} finally {
  await c.end()
}
