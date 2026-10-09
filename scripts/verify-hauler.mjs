// Mark a hauler as Verified (or remove it). Do this only AFTER you have looked at their business license and insurance papers.
//   docker compose exec app node scripts/verify-hauler.mjs list                 haulers waiting, and who is verified
//   docker compose exec app node scripts/verify-hauler.mjs on <email>           show the Verified badge
//   docker compose exec app node scripts/verify-hauler.mjs off <email>          take it away (expired insurance, complaints)
import pg from 'pg'

const [cmd, email] = process.argv.slice(2)
if (!['list', 'on', 'off'].includes(cmd ?? '') || (cmd !== 'list' && !email?.includes('@'))) {
  console.error('Usage: verify-hauler.mjs list | on <email> | off <email>')
  process.exit(1)
}
const url = process.env.DATABASE_URL
if (!url) { console.error('Set DATABASE_URL first.'); process.exit(1) }
const ssl = process.env.DATABASE_SSL === '1' ? { rejectUnauthorized: process.env.DATABASE_SSL_VERIFY !== '0' } : undefined
const c = new pg.Client({ connectionString: url, ssl })
await c.connect()
try {
  if (cmd === 'list') {
    const { rows } = await c.query(`select a.email, a.name, a.tier, p.insured as says_insured, p.licensed as says_licensed, p.verified_at::date::text as verified_on
                                      from jj.hauler_profiles p join jj.accounts a on a.id = p.account_id order by p.verified_at desc nulls first, a.created_at desc limit 100`)
    console.table(rows)
  } else {
    // a profile row may not exist yet for a new hauler, so make one
    const acct = await c.query("select id from jj.accounts where lower(email) = lower($1) and role = 'hauler'", [email])
    if (!acct.rowCount) { console.log('no hauler account with that email'); process.exit(1) }
    await c.query('insert into jj.hauler_profiles (account_id) values ($1) on conflict do nothing', [acct.rows[0].id])
    await c.query(`update jj.hauler_profiles set verified_at = ${cmd === 'on' ? 'now()' : 'null'} where account_id = $1`, [acct.rows[0].id])
    console.log(cmd === 'on' ? 'verified' : 'verification removed')
  }
} finally {
  await c.end()
}
