// Review reported listings and take them down or put them back. Run on the server:
//   docker compose exec app node scripts/moderate.mjs list                   open reports, newest first, with the listing and who posted it
//   docker compose exec app node scripts/moderate.mjs hide <listing-id> [why]    take a listing down (it disappears from the site and no one can bid)
//   docker compose exec app node scripts/moderate.mjs restore <listing-id>       put it back
//   docker compose exec app node scripts/moderate.mjs dismiss <listing-id>       close its reports without changing the listing
// Reported hauler profiles and dumpster company pages:
//   ... moderate.mjs accounts                       open reports on people's pages
//   ... moderate.mjs hide-account <account-id>      take a hauler profile / dumpster page down
//   ... moderate.mjs restore-account <account-id>   put it back and close its reports
//   ... moderate.mjs dismiss-account <account-id>   close its reports without changing the page
import pg from 'pg'

const [cmd, id, ...why] = process.argv.slice(2)
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
if (!['list', 'hide', 'restore', 'dismiss', 'accounts', 'hide-account', 'restore-account', 'dismiss-account'].includes(cmd ?? '') || (!['list', 'accounts'].includes(cmd ?? '') && !UUID.test(id ?? ''))) {
  console.error('Usage: moderate.mjs list | hide <listing-id> [why] | restore <listing-id> | dismiss <listing-id> | accounts | hide-account <id> | restore-account <id> | dismiss-account <id>')
  process.exit(1)
}
const url = process.env.DATABASE_URL
if (!url) { console.error('Set DATABASE_URL first.'); process.exit(1) }
const ssl = process.env.DATABASE_SSL === '1' ? { rejectUnauthorized: process.env.DATABASE_SSL_VERIFY !== '0' } : undefined
const c = new pg.Client({ connectionString: url, ssl })
await c.connect()
try {
  if (cmd === 'accounts') {
    const { rows } = await c.query(`select r.target_id as id, r.kind, a.name, a.email, count(*)::int as reports, string_agg(distinct r.reason, ', ') as reasons,
                                           coalesce((select p.hidden from jj.hauler_profiles p where p.account_id = r.target_id), (select d.hidden from jj.dumpster_companies d where d.account_id = r.target_id)) as hidden, max(r.created_at)::text as latest
                                      from jj.user_reports r join jj.accounts a on a.id = r.target_id where r.status = 'open' group by r.target_id, r.kind, a.name, a.email order by max(r.created_at) desc`)
    console.table(rows)
  } else if (cmd === 'hide-account' || cmd === 'restore-account') {
    const hide = cmd === 'hide-account'
    const h = await c.query('update jj.hauler_profiles set hidden = $2 where account_id = $1', [id, hide])
    const d = await c.query('update jj.dumpster_companies set hidden = $2 where account_id = $1', [id, hide])
    await c.query("update jj.user_reports set status = $2 where target_id = $1 and status = 'open'", [id, hide ? 'actioned' : 'dismissed'])
    console.log(h.rowCount + d.rowCount ? `${hide ? 'hidden' : 'restored'}: ${h.rowCount} hauler profile, ${d.rowCount} dumpster page` : 'no such hauler profile or dumpster page')
  } else if (cmd === 'dismiss-account') {
    const r = await c.query("update jj.user_reports set status = 'dismissed' where target_id = $1 and status = 'open'", [id])
    console.log(`${r.rowCount} reports dismissed`)
  } else if (cmd === 'list') {
    const { rows } = await c.query(`select l.id, l.title, l.status, l.hidden, a.email as posted_by, count(*)::int as reports, string_agg(distinct r.reason, ', ') as reasons, max(r.created_at)::text as latest
                                      from jj.reports r join jj.listings l on l.id = r.listing_id join jj.accounts a on a.id = l.owner_id
                                     where r.status = 'open' group by l.id, a.email order by max(r.created_at) desc`)
    console.table(rows)
  } else if (cmd === 'hide') {
    const r = await c.query("update jj.listings set hidden = true, hidden_reason = $2 where id = $1 returning title", [id, why.join(' ').slice(0, 200) || 'moderator'])
    await c.query("update jj.reports set status = 'actioned' where listing_id = $1 and status = 'open'", [id])
    console.log(r.rowCount ? `hidden: ${r.rows[0].title}` : 'no such listing')
  } else if (cmd === 'restore') {
    const r = await c.query("update jj.listings set hidden = false, hidden_reason = null where id = $1 returning title", [id])
    await c.query("update jj.reports set status = 'dismissed' where listing_id = $1 and status = 'open'", [id])
    console.log(r.rowCount ? `restored: ${r.rows[0].title}` : 'no such listing')
  } else {
    const r = await c.query("update jj.reports set status = 'dismissed' where listing_id = $1 and status = 'open'", [id])
    console.log(`${r.rowCount} reports dismissed`)
  }
} finally {
  await c.end()
}
