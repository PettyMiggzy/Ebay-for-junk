// A plain-text snapshot of who has signed up and where jobs are going unanswered. Run on the server:
//   docker compose exec app node scripts/report.mjs            (add --days 30 to look further back)
// It shows names, emails and phone numbers, so keep it to yourself.
import pg from 'pg'

const days = Number(process.argv[process.argv.indexOf('--days') + 1]) || 7
const url = process.env.DATABASE_URL
if (!url) { console.error('Set DATABASE_URL first.'); process.exit(1) }
const ssl = process.env.DATABASE_SSL === '1' ? { rejectUnauthorized: process.env.DATABASE_SSL_VERIFY !== '0' } : undefined
const c = new pg.Client({ connectionString: url, ssl })
await c.connect()
const q = async (sql, p = []) => (await c.query(sql, p)).rows
const line = (t) => console.log('\n' + t + '\n' + '-'.repeat(t.length))
try {
  const [t] = await q(`select count(*)::int accounts, count(*) filter (where role='hauler')::int haulers, count(*) filter (where role in ('customer','commercial'))::int posters,
                              count(*) filter (where created_at > now() - make_interval(days => $1))::int recent from jj.accounts`, [days])
  line('Totals')
  console.log(`accounts ${t.accounts} (haulers ${t.haulers}, posters ${t.posters}), new in the last ${days} days: ${t.recent}`)

  line('Haulers and open jobs by state or province')
  const byState = await q(`select coalesce(m.region, '(no city yet)') as region, count(distinct a.id) filter (where a.role='hauler')::int as haulers,
                                  (select count(*)::int from jj.listings l join jj.metros lm on lm.id=l.metro_id where lm.region = m.region and l.status='open') as open_jobs
                             from jj.accounts a left join jj.metros m on m.id=a.metro_id group by m.region order by haulers desc, open_jobs desc`)
  console.table(byState)

  line('Open jobs with no bids for over 24 hours (people waiting)')
  console.table(await q(`select l.title, m.city || ', ' || m.region as place, l.get_it_now_cents/100 as price, to_char(l.created_at, 'Mon DD HH24:MI') as posted,
                                (select count(*)::int from jj.accounts a join jj.metros hm on hm.id=a.metro_id where a.role='hauler' and hm.region=m.region) as haulers_in_state
                           from jj.listings l join jj.metros m on m.id=l.metro_id
                          where l.status='open' and not exists (select 1 from jj.bids b where b.listing_id=l.id) and l.created_at < now() - interval '24 hours' order by l.created_at limit 30`))

  line(`Newest sign-ups (last ${days} days), for outreach`)
  console.table(await q(`select to_char(a.created_at,'Mon DD HH24:MI') as joined, a.role, a.name, a.email, coalesce(a.phone,'') as phone, coalesce(m.city || ', ' || m.region, '') as place,
                                coalesce((select bool_or(c.enabled) from jj.channels c where c.account_id=a.id and c.channel='email'), false) as email_alerts
                           from jj.accounts a left join jj.metros m on m.id=a.metro_id where a.created_at > now() - make_interval(days => $1) order by a.created_at desc limit 60`, [days]))

  line(`Marketplace health (jobs posted in the last ${days} days)`)
  console.table(await q(`with j as (
      select l.id, l.created_at, (select min(b.created_at) from jj.bids b where b.listing_id = l.id) as first_bid,
             (select count(*) from jj.bids b where b.listing_id = l.id)::int as nbids, exists (select 1 from jj.awards a where a.listing_id = l.id) as hired
        from jj.listings l where l.created_at > now() - make_interval(days => $1))
    select count(*)::int as jobs,
           coalesce(round(100.0 * count(*) filter (where first_bid <= created_at + interval '24 hours') / nullif(count(*), 0)), 0)::int as pct_bid_within_24h,
           coalesce(round(extract(epoch from percentile_cont(0.5) within group (order by first_bid - created_at)) / 60), 0)::int as median_min_to_first_bid,
           coalesce(round(100.0 * count(*) filter (where hired) / nullif(count(*), 0)), 0)::int as pct_hired,
           coalesce(round(avg(nbids), 1), 0) as avg_bids_per_job from j`, [days]))
  console.table(await q(`select (select count(*)::int from jj.awards where status = 'completed') as completed_jobs,
                                (select coalesce(round(avg(rating), 2), 0) from jj.awards where rating is not null) as avg_rating,
                                (select count(*)::int from jj.award_log) as fell_through,
                                (select count(*)::int from jj.accounts where strikes > 0) as accounts_with_strikes,
                                (select count(*)::int from jj.reports where status = 'open') as open_reports`))

  line('Email queue')
  console.table(await q("select status, count(*)::int as n from jj.notification_queue where channel='email' group by status order by status"))
  line('Account emails (confirm your email, password reset). If "failed" is not zero, sign-up emails are not arriving: check the mail settings.')
  console.table(await q("select status, count(*)::int as n from jj.system_mail group by status order by status"))
  console.table(await q("select left(coalesce(last_error, ''), 120) as latest_error, count(*)::int as n from jj.system_mail where last_error is not null group by 1 order by n desc limit 5"))
} finally {
  await c.end()
}
