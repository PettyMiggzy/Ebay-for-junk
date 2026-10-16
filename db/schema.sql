-- Junk Junkies database schema (PostgreSQL 15+, Neon-compatible).
-- Everything lives in schema "jj". Money is stored as integer cents.
-- Auction rules are enforced inside the database functions at the bottom so they are
-- atomic and race-safe no matter which client calls them.

create schema if not exists jj;

-- ---------- reference data ----------
create table if not exists jj.metros (
  id text primary key,
  city text not null,
  region text not null,
  country text not null check (country in ('US','CA')),
  lat double precision not null,
  lng double precision not null
);
insert into jj.metros (id, city, region, country, lat, lng) values
  ('dal','Dallas','TX','US',32.7767,-96.7970),('hou','Houston','TX','US',29.7604,-95.3698),
  ('aus','Austin','TX','US',30.2672,-97.7431),('atl','Atlanta','GA','US',33.7490,-84.3880),
  ('chi','Chicago','IL','US',41.8781,-87.6298),('den','Denver','CO','US',39.7392,-104.9903),
  ('phx','Phoenix','AZ','US',33.4484,-112.0740),('ind','Indianapolis','IN','US',39.7684,-86.1581),
  ('lax','Los Angeles','CA','US',34.0522,-118.2437),('nyc','New York','NY','US',40.7128,-74.0060),
  ('tor','Toronto','ON','CA',43.6532,-79.3832),('cal','Calgary','AB','CA',51.0447,-114.0719),
  ('van','Vancouver','BC','CA',49.2827,-123.1207),('mtl','Montreal','QC','CA',45.5017,-73.5673)
on conflict (id) do nothing;

-- ---------- accounts ----------
create table if not exists jj.accounts (
  id uuid primary key default gen_random_uuid(),
  auth_id text unique,                       -- subject id from the auth provider
  email text not null,
  name text not null,
  role text not null default 'hauler' check (role in ('customer','hauler','commercial')),
  tier text not null default 'free' check (tier in ('free','hauler','pro','crew')),
  metro_id text references jj.metros(id),
  radius_mi int not null default 25 check (radius_mi between 5 and 3000),
  company text,
  industry text,
  terms_version text,
  terms_at timestamptz,
  phone text,                                -- digits only; shared with the other side only after a job is awarded
  strikes int not null default 0,            -- no-shows and late cancels; 3 suspends bidding and posting
  job_alerts boolean not null default true,  -- email me new jobs near me (only sent if the email channel is on)
  created_at timestamptz not null default now()
);
create unique index if not exists accounts_email_uq on jj.accounts (lower(email));

create table if not exists jj.hauler_profiles (
  account_id uuid primary key references jj.accounts(id) on delete cascade,
  bio text not null default '',
  services text[] not null default '{}',
  states text[] not null default '{}',
  insured boolean not null default false,       -- self-reported, not verified
  licensed boolean not null default false,      -- self-reported, not verified
  fleet text not null default '',
  rating numeric(2,1) not null default 0,
  review_count int not null default 0,
  jobs_completed int not null default 0
);
-- verified_at is set only by the owner, by hand, after checking the hauler's license and insurance papers (scripts/verify-hauler.mjs).
-- No API route writes it. Existing databases get the column from this line.
alter table jj.hauler_profiles add column if not exists verified_at timestamptz;

create table if not exists jj.crew_members (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references jj.accounts(id) on delete cascade,
  name text not null,
  role text not null default 'Hauler',
  created_at timestamptz not null default now()
);

create table if not exists jj.saved_haulers (
  account_id uuid not null references jj.accounts(id) on delete cascade,
  hauler_id uuid not null references jj.accounts(id) on delete cascade,
  primary key (account_id, hauler_id)
);

-- ---------- billing (filled in by the Stripe webhook later) ----------
create table if not exists jj.subscriptions (
  account_id uuid primary key references jj.accounts(id) on delete cascade,
  tier text not null check (tier in ('hauler','pro','crew')),
  status text not null default 'active',
  stripe_customer_id text,
  stripe_subscription_id text,
  current_period_end timestamptz,
  updated_at timestamptz not null default now()
);

alter table jj.subscriptions add column if not exists provider text not null default 'stripe';
alter table jj.subscriptions drop constraint if exists subscriptions_tier_check;
alter table jj.subscriptions add constraint subscriptions_tier_check check (tier in ('hauler','pro','crew','partner'));
-- Stripe customer per account (created at the first checkout) and the events already handled (Stripe may send one twice).
create table if not exists jj.billing_customers (
  account_id uuid primary key references jj.accounts(id) on delete cascade,
  stripe_customer_id text not null unique,
  created_at timestamptz not null default now()
);
-- the customer id column holds the payment provider's customer id (Stripe or Square)
alter table jj.billing_customers add column if not exists provider text not null default 'stripe';
create table if not exists jj.stripe_events (
  id text primary key,
  type text not null,
  received_at timestamptz not null default now()
);

-- ---------- notifications & consent ----------
-- Append-only record of every consent grant/withdrawal (keep for compliance audits).
create table if not exists jj.consents (
  id bigserial primary key,
  account_id uuid not null references jj.accounts(id) on delete cascade,
  kind text not null check (kind in ('terms','privacy','email','sms')),
  granted boolean not null,
  version text not null,
  text_snapshot text,                     -- the exact wording the person agreed to
  source text,                            -- e.g. 'signup', 'account-settings', 'sms-stop'
  at timestamptz not null default now()
);
create index if not exists consents_account_idx on jj.consents (account_id, kind, at desc);

create table if not exists jj.channels (
  account_id uuid not null references jj.accounts(id) on delete cascade,
  channel text not null check (channel in ('email','sms')),
  address text not null,
  enabled boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (account_id, channel)
);

-- Outbox: a worker (email provider / Twilio) drains this. Nothing is sent from the database.
create table if not exists jj.notification_queue (
  id bigserial primary key,
  account_id uuid not null references jj.accounts(id) on delete cascade,
  channel text not null check (channel in ('email','sms','push')),
  kind text not null,                     -- outbid | new_bid | won | awarded | new_job | new_offer | offer_declined | quiet | digest | rated | job_reopened | choose | adjustment_request | adjustment_answer
  payload jsonb not null default '{}',
  status text not null default 'pending' check (status in ('pending','sending','sent','failed')),
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  attempts int not null default 0,
  last_error text,
  claimed_at timestamptz,                 -- when a sender picked it up
  next_try timestamptz not null default now()
);
create index if not exists notification_queue_pending_idx on jj.notification_queue (status, created_at);

-- ---------- marketplace ----------
create table if not exists jj.listings (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references jj.accounts(id),
  title text not null check (char_length(title) between 4 and 80),
  description text not null check (char_length(description) between 10 and 1000),
  category text not null,
  size text not null,
  access text not null,
  metro_id text not null references jj.metros(id),
  lat double precision not null,
  lng double precision not null,
  get_it_now_cents int not null check (get_it_now_cents >= 5000),   -- nobody hauls for under $50
  floor_cents int not null,
  created_at timestamptz not null default now(),
  early_until timestamptz not null,       -- Pro and Crew bid first until this time
  ends_at timestamptz not null,
  status text not null default 'open' check (status in ('open','choosing','awarded','closed','expired','cancelled')),
  commercial_company text,
  recurrence text,
  nudged_at timestamptz,                 -- when the owner was told 'no bids yet'
  special text[] not null default '{}',  -- items dumps often surcharge (freon, tires, ...), shown to haulers
  pickup_on date,                        -- the day the customer needs it gone (null = any day)
  auto_accept_cents int,                 -- the first bid at or under this hires the hauler instantly
  digest boolean not null default false, -- text/email the 3 lowest bids every 24 hours
  digest_at timestamptz,
  hidden boolean not null default false,  -- taken down pending review (reports or a moderator)
  hidden_reason text,
  pick_until timestamptz                  -- after the auction ends, the customer chooses until this time; then the lowest bid wins
);
create index if not exists listings_open_idx on jj.listings (status, ends_at);
create index if not exists listings_metro_idx on jj.listings (metro_id, status);

create table if not exists jj.listing_photos (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references jj.listings(id) on delete cascade,
  url text not null,
  position int not null default 0
);

create table if not exists jj.bids (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references jj.listings(id) on delete cascade,
  hauler_id uuid not null references jj.accounts(id),
  amount_cents int not null check (amount_cents > 0),
  created_at timestamptz not null default now()
);
create index if not exists bids_listing_idx on jj.bids (listing_id, amount_cents, created_at);

-- A hauler who thinks the Get It Now price is too low can offer a higher price. Only while there are no bids.
create table if not exists jj.offers (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references jj.listings(id) on delete cascade,
  hauler_id uuid not null references jj.accounts(id),
  amount_cents int not null check (amount_cents > 0),
  note text not null default '' check (char_length(note) <= 280),
  status text not null default 'pending' check (status in ('pending','accepted','declined','lapsed')),
  created_at timestamptz not null default now(),
  unique (listing_id, hauler_id)
);
create index if not exists offers_listing_idx on jj.offers (listing_id, status);

create table if not exists jj.awards (
  listing_id uuid primary key references jj.listings(id) on delete cascade,
  hauler_id uuid not null references jj.accounts(id),
  amount_cents int not null,
  via text not null check (via in ('bid','buy','accepted','offer','auto')),
  at timestamptz not null default now(),
  status text not null default 'hired' check (status in ('hired','completed','customer_no_show')),
  completed_at timestamptz,
  rating int check (rating between 1 and 5),
  review text check (char_length(review) <= 500),
  original_cents int                       -- the price at hiring, kept when a price change was agreed
);

-- History of awards that fell through (hauler no-show or cancel), so nothing is lost when a job reopens.
create table if not exists jj.award_log (
  id bigserial primary key,
  listing_id uuid not null references jj.listings(id) on delete cascade,
  hauler_id uuid not null references jj.accounts(id),
  amount_cents int not null,
  outcome text not null check (outcome in ('no_show','hauler_cancelled')),
  at timestamptz not null default now()
);
-- Haulers who dropped a job cannot bid on it again.
create table if not exists jj.listing_blocks (
  listing_id uuid not null references jj.listings(id) on delete cascade,
  account_id uuid not null references jj.accounts(id),
  primary key (listing_id, account_id)
);

-- Email confirmation and password reset. Only the SHA-256 of a link's token is stored; the token itself exists only in the email.
alter table jj.accounts add column if not exists email_verified_at timestamptz;
create table if not exists jj.email_tokens (
  token_hash text primary key,
  account_id uuid not null references jj.accounts(id) on delete cascade,
  kind text not null check (kind in ('verify','reset')),
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists email_tokens_acct_idx on jj.email_tokens (account_id, kind, created_at);
-- Account emails (confirm your email, reset your password) are not alerts, so they do not depend on alert consent and have their own queue.
create table if not exists jj.system_mail (
  id bigserial primary key,
  to_email text not null,
  subject text not null,
  body text,                               -- cleared once sent, because it holds a one-time link
  status text not null default 'pending' check (status in ('pending','sending','sent','failed')),
  attempts int not null default 0,
  last_error text,
  claimed_at timestamptz,
  next_try timestamptz not null default now(),
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index if not exists system_mail_pending_idx on jj.system_mail (status, next_try);

-- Photos people upload for their jobs. The files live on the server's disk (UPLOAD_DIR); this table only counts them per account.
create table if not exists jj.uploads (
  name text primary key,
  account_id uuid not null references jj.accounts(id) on delete cascade,
  bytes int not null,
  created_at timestamptz not null default now()
);
create index if not exists uploads_acct_idx on jj.uploads (account_id, created_at);
-- Reserve a place for one upload, enforcing the daily cap. Takes a per-account lock so parallel uploads cannot all pass the check.
create or replace function jj.reserve_upload(p_account uuid, p_name text, p_bytes int, p_max int) returns boolean language plpgsql as $$
begin
  perform pg_advisory_xact_lock(hashtext('upload:' || p_account::text));
  if (select count(*) from jj.uploads where account_id = p_account and created_at > now() - interval '1 day') >= p_max then return false; end if;
  insert into jj.uploads (name, account_id, bytes) values (p_name, p_account, p_bytes);
  return true;
end $$;

-- ---------- helpers ----------
create or replace function jj.tier_rank(t text) returns int language sql immutable as $$
  select case t when 'hauler' then 1 when 'pro' then 2 when 'crew' then 3 else 0 end
$$;

create or replace function jj.tier_radius(t text) returns int language sql immutable as $$
  select case t when 'hauler' then 25 when 'pro' then 100 when 'crew' then 3000 else 10 end
$$;

-- ---------- launch settings ----------
-- While launch_free is on, every account bids like a Hauler plan (25 mile radius) and email alerts are free for everyone.
-- Turn it off when subscriptions start:  npm run launch:free -- off      (see scripts/launch.mjs)
create table if not exists jj.settings (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);
insert into jj.settings (key, value) values ('launch_free', '0'), ('subscriptions_start', ''), ('billing_open', '0'), ('billing_provider', 'square') on conflict (key) do nothing;
-- One-click unsubscribe from alert emails: every email carries a link made from this secret and the account id, so no sign-in is needed.
insert into jj.settings (key, value) values ('unsub_secret', md5(gen_random_uuid()::text || gen_random_uuid()::text)) on conflict (key) do nothing;
create or replace function jj.unsub_token(p_account uuid) returns text language sql stable as $$
  select encode(sha256(convert_to((select value from jj.settings where key = 'unsub_secret') || ':' || p_account::text, 'UTF8')), 'hex')
$$;
create or replace function jj.unsubscribe_email(p_account uuid, p_token text) returns boolean language plpgsql as $$
begin
  if p_token is null or p_token is distinct from jj.unsub_token(p_account) then return false; end if;
  update jj.channels set enabled = false, updated_at = now() where account_id = p_account and channel = 'email';
  insert into jj.consents (account_id, kind, granted, version, text_snapshot, source)
    values (p_account, 'email', false, 'unsubscribe-link', 'Turned off with the unsubscribe link in an email', 'unsubscribe-link');
  return true;
end $$;
create or replace function jj.launch_free() returns boolean language sql stable as $$
  select coalesce((select value = '1' from jj.settings where key = 'launch_free'), false)
$$;
create or replace function jj.effective_tier(t text) returns text language sql stable as $$
  select case when t = 'free' and jj.launch_free() then 'hauler' else t end
$$;

create or replace function jj.miles(lat1 float8, lng1 float8, lat2 float8, lng2 float8) returns float8
language sql immutable as $$
  select 2 * 3958.8 * asin(sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2) +
    cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)))
$$;

-- email alerts need Pro or above; text alerts need Crew
create or replace function jj.channel_allowed(t text, ch text) returns boolean language sql immutable as $$
  select case ch when 'email' then jj.tier_rank(t) >= 2 when 'sms' then jj.tier_rank(t) >= 3 else false end
$$;

-- Hauler plans gate alert channels. Customers and businesses posting jobs always get notices about their own listings, and dumpster companies always get email about quote requests.
create or replace function jj.channel_ok(p_role text, p_tier text, ch text) returns boolean language sql stable as $$
  select p_role in ('customer','commercial') or (p_role = 'dumpster' and ch = 'email') or jj.channel_allowed(jj.effective_tier(p_tier), ch) or (ch = 'email' and jj.launch_free())
$$;

-- ---------- views ----------
create or replace view jj.listing_summary as
select l.*,
       (select min(b.amount_cents) from jj.bids b where b.listing_id = l.id) as low_cents,
       (select count(*) from jj.bids b where b.listing_id = l.id)::int as bid_count,
       (now() < l.early_until) as early_access
from jj.listings l;



-- ---------- service areas: a hauler works around the home city plus extra cities in the same state or province ----------
alter table jj.accounts add column if not exists areas_changed_at timestamptz;
create table if not exists jj.service_areas (
  account_id uuid not null references jj.accounts(id) on delete cascade,
  metro_id text not null references jj.metros(id),
  radius_mi int not null check (radius_mi between 5 and 3000),
  primary key (account_id, metro_id)
);
-- Cities per hauler counting the home city. Everyone gets 5 during the free launch. After it: Hauler 3, Pro 10, Crew 25 (my starting numbers; change them here).
drop function if exists jj.area_limit();
create or replace function jj.area_limit(p_tier text) returns int language sql stable as $$
  select case when jj.launch_free() then 5 else case jj.effective_tier(p_tier) when 'crew' then 25 when 'pro' then 10 when 'hauler' then 3 else 1 end end
$$;

-- Is a point inside the home radius or any extra city's radius? Each radius is capped by the plan.
create or replace function jj.in_service_area(h jj.accounts, p_lat double precision, p_lng double precision) returns boolean language sql stable as $$
  select exists (select 1 from jj.metros m where m.id = h.metro_id and jj.miles(m.lat, m.lng, p_lat, p_lng) <= least(h.radius_mi, jj.tier_radius(jj.effective_tier(h.tier))))
      -- only as many extra cities as the plan allows count (the first ones alphabetically), so a downgrade cannot keep extra cities
      or exists (select 1 from (select s0.* from jj.service_areas s0 where s0.account_id = h.id order by s0.metro_id limit greatest(jj.area_limit(h.tier) - 1, 0)) s join jj.metros sm on sm.id = s.metro_id
                  where jj.miles(sm.lat, sm.lng, p_lat, p_lng) <= least(s.radius_mi, jj.tier_radius(jj.effective_tier(h.tier))))
$$;

-- ---------- auction functions (errors are raised as short codes the API maps to messages) ----------
-- Nobody sits on a pile of hired jobs (a hauler could otherwise claim and release jobs to read customers' contact details): 10 at once, 30 for Crew (the team plan).
-- Only jobs still ahead count: the pickup day was at most 2 days ago (14 days after hiring for an any-day job). Customers often never tap "done", and that must not lock a hauler out.
-- It takes ONE shared lock first, so many requests at the same moment (one per job) are counted one after another and cannot all slip under the limit.
-- (One lock for everyone, not one per hauler: a transaction can check several haulers, and per-hauler locks taken in different orders deadlocked on a real database.)
create index if not exists awards_hauler_idx on jj.awards (hauler_id, status);
drop function if exists jj._hauler_full(uuid);
create or replace function jj._hauler_full(p_hauler uuid) returns boolean language plpgsql as $$
begin
  perform pg_advisory_xact_lock(hashtext('hauler-jobs'));
  return (select count(*) from jj.awards x join jj.listings lx on lx.id = x.listing_id
           where x.hauler_id = p_hauler and x.status = 'hired' and coalesce(lx.pickup_on + 2, (x.at + interval '14 days')::date) >= current_date)
         >= (case when (select tier from jj.accounts where id = p_hauler) = 'crew' then 30 else 10 end);
end $$;

create or replace function jj._bid_gate(l jj.listings, h jj.accounts) returns void language plpgsql as $$
declare m jj.metros; lm jj.metros;
begin
  if l.status <> 'open' or now() >= l.ends_at then raise exception 'auction_closed'; end if;
  if l.hidden then raise exception 'listing_hidden'; end if;
  if l.owner_id = h.id then raise exception 'own_listing'; end if;
  if h.deleted_at is not null then raise exception 'account_not_found'; end if;
  if h.strikes >= 3 then raise exception 'suspended'; end if;
  if jj._hauler_full(h.id) then raise exception 'too_many_jobs'; end if;   -- (also checked when a customer accepts a bid or offer, and when a bid wins by default)
  if exists (select 1 from jj.listing_blocks where listing_id = l.id and account_id = h.id) then raise exception 'blocked_from_job'; end if;
  if exists (select 1 from jj.user_blocks where (blocker_id = l.owner_id and blocked_id = h.id) or (blocker_id = h.id and blocked_id = l.owner_id)) then raise exception 'user_blocked'; end if;
  if jj.tier_rank(jj.effective_tier(h.tier)) < 1 then raise exception 'subscription_required'; end if;
  if now() < l.early_until and jj.tier_rank(h.tier) < 2 then raise exception 'early_access'; end if;
  select * into m from jj.metros where id = h.metro_id;
  if not found then raise exception 'home_city_required'; end if;
  -- Only Crew (fleets, multiple trucks) works outside its home state or province.
  select * into lm from jj.metros where id = l.metro_id;
  if h.tier <> 'crew' and (lm.region, lm.country) is distinct from (m.region, m.country) then raise exception 'outside_state'; end if;
  if not jj.in_service_area(h, l.lat, l.lng) then
    raise exception 'outside_radius';
  end if;
end $$;

create or replace function jj.create_listing(
  p_owner uuid, p_title text, p_desc text, p_category text, p_size text, p_access text,
  p_metro text, p_price_cents int, p_hours int, p_photos text[],
  p_company text default null, p_recurrence text default null, p_special text[] default '{}',
  p_pickup date default null, p_auto int default null, p_digest boolean default false
) returns jj.listings language plpgsql as $$
declare m jj.metros; l jj.listings; i int;
begin
  if p_hours < 2 or p_hours > 72 then raise exception 'bad_duration'; end if;
  if p_price_cents < 5000 then raise exception 'price_too_low'; end if;
  if exists (select 1 from unnest(coalesce(p_photos, '{}')) u where char_length(u) > 500) then raise exception 'bad_photo'; end if;
  if exists (select 1 from jj.accounts where id = p_owner and deleted_at is not null) then raise exception 'account_not_found'; end if;
  if (select strikes from jj.accounts where id = p_owner) >= 3 then raise exception 'suspended'; end if;
  -- anti-spam: a cap on jobs open at once (businesses post more)
  if (select count(*) from jj.listings where owner_id = p_owner and status = 'open')
       >= (case when (select role from jj.accounts where id = p_owner) = 'commercial' then 50 else 10 end) then
    raise exception 'too_many_listings';
  end if;
  if p_pickup is not null then
    if p_pickup < current_date - 1 or p_pickup > current_date + 30 then raise exception 'bad_pickup'; end if;
    -- the auction has to finish by the end of the pickup day (a day of slack covers every time zone)
    if now() + make_interval(hours => p_hours) > (p_pickup + 2)::timestamp then raise exception 'auction_too_long'; end if;
  end if;
  if p_auto is not null and (p_auto > p_price_cents or p_auto < greatest(2500, round(p_price_cents * 0.35 / 500.0)::int * 500)) then
    raise exception 'bad_auto';
  end if;
  if coalesce(array_length(p_photos, 1), 0) < 1 then raise exception 'photo_required'; end if;
  select * into m from jj.metros where id = p_metro;
  if not found then raise exception 'unknown_city'; end if;
  insert into jj.listings (owner_id, title, description, category, size, access, metro_id, lat, lng,
                           get_it_now_cents, floor_cents, early_until, ends_at, commercial_company, recurrence, special, pickup_on, auto_accept_cents, digest)
  values (p_owner, p_title, p_desc, p_category, p_size, p_access, m.id,
          m.lat + (random() - 0.5) * 0.08, m.lng + (random() - 0.5) * 0.08,
          p_price_cents, greatest(2500, round(p_price_cents * 0.35 / 500.0)::int * 500),
          case when jj.launch_free() then now() else now() + interval '15 minutes' end,   -- no early-access window while everyone bids free
          now() + make_interval(hours => p_hours), p_company, p_recurrence, coalesce(p_special, '{}'), p_pickup, p_auto, coalesce(p_digest, false))
  returning * into l;
  for i in 1 .. array_length(p_photos, 1) loop
    insert into jj.listing_photos (listing_id, url, position) values (l.id, p_photos[i], i - 1);
  end loop;
  perform jj._notify_new_job(l);
  perform jj._notify_saved_searches(l);
  return l;
end $$;

-- The checks and the insert for one bid. Callers hold the listing lock and have already run _bid_gate.
create or replace function jj._insert_bid(l jj.listings, h jj.accounts, p_amount int) returns jj.bids
language plpgsql as $$
declare low int; b jj.bids;
begin
  select min(amount_cents) into low from jj.bids where listing_id = l.id;
  low := coalesce(low, l.get_it_now_cents);
  -- you cannot outbid yourself (it would only spam the customer with alerts)
  if exists (select 1 from jj.bids where listing_id = l.id and hauler_id = h.id and amount_cents = low) then raise exception 'already_low'; end if;
  if p_amount >= low then raise exception 'bid_not_lower'; end if;
  -- Every bid must beat the current low by at least 2% (minimum $5), so nobody can win by shaving a penny.
  -- A bid at the floor is always allowed once the low is above it.
  if p_amount > greatest(low - greatest(500, (ceil(low * 0.02 / 100.0) * 100)::int), l.floor_cents) then raise exception 'bid_too_close'; end if;
  if p_amount < l.floor_cents then raise exception 'below_floor'; end if;
  insert into jj.bids (listing_id, hauler_id, amount_cents) values (l.id, h.id, p_amount) returning * into b;
  update jj.offers set status = 'lapsed' where listing_id = l.id and status = 'pending';   -- bidding has started
  -- the customer asked to hire the first bid at or under their auto-accept price
  if l.auto_accept_cents is not null and p_amount <= l.auto_accept_cents then
    insert into jj.awards (listing_id, hauler_id, amount_cents, via) values (l.id, h.id, p_amount, 'auto');
    update jj.listings set status = 'awarded' where id = l.id;
  end if;
  return b;
end $$;

create or replace function jj.place_bid(p_listing uuid, p_hauler uuid, p_amount int) returns jj.bids
language plpgsql as $$
declare l jj.listings; h jj.accounts; b jj.bids;
begin
  select * into l from jj.listings where id = p_listing for update;      -- serialises bidders
  if not found then raise exception 'listing_not_found'; end if;
  select * into h from jj.accounts where id = p_hauler;
  if not found then raise exception 'account_not_found'; end if;
  perform jj._bid_gate(l, h);
  b := jj._insert_bid(l, h, p_amount);
  perform jj._run_autobids(l.id);                                         -- other haulers' auto-bids answer this bid
  return b;
end $$;

-- Get It Now is only available until the first bid lands (like Buy It Now on eBay).
create or replace function jj.buy_now(p_listing uuid, p_hauler uuid) returns jj.awards language plpgsql as $$
declare l jj.listings; h jj.accounts; a jj.awards;
begin
  select * into l from jj.listings where id = p_listing for update;
  if not found then raise exception 'listing_not_found'; end if;
  select * into h from jj.accounts where id = p_hauler;
  if not found then raise exception 'account_not_found'; end if;
  perform jj._bid_gate(l, h);
  if exists (select 1 from jj.bids where listing_id = l.id) then raise exception 'buy_now_unavailable'; end if;
  insert into jj.bids (listing_id, hauler_id, amount_cents) values (l.id, h.id, l.get_it_now_cents);
  insert into jj.awards (listing_id, hauler_id, amount_cents, via) values (l.id, h.id, l.get_it_now_cents, 'buy')
    returning * into a;
  update jj.listings set status = 'awarded' where id = l.id;
  update jj.offers set status = 'lapsed' where listing_id = l.id and status = 'pending';
  return a;
end $$;

create or replace function jj.accept_bid(p_listing uuid, p_owner uuid, p_bid uuid) returns jj.awards language plpgsql as $$
declare l jj.listings; b jj.bids; a jj.awards;
begin
  select * into l from jj.listings where id = p_listing for update;
  if not found then raise exception 'listing_not_found'; end if;
  if l.owner_id <> p_owner then raise exception 'not_owner'; end if;
  if l.status not in ('open','choosing') then raise exception 'auction_closed'; end if;
  if l.hidden then raise exception 'listing_hidden'; end if;                       -- a job that was taken down cannot be hired out
  select * into b from jj.bids where id = p_bid and listing_id = l.id;
  if not found then raise exception 'bid_not_found'; end if;
  if exists (select 1 from jj.user_blocks where blocker_id = b.hauler_id and blocked_id = l.owner_id) then raise exception 'user_blocked'; end if;   -- a hauler who blocked this customer cannot be handed their details
  if exists (select 1 from jj.accounts where id = b.hauler_id and (strikes >= 3 or deleted_at is not null)) then raise exception 'suspended'; end if;   -- suspended after bidding: cannot win
  if jj._hauler_full(b.hauler_id) then raise exception 'hauler_busy'; end if;   -- bids placed before the limit was reached cannot get around it
  insert into jj.awards (listing_id, hauler_id, amount_cents, via) values (l.id, b.hauler_id, b.amount_cents, 'accepted')
    returning * into a;
  update jj.listings set status = 'awarded' where id = l.id;
  return a;
end $$;

-- Run every minute (cron) and lazily before reads. Lowest bid wins; ties go to the earliest bid.
create or replace function jj.close_expired() returns int language plpgsql as $$
declare r jj.listings; w jj.bids; n int := 0;
begin
  -- 1. An auction that ended with bids does not award by itself right away. The customer gets a window to choose
  --    (a quarter of the auction length, at least 30 minutes, at most 24 hours), then the lowest bid wins.
  for r in select * from jj.listings where status = 'open' and ends_at <= now() order by ends_at for update skip locked loop
    if r.hidden then
      update jj.listings set status = 'cancelled' where id = r.id;                      -- taken down: it ends without a winner
      update jj.offers set status = 'lapsed' where listing_id = r.id and status = 'pending';
      n := n + 1;
      continue;
    end if;
    if exists (select 1 from jj.bids where listing_id = r.id) then
      update jj.listings set status = 'choosing',
             -- the choosing window counts from now if the server was late closing the auction (after downtime), so the customer always gets the full window
             pick_until = greatest(r.ends_at, now()) + least(interval '24 hours', greatest(interval '30 minutes', (r.ends_at - r.created_at) / 4))
       where id = r.id;
      update jj.offers set status = 'lapsed' where listing_id = r.id and status = 'pending';
      perform jj._enqueue(r.owner_id, 'choose', jsonb_build_object('listing_id', r.id, 'title', r.title));
    else
      update jj.listings set status = 'expired' where id = r.id;
    end if;
    n := n + 1;
  end loop;
  -- 2. A customer who did not choose in time gets the lowest bid (the earliest one if tied).
  for r in select * from jj.listings where status = 'choosing' and pick_until <= now() order by pick_until for update skip locked loop
    -- a hauler the customer blocked, or who blocked the customer, cannot win by default (the customer can still choose any bid themselves)
    select * into w from jj.bids b where b.listing_id = r.id and not r.hidden
       and not exists (select 1 from jj.accounts ac where ac.id = b.hauler_id and (ac.strikes >= 3 or ac.deleted_at is not null))
       and not jj._hauler_full(b.hauler_id)
       and not exists (select 1 from jj.user_blocks ub where (ub.blocker_id = r.owner_id and ub.blocked_id = b.hauler_id) or (ub.blocker_id = b.hauler_id and ub.blocked_id = r.owner_id))
     order by b.amount_cents asc, b.created_at asc limit 1;
    if found then
      insert into jj.awards (listing_id, hauler_id, amount_cents, via, at) values (r.id, w.hauler_id, w.amount_cents, 'bid', r.pick_until);
      update jj.listings set status = 'closed' where id = r.id;
    else
      update jj.listings set status = 'expired' where id = r.id;
    end if;
    n := n + 1;
  end loop;
  perform jj.nudge_quiet();
  perform jj.send_digests();
  delete from jj.auth_attempts where at < now() - interval '1 day';
  delete from jj.notification_queue where status in ('sent', 'failed') and created_at < now() - interval '60 days';
  delete from jj.sessions where expires_at < now();
  return n;
end $$;


-- ---------- offers: when the customer's price is too low for anyone to bid ----------
create or replace function jj.make_offer(p_listing uuid, p_hauler uuid, p_amount int, p_note text) returns jj.offers
language plpgsql as $$
declare l jj.listings; h jj.accounts; prev jj.offers; o jj.offers; had boolean;
begin
  select * into l from jj.listings where id = p_listing for update;
  if not found then raise exception 'listing_not_found'; end if;
  select * into h from jj.accounts where id = p_hauler;
  if not found then raise exception 'account_not_found'; end if;
  perform jj._bid_gate(l, h);
  if exists (select 1 from jj.bids where listing_id = l.id) then raise exception 'offer_unavailable'; end if;
  if p_amount < l.get_it_now_cents + 500 then raise exception 'offer_not_higher'; end if;   -- at or under the price: just bid or Get It Now
  if p_amount > l.get_it_now_cents * 3 then raise exception 'offer_too_high'; end if;
  select * into prev from jj.offers where listing_id = l.id and hauler_id = h.id;
  had := found;
  if had and prev.status = 'declined' and p_amount <= prev.amount_cents then raise exception 'offer_declined'; end if;
  if not had and (select count(*) from jj.offers where listing_id = l.id) >= 20 then raise exception 'too_many_offers'; end if;
  insert into jj.offers (listing_id, hauler_id, amount_cents, note) values (l.id, h.id, p_amount, left(coalesce(p_note, ''), 280))
    on conflict (listing_id, hauler_id) do update set amount_cents = excluded.amount_cents, note = excluded.note, status = 'pending', created_at = now()
    returning * into o;
  -- one alert per hauler per job per 10 minutes, so changing an offer over and over cannot flood the customer
  if not had or prev.created_at <= now() - interval '10 minutes' or prev.status <> 'pending' then
    perform jj._enqueue(l.owner_id, 'new_offer', jsonb_build_object('listing_id', l.id, 'title', l.title, 'amount_cents', o.amount_cents));
  end if;
  return o;
end $$;

create or replace function jj.accept_offer(p_listing uuid, p_owner uuid, p_offer uuid) returns jj.awards language plpgsql as $$
declare l jj.listings; o jj.offers; a jj.awards;
begin
  select * into l from jj.listings where id = p_listing for update;
  if not found then raise exception 'listing_not_found'; end if;
  if l.owner_id <> p_owner then raise exception 'not_owner'; end if;
  if l.status <> 'open' then raise exception 'auction_closed'; end if;
  if l.hidden then raise exception 'listing_hidden'; end if;
  if exists (select 1 from jj.bids where listing_id = l.id) then raise exception 'offer_unavailable'; end if;
  select * into o from jj.offers where id = p_offer and listing_id = l.id and status = 'pending';
  if not found then raise exception 'offer_not_found'; end if;
  if exists (select 1 from jj.user_blocks where blocker_id = o.hauler_id and blocked_id = l.owner_id) then raise exception 'user_blocked'; end if;
  if exists (select 1 from jj.accounts where id = o.hauler_id and (strikes >= 3 or deleted_at is not null)) then raise exception 'suspended'; end if;
  if jj._hauler_full(o.hauler_id) then raise exception 'hauler_busy'; end if;
  insert into jj.awards (listing_id, hauler_id, amount_cents, via) values (l.id, o.hauler_id, o.amount_cents, 'offer') returning * into a;
  update jj.listings set status = 'awarded' where id = l.id;
  update jj.offers set status = case when id = o.id then 'accepted' else 'lapsed' end where listing_id = l.id and status = 'pending';
  return a;
end $$;

create or replace function jj.decline_offer(p_listing uuid, p_owner uuid, p_offer uuid) returns jj.offers language plpgsql as $$
declare l jj.listings; o jj.offers;
begin
  select * into l from jj.listings where id = p_listing for update;
  if not found then raise exception 'listing_not_found'; end if;
  if l.owner_id <> p_owner then raise exception 'not_owner'; end if;
  update jj.offers set status = 'declined' where id = p_offer and listing_id = l.id and status = 'pending' returning * into o;
  if not found then raise exception 'offer_not_found'; end if;
  perform jj._enqueue(o.hauler_id, 'offer_declined', jsonb_build_object('listing_id', l.id, 'title', l.title));
  return o;
end $$;

-- The customer raises their own price while nobody has bid. Gives haulers at least another 24 hours.
create or replace function jj.raise_price(p_listing uuid, p_owner uuid, p_price int) returns jj.listings language plpgsql as $$
declare l jj.listings;
begin
  select * into l from jj.listings where id = p_listing for update;
  if not found then raise exception 'listing_not_found'; end if;
  if l.owner_id <> p_owner then raise exception 'not_owner'; end if;
  if l.status <> 'open' or now() >= l.ends_at then raise exception 'auction_closed'; end if;
  if exists (select 1 from jj.bids where listing_id = l.id) then raise exception 'price_locked'; end if;
  if p_price < l.get_it_now_cents + 500 then raise exception 'price_not_higher'; end if;
  if p_price > l.get_it_now_cents * 5 then raise exception 'price_too_high'; end if;
  update jj.listings set get_it_now_cents = p_price, floor_cents = greatest(2500, round(p_price * 0.35 / 500.0)::int * 500),
         ends_at = greatest(ends_at, now() + interval '24 hours'), nudged_at = null,
         auto_accept_cents = case when auto_accept_cents >= greatest(2500, round(p_price * 0.35 / 500.0)::int * 500) then auto_accept_cents else null end
   where id = l.id returning * into l;
  update jj.offers set status = 'lapsed' where listing_id = l.id and status = 'pending' and amount_cents <= p_price;
  return l;
end $$;

-- Tell owners who have had no bids for a quarter of the auction. Called from close_expired().
create or replace function jj.nudge_quiet() returns int language plpgsql as $$
declare r jj.listings; n int := 0;
begin
  for r in select * from jj.listings l
            where l.status = 'open' and l.nudged_at is null
              and not exists (select 1 from jj.bids b where b.listing_id = l.id)
              and now() >= l.created_at + (l.ends_at - l.created_at) * 0.25
            for update skip locked loop
    perform jj._enqueue(r.owner_id, 'quiet', jsonb_build_object('listing_id', r.id, 'title', r.title, 'price_cents', r.get_it_now_cents));
    update jj.listings set nudged_at = now() where id = r.id;
    n := n + 1;
  end loop;
  return n;
end $$;

-- Customers can pull a job that has no bids. Once haulers have bid, the job stays until it ends or is accepted.
create or replace function jj.cancel_listing(p_listing uuid, p_owner uuid) returns jj.listings language plpgsql as $$
declare l jj.listings;
begin
  select * into l from jj.listings where id = p_listing for update;
  if not found then raise exception 'listing_not_found'; end if;
  if l.owner_id <> p_owner then raise exception 'not_owner'; end if;
  if l.status <> 'open' then raise exception 'auction_closed'; end if;
  if exists (select 1 from jj.bids where listing_id = l.id) then raise exception 'listing_has_bids'; end if;
  update jj.listings set status = 'cancelled' where id = l.id returning * into l;
  update jj.offers set status = 'lapsed' where listing_id = l.id and status = 'pending';
  return l;
end $$;

-- Opt-in: the 3 lowest bids, at most once every 24 hours per job. Called from close_expired().
create or replace function jj.send_digests() returns int language plpgsql as $$
declare r jj.listings; top jsonb; n int := 0;
begin
  for r in select * from jj.listings l
            where l.status = 'open' and l.digest
              and (l.digest_at is null or l.digest_at <= now() - interval '24 hours')
              and exists (select 1 from jj.bids b where b.listing_id = l.id)
            for update skip locked loop
    select jsonb_agg(jsonb_build_object('amount_cents', x.amount_cents, 'hauler', x.name)) into top
      from (select b.amount_cents, a.name from jj.bids b join jj.accounts a on a.id = b.hauler_id
             where b.listing_id = r.id order by b.amount_cents asc, b.created_at asc limit 3) x;
    perform jj._enqueue(r.owner_id, 'digest', jsonb_build_object('listing_id', r.id, 'title', r.title, 'lowest', top));
    update jj.listings set digest_at = now() where id = r.id;
    n := n + 1;
  end loop;
  return n;
end $$;

-- ---------- after the award: contact, completion, no-shows ----------
-- Phone numbers are shared only between the customer and the hired hauler, and only while the job is hired or done.
-- Phone is optional; email is always there. Both are shown only to the customer and the hired hauler, after the award.
drop function if exists jj.job_contact(uuid, uuid);
create or replace function jj.job_contact(p_listing uuid, p_viewer uuid)
returns table (counterpart text, name text, phone text, email text, pickup_on date) language plpgsql as $$
declare l jj.listings; w jj.awards; o jj.accounts; h jj.accounts;
begin
  select * into l from jj.listings where id = p_listing;
  if not found then raise exception 'listing_not_found'; end if;
  select * into w from jj.awards where listing_id = l.id;
  if not found or w.status = 'customer_no_show' then raise exception 'no_contact_yet'; end if;
  select * into o from jj.accounts where id = l.owner_id;
  select * into h from jj.accounts where id = w.hauler_id;
  if p_viewer = l.owner_id then return query select 'hauler'::text, h.name, h.phone, h.email, l.pickup_on;
  elsif p_viewer = w.hauler_id then return query select 'customer'::text, o.name, o.phone, o.email, l.pickup_on;
  else raise exception 'not_party'; end if;
end $$;

-- The customer confirms the pickup happened and rates the hauler (1 to 5).
create or replace function jj.complete_job(p_listing uuid, p_owner uuid, p_rating int, p_review text) returns jj.awards language plpgsql as $$
declare l jj.listings; w jj.awards;
begin
  if p_rating is null or p_rating < 1 or p_rating > 5 then raise exception 'bad_rating'; end if;
  select * into l from jj.listings where id = p_listing for update;
  if not found then raise exception 'listing_not_found'; end if;
  if l.owner_id <> p_owner then raise exception 'not_owner'; end if;
  select * into w from jj.awards where listing_id = l.id for update;
  if not found or w.status <> 'hired' then raise exception 'not_hired'; end if;
  update jj.awards set status = 'completed', completed_at = now(), rating = p_rating, review = nullif(left(coalesce(p_review, ''), 500), '') where listing_id = l.id returning * into w;
  insert into jj.hauler_profiles (account_id) values (w.hauler_id) on conflict do nothing;
  -- the average comes from the ratings themselves (not from a rounded running average, which gets stuck)
  update jj.hauler_profiles set
    rating = coalesce((select round(avg(x.rating), 1) from jj.awards x where x.hauler_id = w.hauler_id and x.status = 'completed' and x.rating is not null), p_rating),
    review_count = review_count + 1, jobs_completed = jobs_completed + 1
   where account_id = w.hauler_id;
  perform jj._enqueue(w.hauler_id, 'rated', jsonb_build_object('listing_id', l.id, 'title', l.title, 'rating', p_rating));
  return w;
end $$;

-- Internal: put a job back up for bidding after the hired hauler fell through. Other bids stay, so the customer
-- can hire the next one immediately. The hauler who dropped it is blocked from this job.
create or replace function jj._reopen(l jj.listings, w jj.awards, p_outcome text) returns jj.listings language plpgsql as $$
declare r jj.listings;
begin
  insert into jj.award_log (listing_id, hauler_id, amount_cents, outcome) values (l.id, w.hauler_id, w.amount_cents, p_outcome);
  delete from jj.awards where listing_id = l.id;
  delete from jj.bids where listing_id = l.id and hauler_id = w.hauler_id;
  delete from jj.offers where listing_id = l.id and hauler_id = w.hauler_id;
  delete from jj.adjustments where listing_id = l.id;                 -- a price-change request belongs to the hauler who left
  insert into jj.listing_blocks (listing_id, account_id) values (l.id, w.hauler_id) on conflict do nothing;
  update jj.listings set status = 'open', ends_at = now() + interval '24 hours', early_until = now(), nudged_at = null,
         pickup_on = case when pickup_on < current_date then null else pickup_on end
   where id = l.id returning * into r;
  perform jj._enqueue(l.owner_id, 'job_reopened', jsonb_build_object('listing_id', l.id, 'title', l.title, 'outcome', p_outcome));
  perform jj._run_autobids(l.id);                                   -- waiting auto-bids may answer now that the low bid is gone
  select * into r from jj.listings where id = l.id;
  return r;
end $$;

create or replace function jj._strike(p_account uuid) returns void language sql as $$
  update jj.accounts set strikes = strikes + 1 where id = p_account
$$;

-- The customer says the hired hauler never showed. Only possible once the pickup day has passed
-- (or 48 hours after hiring when the customer said any day).
create or replace function jj.report_no_show(p_listing uuid, p_owner uuid) returns jj.listings language plpgsql as $$
declare l jj.listings; w jj.awards;
begin
  select * into l from jj.listings where id = p_listing for update;
  if not found then raise exception 'listing_not_found'; end if;
  perform pg_advisory_xact_lock(hashtext('hauler-jobs'));   -- same order as a bid (job row, then this lock, then the accounts): the strike and the reopening below touch accounts first otherwise, which deadlocked with an account being deleted
  if l.owner_id <> p_owner then raise exception 'not_owner'; end if;
  select * into w from jj.awards where listing_id = l.id for update;
  if not found or w.status <> 'hired' then raise exception 'not_hired'; end if;
  if not (case when l.pickup_on is not null then l.pickup_on < current_date - 1 and (w.at < (l.pickup_on + 1)::timestamp or now() > w.at + interval '48 hours') else now() > w.at + interval '48 hours' end) then
    raise exception 'too_early';
  end if;
  perform jj._strike(w.hauler_id);
  return jj._reopen(l, w, 'no_show');
end $$;

-- The hired hauler backs out. No strike if there is still more than a day before the pickup day
-- (or within 2 hours of being hired when the customer said any day). Later than that counts as a strike.
create or replace function jj.hauler_cancel(p_listing uuid, p_hauler uuid) returns jj.listings language plpgsql as $$
declare l jj.listings; w jj.awards; late boolean;
begin
  select * into l from jj.listings where id = p_listing for update;
  if not found then raise exception 'listing_not_found'; end if;
  perform pg_advisory_xact_lock(hashtext('hauler-jobs'));   -- same order as a bid (job row, then this lock, then the accounts): the strike and the reopening below touch accounts first otherwise, which deadlocked with an account being deleted
  select * into w from jj.awards where listing_id = l.id for update;
  if not found or w.status <> 'hired' or w.hauler_id <> p_hauler then raise exception 'not_hired'; end if;
  -- hired after the pickup day had already ended (a late hire): there is no day to be late for, so dropping it is free
  -- Late = the day before the pickup day or later, by the hauler's own calendar. The server does not know the hauler's time zone, so it uses the westernmost zone this site serves (Hawaii, UTC-10, no daylight saving): its date is never ahead of any hauler's date, so a strike here is always a strike by the hauler's own date too (never one their screen called free).
  late := case when l.pickup_on is not null then l.pickup_on <= (now() at time zone 'Pacific/Honolulu')::date + 1 and w.at < (l.pickup_on + 1)::timestamp else now() > w.at + interval '2 hours' end;
  -- dropping a hired job is free only now and then: the fourth free drop within 30 days is a strike (claim-and-release is how contact details could be harvested)
  if not late and (select count(*) from jj.award_log where hauler_id = p_hauler and outcome = 'hauler_cancelled' and at > now() - interval '30 days') >= 3 then late := true; end if;
  -- no strike when the customer refused a fair price change for a bigger pile
  if late and exists (select 1 from jj.adjustments where listing_id = l.id and hauler_id = p_hauler and status = 'declined') then late := false; end if;
  if late then perform jj._strike(p_hauler); end if;
  return jj._reopen(l, w, 'hauler_cancelled');
end $$;

-- The hauler says the customer was not there. Same timing rule as a customer's no-show report.
create or replace function jj.report_customer_no_show(p_listing uuid, p_hauler uuid) returns jj.awards language plpgsql as $$
declare l jj.listings; w jj.awards;
begin
  select * into l from jj.listings where id = p_listing for update;
  if not found then raise exception 'listing_not_found'; end if;
  select * into w from jj.awards where listing_id = l.id for update;
  if not found or w.status <> 'hired' or w.hauler_id <> p_hauler then raise exception 'not_hired'; end if;
  if not (case when l.pickup_on is not null then l.pickup_on < current_date - 1 and (w.at < (l.pickup_on + 1)::timestamp or now() > w.at + interval '48 hours') else now() > w.at + interval '48 hours' end) then
    raise exception 'too_early';
  end if;
  perform jj._strike(l.owner_id);
  update jj.awards set status = 'customer_no_show' where listing_id = l.id returning * into w;
  return w;
end $$;

-- A customer who was struck by a hauler's "customer was not there" report can say it is wrong. It is only a note for the owner
-- (npm run moderate: disputes / clear-strike / uphold): nothing is undone until a person has looked.
create table if not exists jj.no_show_disputes (
  listing_id uuid primary key references jj.listings(id) on delete cascade,
  customer_id uuid not null references jj.accounts(id) on delete cascade,
  hauler_id uuid not null references jj.accounts(id) on delete cascade,
  note text not null default '' check (char_length(note) <= 500),
  status text not null default 'open' check (status in ('open','cleared','upheld')),
  created_at timestamptz not null default now()
);
create or replace function jj.contest_no_show(p_listing uuid, p_owner uuid, p_note text) returns jj.no_show_disputes language plpgsql as $$
declare l jj.listings; w jj.awards; d jj.no_show_disputes;
begin
  select * into l from jj.listings where id = p_listing;
  if not found then raise exception 'listing_not_found'; end if;
  if l.owner_id <> p_owner then raise exception 'not_owner'; end if;
  select * into w from jj.awards where listing_id = l.id;
  if not found or w.status <> 'customer_no_show' then raise exception 'not_contestable'; end if;
  insert into jj.no_show_disputes (listing_id, customer_id, hauler_id, note) values (l.id, p_owner, w.hauler_id, left(coalesce(p_note, ''), 500))
    on conflict (listing_id) do nothing;
  select * into d from jj.no_show_disputes where listing_id = l.id;
  return d;
end $$;

-- ---------- built-in sign-in (email + password, cookie sessions) ----------
-- Used when you do not plug in an outside sign-in provider. Passwords are stored only as scrypt hashes,
-- session tokens only as SHA-256 hashes, so a database leak does not hand out working sign-ins.
create table if not exists jj.credentials (
  account_id uuid primary key references jj.accounts(id) on delete cascade,
  password_hash text not null,
  updated_at timestamptz not null default now()
);
create table if not exists jj.sessions (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references jj.accounts(id) on delete cascade,
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  expires_at timestamptz not null
);
create index if not exists sessions_account_idx on jj.sessions (account_id);
-- Failed or attempted sign-ins and sign-ups, to slow down guessing. key looks like 'login-ip:1.2.3.4' or 'login-email:a@b.com'.
create table if not exists jj.auth_attempts (
  id bigserial primary key,
  key text not null,
  at timestamptz not null default now()
);
create index if not exists auth_attempts_at_idx on jj.auth_attempts (at);
create index if not exists sessions_expires_idx on jj.sessions (expires_at);
create index if not exists auth_attempts_key_idx on jj.auth_attempts (key, at);

-- New account for the built-in sign-in. Never links to an existing account by email, so nobody can take one over.
create or replace function jj.create_local_account(p_email text, p_name text, p_hash text, p_terms text, p_role text default 'customer')
returns jj.accounts language plpgsql as $$
declare a jj.accounts;
begin
  if char_length(trim(p_name)) not between 2 and 60 then raise exception 'bad_name'; end if;
  if p_role not in ('customer','hauler','commercial','dumpster') then raise exception 'bad_role'; end if;
  begin
    insert into jj.accounts (email, name, role, auth_id, terms_version, terms_at)
      values (lower(trim(p_email)), trim(p_name), p_role, 'local:' || gen_random_uuid(), p_terms, now()) returning * into a;
  exception when unique_violation then raise exception 'email_in_use';
  end;
  insert into jj.credentials (account_id, password_hash) values (a.id, p_hash);
  insert into jj.consents (account_id, kind, granted, version, source) values (a.id, 'terms', true, p_terms, 'signup'), (a.id, 'privacy', true, p_terms, 'signup');
  return a;
end $$;

-- ---------- reports and takedowns ----------
create table if not exists jj.reports (
  id bigserial primary key,
  listing_id uuid not null references jj.listings(id) on delete cascade,
  reporter_id uuid not null references jj.accounts(id) on delete cascade,
  reason text not null check (reason in ('prohibited','scam','wrong_info','other')),
  note text not null default '' check (char_length(note) <= 500),
  status text not null default 'open' check (status in ('open','actioned','dismissed')),
  created_at timestamptz not null default now(),
  unique (listing_id, reporter_id)
);
create index if not exists reports_open_idx on jj.reports (status, created_at);

-- Anyone signed in can report a listing. Three different people (accounts at least a day old) reporting it as prohibited or a scam
-- takes it down until a person reviews it (npm run moderate). A reporter can file 10 reports a day.
create or replace function jj.report_listing(p_listing uuid, p_reporter uuid, p_reason text, p_note text) returns jj.reports language plpgsql as $$
declare l jj.listings; r jj.reports; n int;
begin
  select * into l from jj.listings where id = p_listing;
  if not found then raise exception 'listing_not_found'; end if;
  if l.owner_id = p_reporter then raise exception 'own_listing'; end if;
  if p_reason not in ('prohibited','scam','wrong_info','other') then raise exception 'bad_reason'; end if;
  if (select count(*) from jj.reports where reporter_id = p_reporter and created_at > now() - interval '1 day')
   + (select count(*) from jj.user_reports where reporter_id = p_reporter and created_at > now() - interval '1 day') >= 10 then raise exception 'too_many_reports'; end if;
  insert into jj.reports (listing_id, reporter_id, reason, note) values (l.id, p_reporter, p_reason, left(coalesce(p_note, ''), 500))
    on conflict (listing_id, reporter_id) do update set reason = excluded.reason, note = excluded.note, status = jj.reports.status   -- a report a moderator closed stays closed
    returning * into r;
  select count(*) into n from jj.reports x join jj.accounts a on a.id = x.reporter_id
   where x.listing_id = l.id and x.status = 'open' and x.reason in ('prohibited','scam') and a.created_at < now() - interval '1 day' and a.email_verified_at is not null;
  if n >= 3 and not l.hidden then
    update jj.listings set hidden = true, hidden_reason = 'reported' where id = l.id;
  end if;
  return r;
end $$;

-- ---------- price lock and "the pile changed" ----------
-- After hiring, the price only changes if the customer agrees. A hauler who finds more than was described asks once,
-- with a reason. If the customer says no, the hauler can walk away with no strike.
create table if not exists jj.adjustments (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null unique references jj.listings(id) on delete cascade,   -- one request per job
  hauler_id uuid not null references jj.accounts(id),
  amount_cents int not null check (amount_cents > 0),
  note text not null check (char_length(note) between 10 and 500),
  status text not null default 'pending' check (status in ('pending','accepted','declined')),
  created_at timestamptz not null default now(),
  answered_at timestamptz
);

create or replace function jj.request_adjustment(p_listing uuid, p_hauler uuid, p_amount int, p_note text) returns jj.adjustments language plpgsql as $$
declare l jj.listings; w jj.awards; a jj.adjustments;
begin
  select * into l from jj.listings where id = p_listing for update;
  if not found then raise exception 'listing_not_found'; end if;
  select * into w from jj.awards where listing_id = l.id for update;
  if not found or w.status <> 'hired' or w.hauler_id <> p_hauler then raise exception 'not_hired'; end if;
  if char_length(trim(coalesce(p_note, ''))) < 10 then raise exception 'note_required'; end if;
  if p_amount < w.amount_cents + 500 or p_amount > w.amount_cents * 2 then raise exception 'bad_adjustment'; end if;   -- at least $5 more, at most double
  if exists (select 1 from jj.adjustments where listing_id = l.id) then raise exception 'adjustment_used'; end if;
  insert into jj.adjustments (listing_id, hauler_id, amount_cents, note) values (l.id, p_hauler, p_amount, left(trim(p_note), 500)) returning * into a;
  perform jj._enqueue(l.owner_id, 'adjustment_request', jsonb_build_object('listing_id', l.id, 'title', l.title, 'amount_cents', p_amount));
  return a;
end $$;

create or replace function jj.answer_adjustment(p_listing uuid, p_owner uuid, p_accept boolean) returns jj.adjustments language plpgsql as $$
declare l jj.listings; w jj.awards; a jj.adjustments;
begin
  select * into l from jj.listings where id = p_listing for update;
  if not found then raise exception 'listing_not_found'; end if;
  if l.owner_id <> p_owner then raise exception 'not_owner'; end if;
  select * into w from jj.awards where listing_id = l.id for update;
  if not found or w.status <> 'hired' then raise exception 'not_hired'; end if;
  select * into a from jj.adjustments where listing_id = l.id and status = 'pending' for update;
  if not found then raise exception 'adjustment_not_found'; end if;
  update jj.adjustments set status = case when p_accept then 'accepted' else 'declined' end, answered_at = now() where id = a.id returning * into a;
  if p_accept then update jj.awards set original_cents = coalesce(original_cents, amount_cents), amount_cents = a.amount_cents where listing_id = l.id; end if;
  perform jj._enqueue(a.hauler_id, 'adjustment_answer', jsonb_build_object('listing_id', l.id, 'title', l.title, 'accepted', p_accept, 'amount_cents', a.amount_cents));
  return a;
end $$;

-- Turn a channel on/off. Enforces the plan rules and records the consent wording.
create or replace function jj.set_channel(
  p_account uuid, p_channel text, p_enabled boolean, p_address text, p_version text, p_text text
) returns jj.channels language plpgsql as $$
declare a jj.accounts; c jj.channels;
begin
  select * into a from jj.accounts where id = p_account;
  if not found then raise exception 'account_not_found'; end if;
  if p_enabled and not jj.channel_ok(a.role, a.tier, p_channel) then raise exception 'channel_not_in_plan'; end if;
  if p_enabled and p_channel = 'email' and p_address !~ '^[^\s@,;<>"()]+@[^\s@,;<>"()]+\.[^\s@,;<>"()]+$' then raise exception 'bad_email'; end if;
  -- alerts go only to the address the account was confirmed with, so nobody can point mail at someone else
  if p_enabled and p_channel = 'email' and lower(p_address) <> lower(a.email) then raise exception 'email_must_match_account'; end if;
  if p_enabled and p_channel = 'sms' and length(regexp_replace(p_address, '\D', '', 'g')) < 10 then raise exception 'bad_phone'; end if;
  if p_enabled and coalesce(p_text, '') = '' then raise exception 'consent_text_required'; end if;
  insert into jj.channels (account_id, channel, address, enabled) values (p_account, p_channel, p_address, p_enabled)
    on conflict (account_id, channel) do update set address = excluded.address, enabled = excluded.enabled, updated_at = now()
    returning * into c;
  insert into jj.consents (account_id, kind, granted, version, text_snapshot, source)
    values (p_account, p_channel, p_enabled, p_version, p_text, 'account-settings');
  return c;
end $$;

-- Email alert to haulers in range when a job is posted: same state or province (Crew: anywhere), inside their radius,
-- not suspended, asked for job alerts (a phone is only needed to bid, so haulers who signed up by email still get the alert), and under 20 job alerts in the last 24 hours.
create or replace function jj._notify_new_job(l jj.listings) returns int language plpgsql as $$
declare h record; n int := 0;
begin
  for h in
    select a.id from jj.accounts a
      join jj.metros m on m.id = a.metro_id
      join jj.metros lm on lm.id = l.metro_id
     where a.id <> l.owner_id and a.role = 'hauler' and a.job_alerts and a.strikes < 3
       and jj.tier_rank(jj.effective_tier(a.tier)) >= 1
       and (a.tier = 'crew' or (m.region, m.country) = (lm.region, lm.country))
       and jj.in_service_area(a, l.lat, l.lng)
       and not exists (select 1 from jj.user_blocks ub where (ub.blocker_id = l.owner_id and ub.blocked_id = a.id) or (ub.blocker_id = a.id and ub.blocked_id = l.owner_id))
       and (select count(distinct q.payload->>'listing_id') from jj.notification_queue q where q.account_id = a.id and q.kind = 'new_job' and q.created_at > now() - interval '24 hours') < 20
  loop
    perform jj._enqueue(h.id, 'new_job', jsonb_build_object('listing_id', l.id, 'title', l.title, 'price_cents', l.get_it_now_cents, 'city', (select city from jj.metros where id = l.metro_id), 'pickup_on', l.pickup_on));
    n := n + 1;
  end loop;
  return n;
end $$;

-- Phone notifications (push). A phone app registers its device token after the person says yes to notifications.
-- Free for everyone; sent through Firebase Cloud Messaging when the server has the Firebase settings (see api/_lib/push.ts).
alter table jj.notification_queue drop constraint if exists notification_queue_channel_check;
alter table jj.notification_queue add constraint notification_queue_channel_check check (channel in ('email','sms','push'));
create table if not exists jj.push_tokens (
  token text primary key,
  account_id uuid not null references jj.accounts(id) on delete cascade,
  platform text not null check (platform in ('android','ios')),
  created_at timestamptz not null default now(),
  last_seen timestamptz not null default now()
);
create index if not exists push_tokens_account_idx on jj.push_tokens (account_id);

-- ---------- notification triggers (they only enqueue; a worker sends) ----------
create or replace function jj._enqueue(p_account uuid, p_kind text, p_payload jsonb) returns void language plpgsql as $$
declare t text; r text; ch record;
begin
  select tier, role into t, r from jj.accounts where id = p_account;
  for ch in select channel from jj.channels where account_id = p_account and enabled loop
    if jj.channel_ok(r, t, ch.channel) then
      insert into jj.notification_queue (account_id, channel, kind, payload) values (p_account, ch.channel, p_kind, p_payload);
    end if;
  end loop;
  -- phone notifications go to every phone that said yes, on top of the channels above
  if exists (select 1 from jj.push_tokens where account_id = p_account) and not exists (select 1 from jj.accounts where id = p_account and deleted_at is not null) then
    insert into jj.notification_queue (account_id, channel, kind, payload) values (p_account, 'push', p_kind, p_payload);
  end if;
end $$;

create or replace function jj._on_bid() returns trigger language plpgsql as $$
declare prev jj.bids; l jj.listings;
begin
  select * into l from jj.listings where id = new.listing_id;
  select * into prev from jj.bids where listing_id = new.listing_id and id <> new.id order by amount_cents asc, created_at asc limit 1;
  if found and prev.hauler_id <> new.hauler_id then
    if (select coalesce(max(n), 0) from (select count(*) n from jj.notification_queue q where q.account_id = prev.hauler_id and q.kind = 'outbid' and q.payload->>'listing_id' = l.id::text and q.created_at > now() - interval '1 hour' group by q.channel) x) < 5 then
      perform jj._enqueue(prev.hauler_id, 'outbid', jsonb_build_object('listing_id', l.id, 'title', l.title, 'new_low_cents', new.amount_cents));
    end if;
  end if;
  -- at most 5 "new bid" alerts per job per hour, so two auto-bids answering each other cannot flood the customer (every bid is still on the job page)
  if (select coalesce(max(n), 0) from (select count(*) n from jj.notification_queue q where q.account_id = l.owner_id and q.kind = 'new_bid' and q.payload->>'listing_id' = l.id::text and q.created_at > now() - interval '1 hour' group by q.channel) x) < 5 then
    perform jj._enqueue(l.owner_id, 'new_bid', jsonb_build_object('listing_id', l.id, 'title', l.title, 'amount_cents', new.amount_cents));
  end if;
  return new;
end $$;
drop trigger if exists bids_notify on jj.bids;
create trigger bids_notify after insert on jj.bids for each row execute function jj._on_bid();

create or replace function jj._on_award() returns trigger language plpgsql as $$
declare l jj.listings;
begin
  select * into l from jj.listings where id = new.listing_id;
  perform jj._enqueue(new.hauler_id, 'won', jsonb_build_object('listing_id', l.id, 'title', l.title, 'amount_cents', new.amount_cents));
  perform jj._enqueue(l.owner_id, 'awarded', jsonb_build_object('listing_id', l.id, 'title', l.title, 'amount_cents', new.amount_cents, 'hauler_id', new.hauler_id));
  return new;
end $$;
drop trigger if exists awards_notify on jj.awards;
create trigger awards_notify after insert on jj.awards for each row execute function jj._on_award();

-- ---------- dumpster rental partners ($99.99/mo listing page) ----------
alter table jj.accounts drop constraint if exists accounts_role_check;
alter table jj.accounts add constraint accounts_role_check check (role in ('customer','hauler','commercial','dumpster'));

create table if not exists jj.dumpster_companies (
  account_id uuid primary key references jj.accounts(id) on delete cascade,
  company text not null,
  tagline text not null default '',
  about text not null default '',
  phone text not null default '',
  website text not null default '',
  metro_ids text[] not null default '{}',
  delivery_cents int not null default 0,
  extra_day_cents int not null default 0,
  published boolean not null default false,        -- may only be true while the partner subscription is active
  updated_at timestamptz not null default now()
);

create table if not exists jj.dumpster_sizes (
  account_id uuid not null references jj.dumpster_companies(account_id) on delete cascade,
  yards int not null check (yards in (10, 15, 20, 30, 40)),
  price_cents int not null check (price_cents > 0),
  rental_days int not null default 7,
  included_tons int not null default 1,
  primary key (account_id, yards)
);

-- Quote requests from customers. The company is notified; the rest happens off-platform.
create table if not exists jj.dumpster_leads (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references jj.dumpster_companies(account_id) on delete cascade,
  name text not null,
  phone text not null,
  email text,
  metro_id text references jj.metros(id),
  yards int,
  needed_by date,
  message text,
  created_at timestamptz not null default now()
);
create index if not exists dumpster_leads_company_idx on jj.dumpster_leads (company_id, created_at desc);

create or replace function jj.partner_paid(p_id uuid) returns boolean language sql stable as $$
  select exists (select 1 from jj.subscriptions where account_id = p_id and tier = 'partner' and status in ('active', 'trialing', 'past_due'))
$$;
-- Dumpster partners: free during the launch. A company's phone number is shown on its page only if it agrees to give
-- Junk Junkies customers 10% off (or, once paid plans start, pays the partner fee). Everything else is shown either way.
alter table jj.dumpster_companies add column if not exists discount_ok boolean not null default false;
alter table jj.dumpster_companies add column if not exists discount_at timestamptz;
-- 0 = no discount; 10 to 50 = the percent off a company gives Junk Junkies customers (10 is the minimum for the phone deal).
alter table jj.dumpster_companies add column if not exists discount_pct int not null default 0;
-- one picture for the company card and page: only a file this account uploaded to this site
alter table jj.dumpster_companies add column if not exists photo_url text;
-- up to 3 more pictures on the company page; a perk of the paid partner plan (free during the launch)
alter table jj.dumpster_companies add column if not exists gallery text[] not null default '{}';
-- taken down by reports or a moderator (scripts/moderate.mjs)
alter table jj.dumpster_companies add column if not exists hidden boolean not null default false;
alter table jj.hauler_profiles add column if not exists hidden boolean not null default false;
alter table jj.dumpster_companies drop constraint if exists dumpster_discount_pct_check;
alter table jj.dumpster_companies add constraint dumpster_discount_pct_check check (discount_pct = 0 or discount_pct between 10 and 50);
update jj.dumpster_companies set discount_pct = 10 where discount_ok and discount_pct = 0;
alter table jj.dumpster_leads alter column phone drop not null;
alter table jj.dumpster_leads add column if not exists account_id uuid references jj.accounts(id) on delete set null;
alter table jj.dumpster_leads drop constraint if exists dumpster_leads_contact_check;
alter table jj.dumpster_leads add constraint dumpster_leads_contact_check check (phone is not null or email is not null);

create or replace function jj.save_dumpster(p_id uuid, p jsonb) returns jj.dumpster_companies language plpgsql as $$
declare a jj.accounts; c jj.dumpster_companies; digits text; el jsonb; mid text; seen int[] := '{}'; yd int; pub boolean; disc boolean; pct int; photo text; gal text[];
begin
  select * into a from jj.accounts where id = p_id for update;
  if not found then raise exception 'account_not_found'; end if;
  if a.role <> 'dumpster' then raise exception 'not_dumpster'; end if;
  if jsonb_typeof(p) is distinct from 'object' then raise exception 'bad_dumpster'; end if;
  if jsonb_typeof(p->'company') is distinct from 'string' or char_length(trim(p->>'company')) not between 2 and 80 then raise exception 'bad_dumpster'; end if;
  if jsonb_typeof(coalesce(p->'sizes', '[]'::jsonb)) is distinct from 'array' or jsonb_typeof(coalesce(p->'metro_ids', '[]'::jsonb)) is distinct from 'array' then raise exception 'bad_dumpster'; end if;
  if jsonb_array_length(coalesce(p->'metro_ids', '[]'::jsonb)) > 10 or jsonb_array_length(coalesce(p->'sizes', '[]'::jsonb)) > 5 then raise exception 'bad_dumpster'; end if;
  digits := regexp_replace(coalesce(p->>'phone', ''), '\D', '', 'g');
  if digits <> '' and char_length(digits) not between 10 and 15 then raise exception 'bad_phone'; end if;
  for mid in select jsonb_array_elements_text(coalesce(p->'metro_ids', '[]'::jsonb)) loop
    if not exists (select 1 from jj.metros where id = mid) then raise exception 'unknown_city'; end if;
  end loop;
  for el in select * from jsonb_array_elements(coalesce(p->'sizes', '[]'::jsonb)) loop
    if jsonb_typeof(el) is distinct from 'object' or (el->>'yards') !~ '^\d{1,2}$' or (el->>'price_cents') !~ '^\d{4,7}$' or (el->>'rental_days') !~ '^\d{1,2}$' or (el->>'included_tons') !~ '^\d{1,2}$' then raise exception 'bad_dumpster'; end if;
    yd := (el->>'yards')::int;
    if yd not in (10, 15, 20, 30, 40) or yd = any(seen) or (el->>'price_cents')::int < 5000 or (el->>'price_cents')::int > 500000 or (el->>'rental_days')::int not between 1 and 30 or (el->>'included_tons')::int not between 1 and 20 then raise exception 'bad_dumpster'; end if;
    seen := seen || yd;
  end loop;
  if coalesce(p->>'delivery_cents', '0') !~ '^\d{1,6}$' or coalesce(p->>'extra_day_cents', '0') !~ '^\d{1,6}$' then raise exception 'bad_dumpster'; end if;
  if coalesce(p->>'published', 'false') not in ('true', 'false') or coalesce(p->>'discount_ok', 'false') not in ('true', 'false') then raise exception 'bad_dumpster'; end if;
  pub := coalesce((p->>'published')::boolean, false);
  -- the percent off for Junk Junkies customers: 0 (none) or 10 to 50. The old on/off flag still means 10.
  if coalesce(p->>'discount_pct', '0') !~ '^\d{1,2}$' then raise exception 'bad_dumpster'; end if;
  pct := coalesce((p->>'discount_pct')::int, 0);
  if pct = 0 and coalesce((p->>'discount_ok')::boolean, false) then pct := 10; end if;
  if pct <> 0 and pct not between 10 and 50 then raise exception 'bad_dumpster'; end if;
  disc := pct >= 10;
  photo := nullif(p->>'photo_url', '');
  if photo is not null and not exists (select 1 from jj.uploads u where u.account_id = p_id and '/uploads/' || u.name = photo) then raise exception 'bad_photo'; end if;
  -- extra pictures: only changed when the request sends a list; each must be this account's own upload
  if p ? 'gallery' then
    if jsonb_typeof(p->'gallery') is distinct from 'array' then raise exception 'bad_dumpster'; end if;
    if jsonb_array_length(p->'gallery') > 3 then raise exception 'too_many_gallery'; end if;
    if exists (select 1 from jsonb_array_elements(p->'gallery') g where jsonb_typeof(g) is distinct from 'string') then raise exception 'bad_photo'; end if;
    select coalesce(array_agg(u order by o), '{}') into gal from (select u, min(o) o from jsonb_array_elements_text(p->'gallery') with ordinality t(u, o) group by u) d;
    if exists (select 1 from unnest(gal) u where not exists (select 1 from jj.uploads x where x.account_id = p_id and '/uploads/' || x.name = u)) then raise exception 'bad_photo'; end if;
    -- sending back the pictures already saved is always fine (so the page still saves after the plan ends); adding new ones needs the plan
    if exists (select 1 from unnest(gal) u where not (u = any(coalesce((select gallery from jj.dumpster_companies where account_id = p_id), '{}')))) and not (jj.launch_free() or jj.partner_paid(p_id)) then raise exception 'gallery_not_in_plan'; end if;
  else
    select coalesce((select gallery from jj.dumpster_companies where account_id = p_id), '{}') into gal;
  end if;
  if disc and digits = '' then raise exception 'dumpster_phone_required'; end if;
  if pub and not (jj.launch_free() or disc or jj.partner_paid(p_id)) then raise exception 'dumpster_plan_required'; end if;
  if pub and (jsonb_array_length(coalesce(p->'sizes', '[]'::jsonb)) = 0 or jsonb_array_length(coalesce(p->'metro_ids', '[]'::jsonb)) = 0) then raise exception 'dumpster_incomplete'; end if;
  insert into jj.dumpster_companies (account_id, company, tagline, about, phone, website, metro_ids, delivery_cents, extra_day_cents, published, discount_ok, discount_at, discount_pct, photo_url, gallery)
    values (p_id, trim(p->>'company'), left(coalesce(p->>'tagline', ''), 120), left(coalesce(p->>'about', ''), 800), digits, left(coalesce(p->>'website', ''), 120),
            (select coalesce(array_agg(distinct m), '{}') from jsonb_array_elements_text(coalesce(p->'metro_ids', '[]'::jsonb)) m),
            coalesce(p->>'delivery_cents', '0')::int, coalesce(p->>'extra_day_cents', '0')::int, pub, disc, case when disc then now() end, pct, photo, gal)
    on conflict (account_id) do update set company = excluded.company, tagline = excluded.tagline, about = excluded.about, phone = excluded.phone,
      website = excluded.website, metro_ids = excluded.metro_ids, delivery_cents = excluded.delivery_cents, extra_day_cents = excluded.extra_day_cents,
      published = excluded.published, discount_at = case when excluded.discount_ok and not jj.dumpster_companies.discount_ok then now() when excluded.discount_ok then jj.dumpster_companies.discount_at end,
      discount_ok = excluded.discount_ok, discount_pct = excluded.discount_pct, photo_url = excluded.photo_url, gallery = excluded.gallery, updated_at = now()
    returning * into c;
  delete from jj.dumpster_sizes where account_id = p_id;
  insert into jj.dumpster_sizes (account_id, yards, price_cents, rental_days, included_tons)
    select p_id, (e->>'yards')::int, (e->>'price_cents')::int, (e->>'rental_days')::int, (e->>'included_tons')::int from jsonb_array_elements(coalesce(p->'sizes', '[]'::jsonb)) e;
  return c;
end $$;

-- What visitors may see: published companies only, and the phone number only if the company agreed to the 10% discount.
create or replace view jj.dumpster_public as
select c.account_id as id, c.company, c.tagline, c.about, case when c.discount_ok or jj.partner_paid(c.account_id) then c.phone else '' end as phone, c.website, c.metro_ids,
       c.delivery_cents, c.extra_day_cents, c.discount_ok, c.discount_pct, c.photo_url,
       case when jj.launch_free() or jj.partner_paid(c.account_id) then c.gallery else '{}'::text[] end as gallery
  from jj.dumpster_companies c join jj.accounts a on a.id = c.account_id
 where c.published and not c.hidden and a.strikes < 3 and (jj.launch_free() or c.discount_ok or jj.partner_paid(c.account_id));

-- A signed-in customer asks a company for a quote: spam-limited, and only for what the company actually serves.
create or replace function jj.add_dumpster_lead(p_account uuid, p_company uuid, p_name text, p_phone text, p_email text, p_metro text, p_yards int, p_needed date, p_msg text)
returns jj.dumpster_leads language plpgsql as $$
declare c jj.dumpster_companies; l jj.dumpster_leads; digits text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'); em text := nullif(trim(coalesce(p_email, '')), '');
begin
  -- only a company visitors can actually see (published, not struck off, free launch or discount or paid)
  select * into c from jj.dumpster_companies where account_id = p_company and published and exists (select 1 from jj.dumpster_public where id = p_company);
  if not found then raise exception 'company_not_found'; end if;
  if p_account = p_company then raise exception 'own_listing'; end if;
  if char_length(trim(coalesce(p_name, ''))) not between 2 and 60 then raise exception 'bad_name'; end if;
  if digits <> '' and char_length(digits) not between 10 and 15 then raise exception 'bad_phone'; end if;
  if em is not null and em !~ '^[^\s@,;<>"()]+@[^\s@,;<>"()]+\.[^\s@,;<>"()]+$' then raise exception 'bad_email'; end if;
  if digits = '' and em is null then raise exception 'contact_required'; end if;
  if p_metro is null or not (p_metro = any(c.metro_ids)) then raise exception 'unknown_city'; end if;
  if p_yards is not null and not exists (select 1 from jj.dumpster_sizes where account_id = p_company and yards = p_yards) then raise exception 'bad_dumpster'; end if;
  if p_needed is not null and (p_needed < current_date - 1 or p_needed > current_date + 365) then raise exception 'bad_date'; end if;
  if exists (select 1 from jj.dumpster_leads where company_id = p_company and lower(name) = lower(trim(p_name)) and coalesce(phone, '') = digits and coalesce(email, '') = coalesce(em, '') and created_at > now() - interval '24 hours') then raise exception 'duplicate_request'; end if;
  -- limits are per account, not per typed name: 5 requests a day in all, 2 to the same company, and a company gets at most 40 a day
  if (select count(*) from jj.dumpster_leads x where x.account_id = p_account and x.created_at > now() - interval '24 hours') >= 5 then raise exception 'too_many_requests'; end if;
  if (select count(*) from jj.dumpster_leads x where x.account_id = p_account and x.company_id = p_company and x.created_at > now() - interval '24 hours') >= 2 then raise exception 'duplicate_request'; end if;
  if (select count(*) from jj.dumpster_leads x where x.company_id = p_company and x.created_at > now() - interval '24 hours') >= 40 then raise exception 'too_many_requests'; end if;
  insert into jj.dumpster_leads (account_id, company_id, name, phone, email, metro_id, yards, needed_by, message)
    values (p_account, p_company, trim(p_name), nullif(digits, ''), em, p_metro, p_yards, p_needed, left(coalesce(p_msg, ''), 400)) returning * into l;
  perform jj._enqueue(p_company, 'dumpster_lead', jsonb_build_object('lead_id', l.id, 'name', l.name, 'city', (select city from jj.metros where id = p_metro), 'yards', p_yards, 'needed_by', p_needed, 'discount_pct', c.discount_pct));
  return l;
end $$;

-- ---------- accounts from the login provider, profile updates, plan changes ----------
alter table jj.accounts add column if not exists last_visit timestamptz;

-- Creates or finds the account for a verified login. Only link an existing row by email when the provider
-- says the email is verified, otherwise anyone could claim someone else's account by signing up with their address.
create or replace function jj.upsert_account(p_auth text, p_email text, p_name text, p_email_verified boolean)
returns jj.accounts language plpgsql as $$
declare a jj.accounts;
begin
  if coalesce(p_auth, '') = '' then raise exception 'bad_auth_id'; end if;
  if coalesce(p_email, '') !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then raise exception 'bad_email'; end if;
  select * into a from jj.accounts where auth_id = p_auth;
  if found then return a; end if;
  if p_email_verified then
    select * into a from jj.accounts where lower(email) = lower(p_email) and auth_id is null;
    if found then
      update jj.accounts set auth_id = p_auth where id = a.id returning * into a;
      return a;
    end if;
  end if;
  insert into jj.accounts (auth_id, email, name)
  values (p_auth, p_email, left(coalesce(nullif(trim(p_name), ''), split_part(p_email, '@', 1)), 60))
  returning * into a;
  return a;
exception when unique_violation then
  raise exception 'email_in_use';
end $$;

-- What a user may change about themselves. Plan (tier) is deliberately NOT here: only billing changes it.
alter table jj.accounts add column if not exists metro_changed_at timestamptz;
create or replace function jj.update_profile(
  p_id uuid, p_name text, p_role text, p_metro text, p_radius int, p_company text, p_industry text, p_terms_version text,
  p_phone text default null
) returns jj.accounts language plpgsql as $$
declare a jj.accounts; digits text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
begin
  select * into a from jj.accounts where id = p_id for update;
  if not found then raise exception 'account_not_found'; end if;
  if p_phone is not null and (char_length(digits) < 10 or char_length(digits) > 15) then raise exception 'bad_phone'; end if;
  if p_role is not null and p_role not in ('customer','hauler','commercial','dumpster') then raise exception 'bad_role'; end if;
  if p_metro is not null and not exists (select 1 from jj.metros where id = p_metro) then raise exception 'unknown_city'; end if;
  if p_name is not null and char_length(trim(p_name)) not between 2 and 60 then raise exception 'bad_name'; end if;
  -- The home city decides which jobs a hauler may bid on, so it cannot be hopped to chase jobs. The first change is free
  -- (fixing a wrong city); after that, one change per 30 days (Crew works anywhere, so no limit).
  if p_metro is not null and p_metro <> a.metro_id and a.tier <> 'crew' then
    if a.metro_changed_at > now() - interval '30 days' then raise exception 'city_change_cooldown'; end if;
  end if;
  if p_metro is not null and p_metro <> a.metro_id then
    update jj.accounts set metro_changed_at = now() where id = p_id;
    if a.tier <> 'crew' then
      delete from jj.service_areas s using jj.metros sm, jj.metros nm where s.account_id = p_id and sm.id = s.metro_id and nm.id = p_metro and (sm.region, sm.country) is distinct from (nm.region, nm.country);
    end if;
  end if;
  update jj.accounts set
    name = coalesce(trim(p_name), name),
    role = coalesce(p_role, role),
    metro_id = coalesce(p_metro, metro_id),
    radius_mi = least(coalesce(p_radius, radius_mi), jj.tier_radius(jj.effective_tier(tier))),
    company = coalesce(left(p_company, 80), company),
    industry = coalesce(left(p_industry, 80), industry),
    phone = case when p_phone is null then phone else digits end
  where id = p_id returning * into a;
  if p_terms_version is not null and p_terms_version is distinct from a.terms_version then
    update jj.accounts set terms_version = p_terms_version, terms_at = now() where id = p_id returning * into a;
    insert into jj.consents (account_id, kind, granted, version, source) values (p_id, 'terms', true, p_terms_version, 'signup'), (p_id, 'privacy', true, p_terms_version, 'signup');
  end if;
  return a;
end $$;

-- Replace the extra cities. Same state or province as home (Crew: anywhere), up to the plan limit, one change per 30 days.
create or replace function jj.set_service_areas(p_id uuid, p_areas jsonb) returns setof jj.service_areas language plpgsql as $$
declare a jj.accounts; hm jj.metros; el jsonb; sm jj.metros; seen text[] := '{}'; cap int; new_set text;
begin
  select * into a from jj.accounts where id = p_id for update;
  if not found then raise exception 'account_not_found'; end if;
  if a.role <> 'hauler' then raise exception 'not_hauler'; end if;
  if jsonb_typeof(p_areas) is distinct from 'array' then raise exception 'bad_area'; end if;
  if jsonb_array_length(p_areas) > jj.area_limit(a.tier) - 1 then raise exception 'too_many_areas'; end if;
  select * into hm from jj.metros where id = a.metro_id;
  cap := jj.tier_radius(jj.effective_tier(a.tier));
  for el in select * from jsonb_array_elements(p_areas) loop
    if jsonb_typeof(el) is distinct from 'object' or jsonb_typeof(el->'metro_id') is distinct from 'string' or jsonb_typeof(el->'radius_mi') is distinct from 'number' or (el->>'radius_mi') !~ '^\d{1,4}$' then raise exception 'bad_area'; end if;
    select * into sm from jj.metros where id = el->>'metro_id';
    if not found then raise exception 'unknown_city'; end if;
    if sm.id = a.metro_id or sm.id = any(seen) then raise exception 'bad_area'; end if;
    if a.tier <> 'crew' and (sm.region, sm.country) is distinct from (hm.region, hm.country) then raise exception 'area_outside_state'; end if;
    if (el->>'radius_mi')::int < 5 then raise exception 'bad_area'; end if;
    seen := seen || sm.id;
  end loop;
  select coalesce(string_agg(metro_id || ':' || radius_mi, ',' order by metro_id), '') into new_set from (
    select e->>'metro_id' as metro_id, least((e->>'radius_mi')::int, cap) as radius_mi from jsonb_array_elements(p_areas) e) t;
  if new_set is distinct from (select coalesce(string_agg(metro_id || ':' || radius_mi, ',' order by metro_id), '') from jj.service_areas where account_id = p_id) then
    if a.areas_changed_at > now() - interval '30 days' then raise exception 'areas_change_cooldown'; end if;
    delete from jj.service_areas where account_id = p_id;
    insert into jj.service_areas (account_id, metro_id, radius_mi)
      select p_id, e->>'metro_id', least((e->>'radius_mi')::int, cap) from jsonb_array_elements(p_areas) e;
    update jj.accounts set areas_changed_at = now() where id = p_id;
  end if;
  return query select * from jj.service_areas where account_id = p_id order by metro_id;
end $$;

-- Called only by the billing webhook (never exposed as an API route). A downgrade also pulls back what the new plan
-- does not include: radius, and alert channels (with a consent-withdrawn record).
create or replace function jj.set_tier(p_id uuid, p_tier text) returns jj.accounts language plpgsql as $$
declare a jj.accounts; ch record;
begin
  if p_tier not in ('free','hauler','pro','crew') then raise exception 'bad_tier'; end if;
  update jj.accounts set tier = p_tier, radius_mi = least(radius_mi, jj.tier_radius(p_tier)) where id = p_id returning * into a;
  if not found then raise exception 'account_not_found'; end if;
  for ch in select channel from jj.channels where account_id = p_id and enabled and not jj.channel_ok(a.role, p_tier, channel) loop
    update jj.channels set enabled = false, updated_at = now() where account_id = p_id and channel = ch.channel;
    insert into jj.consents (account_id, kind, granted, version, source) values (p_id, ch.channel, false, 'plan-change', 'plan-change');
  end loop;
  return a;
end $$;

-- Called only by the Stripe webhook. A live subscription (active, trialing, past_due while Stripe retries) gives the plan;
-- anything else (canceled, unpaid, incomplete) puts the account back on the free plan.
alter table jj.subscriptions add column if not exists event_created bigint not null default 0;
drop function if exists jj.apply_subscription(uuid, text, text, text, text, timestamptz);
create or replace function jj.apply_subscription(p_id uuid, p_plan text, p_status text, p_customer text, p_sub text, p_period_end timestamptz, p_event_created bigint default 0)
returns text language plpgsql as $$
declare live boolean := p_status in ('active', 'trialing', 'past_due'); cur jj.subscriptions;
begin
  if p_plan not in ('hauler','pro','crew','partner') then raise exception 'bad_tier'; end if;
  if not exists (select 1 from jj.accounts where id = p_id) then raise exception 'account_not_found'; end if;
  perform pg_advisory_xact_lock(hashtext('sub:' || p_id::text));      -- two first sign-ups at once must queue up, not both pass the check below
  select * into cur from jj.subscriptions where account_id = p_id for update;
  if found then
    -- Stripe does not promise delivery order: a late "active" must not undo a newer "canceled" for the same subscription
    if cur.stripe_subscription_id = p_sub and p_event_created > 0 and p_event_created < cur.event_created then return 'ignored: older event'; end if;
    -- an account with a live subscription keeps it: events for a second (duplicate) subscription change nothing here
    if cur.stripe_subscription_id is distinct from p_sub and cur.status in ('active', 'trialing', 'past_due') then return 'ignored: other subscription'; end if;
  end if;
  insert into jj.subscriptions (account_id, tier, status, stripe_customer_id, stripe_subscription_id, current_period_end, event_created)
    values (p_id, p_plan, p_status, p_customer, p_sub, p_period_end, p_event_created)
    on conflict (account_id) do update set tier = excluded.tier, status = excluded.status, stripe_customer_id = excluded.stripe_customer_id,
      stripe_subscription_id = excluded.stripe_subscription_id, current_period_end = excluded.current_period_end, event_created = excluded.event_created, updated_at = now();
  if p_plan <> 'partner' then
    perform jj.set_tier(p_id, case when live then p_plan else 'free' end);
  end if;
  return case when live then p_plan else 'free' end;
end $$;

-- Deleting an account anonymizes it: the person's details, sign-in, alerts, saved things and company page are removed,
-- while jobs, bids and ratings that other people rely on stay (with the name "Deleted user"). Refused while a job is in progress.
alter table jj.accounts add column if not exists deleted_at timestamptz;
-- Jobs in progress that stop an account from being deleted (the plan is cancelled first by the caller, so check this before that).
create or replace function jj.delete_blocked_by_jobs(p_id uuid) returns boolean language sql stable as $$
  -- (a hired job only counts while it is still ahead: pickup day at most 2 days ago, or 14 days after hiring for an any-day job; customers often never tap "done")
  select exists (select 1 from jj.awards w join jj.listings l on l.id = w.listing_id where w.status = 'hired' and (w.hauler_id = p_id or l.owner_id = p_id) and coalesce(l.pickup_on + 2, (w.at + interval '14 days')::date) >= current_date)
      or exists (select 1 from jj.listings l where l.owner_id = p_id and l.status in ('open','choosing') and exists (select 1 from jj.bids b where b.listing_id = l.id))
      or exists (select 1 from jj.bids b join jj.listings l on l.id = b.listing_id where b.hauler_id = p_id and l.status = 'choosing')
$$;

create or replace function jj.delete_account(p_id uuid) returns void language plpgsql as $$
declare aff uuid[]; x uuid; old_email text; lead_ids uuid[];
begin
  -- Lock order, the same as every bid (listing row, then the shared hired-jobs lock, then the account row), so no other request can wait on us while we wait on it:
  -- 1. every job row we are about to change or re-run auto-bids on, in id order  2. the shared lock  3. our account row.
  perform 1 from jj.listings where id in (select id from jj.listings where owner_id = p_id
                                          union select b.listing_id from jj.bids b join jj.listings lo on lo.id = b.listing_id where b.hauler_id = p_id and lo.status = 'open') order by id for update;
  perform pg_advisory_xact_lock(hashtext('hauler-jobs'));
  perform 1 from jj.accounts where id = p_id and deleted_at is null for update;
  if not found then raise exception 'account_not_found'; end if;
  if exists (select 1 from jj.subscriptions where account_id = p_id and status in ('active','trialing','past_due')) then raise exception 'subscription_active'; end if;
  if jj.delete_blocked_by_jobs(p_id) then raise exception 'open_jobs'; end if;
  update jj.offers set status = 'lapsed' where hauler_id = p_id and status = 'pending';
  select email into old_email from jj.accounts where id = p_id;
  delete from jj.auth_attempts where key in ('login-email:' || old_email, 'forgot-email:' || old_email, 'login-email:' || lower(old_email), 'forgot-email:' || lower(old_email));   -- sign-in slowdown rows that hold their email
  select coalesce(array_agg(id), '{}') into lead_ids from jj.dumpster_leads where account_id = p_id;
  delete from jj.notification_queue where kind = 'dumpster_lead' and payload->>'lead_id' = any(lead_ids::text[]);   -- the company's copy of the request
  delete from jj.dumpster_leads where account_id = p_id;                 -- quote requests this person sent (name, phone, email, message)
  update jj.system_mail set to_email = 'deleted@deleted.invalid', body = null where to_email = old_email;   -- confirmation and reset mails addressed to them
  update jj.reports set note = '' where reporter_id = p_id;
  update jj.user_reports set note = '' where reporter_id = p_id;
  -- everything they posted loses its words and photos; the title stays only on jobs that were actually hired (the other side's record)
  update jj.listing_photos set url = '/img/favicon-192.png' where listing_id in (select id from jj.listings where owner_id = p_id);
  delete from jj.no_show_disputes where customer_id = p_id;                    -- the note may hold personal details
  update jj.listings set description = 'The person who posted this job deleted their account.' where owner_id = p_id;
  update jj.listings set title = 'Removed job' where owner_id = p_id and status not in ('awarded', 'closed');
  -- the open jobs they posted are cancelled and stop showing their words and photos
  update jj.listing_photos set url = '/img/favicon-192.png' where listing_id in (select id from jj.listings where owner_id = p_id and status = 'open');
  update jj.listings set status = 'cancelled', title = 'Removed job', description = 'The person who posted this job deleted their account.' where owner_id = p_id and status = 'open';
  delete from jj.auto_bids where hauler_id = p_id;
  delete from jj.push_tokens where account_id = p_id;
  delete from jj.user_blocks where blocker_id = p_id or blocked_id = p_id;
  select coalesce(array_agg(b.listing_id), '{}') into aff from jj.bids b join jj.listings l on l.id = b.listing_id where b.hauler_id = p_id and l.status = 'open';
  delete from jj.bids b using jj.listings l where b.hauler_id = p_id and l.id = b.listing_id and l.status = 'open';
  delete from jj.credentials where account_id = p_id;
  delete from jj.sessions where account_id = p_id;
  delete from jj.channels where account_id = p_id;
  delete from jj.saved_searches where account_id = p_id;
  delete from jj.watchlist where account_id = p_id;
  delete from jj.email_tokens where account_id = p_id;
  delete from jj.service_areas where account_id = p_id;
  delete from jj.dumpster_companies where account_id = p_id;
  delete from jj.hauler_profiles where account_id = p_id;
  delete from jj.uploads where account_id = p_id;
  delete from jj.notification_queue where account_id = p_id and status in ('pending', 'sending');
  update jj.accounts set email = 'deleted+' || id::text || '@deleted.invalid', name = 'Deleted user', phone = null, company = null, industry = null,
    auth_id = null, tier = 'free', job_alerts = false, deleted_at = now() where id = p_id;
  -- their bids are gone from open jobs: other haulers' waiting auto-bids may answer now
  foreach x in array aff loop
    perform 1 from jj.listings where id = x for update skip locked;   -- never wait for a job row while holding the shared lock (a job that is busy is answered by whoever holds it)
    if found then perform jj._run_autobids(x); end if;
  end loop;
end $$;

-- ---------- watchlist and saved searches ----------
create table if not exists jj.watchlist (
  account_id uuid not null references jj.accounts(id) on delete cascade,
  listing_id uuid not null references jj.listings(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (account_id, listing_id)
);

create table if not exists jj.saved_searches (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references jj.accounts(id) on delete cascade,
  label text not null check (char_length(label) between 1 and 80),
  q text not null default '',
  category text not null default 'All',
  metro_id text references jj.metros(id),
  radius_mi int not null default 25 check (radius_mi between 5 and 3000),
  created_at timestamptz not null default now()
);

-- Saved-search alerts: a hauler turns on email alerts for a saved search (up to 5) and gets one email per new matching job.
-- Free during the launch, a Pro feature after it. A job the hauler was already alerted about is not repeated.
alter table jj.saved_searches add column if not exists alerts boolean not null default false;
create or replace function jj.set_search_alerts(p_account uuid, p_search uuid, p_on boolean) returns void language plpgsql as $$
declare a jj.accounts;
begin
  select * into a from jj.accounts where id = p_account;
  if not found or a.role <> 'hauler' then raise exception 'not_hauler'; end if;
  if not exists (select 1 from jj.saved_searches where id = p_search and account_id = p_account) then raise exception 'search_not_found'; end if;
  if p_on then
    if not (jj.launch_free() or jj.tier_rank(a.tier) >= 2) then raise exception 'channel_not_in_plan'; end if;
    if (select count(*) from jj.saved_searches where account_id = p_account and alerts and id <> p_search) >= 5 then raise exception 'too_many_search_alerts'; end if;
  end if;
  update jj.saved_searches set alerts = p_on where id = p_search and account_id = p_account;
end $$;

create or replace function jj._notify_saved_searches(l jj.listings) returns int language plpgsql as $$
declare s record; n int := 0; lm jj.metros; done uuid[] := '{}';
begin
  select * into lm from jj.metros where id = l.metro_id;
  for s in
    select ss.*, a.id as aid, a.tier as atier from jj.saved_searches ss
      join jj.accounts a on a.id = ss.account_id
      join jj.metros sm on sm.id = ss.metro_id
     where ss.alerts and a.id <> l.owner_id and a.role = 'hauler' and not exists (select 1 from jj.user_blocks ub where (ub.blocker_id = l.owner_id and ub.blocked_id = a.id) or (ub.blocker_id = a.id and ub.blocked_id = l.owner_id)) and a.strikes < 3 and a.job_alerts and a.deleted_at is null
       and (jj.launch_free() or jj.tier_rank(a.tier) >= 2)
       and (ss.category in ('', 'All') or ss.category = l.category)
       and (ss.q = '' or l.title ilike '%' || replace(replace(replace(ss.q, '\', '\\'), '%', '\%'), '_', '\_') || '%' or l.description ilike '%' || replace(replace(replace(ss.q, '\', '\\'), '%', '\%'), '_', '\_') || '%')
       and jj.miles(sm.lat, sm.lng, l.lat, l.lng) <= ss.radius_mi
       and not exists (select 1 from jj.notification_queue q where q.account_id = a.id and q.kind in ('new_job', 'saved_search') and q.payload->>'listing_id' = l.id::text)
       and (select count(distinct q.payload->>'listing_id') from jj.notification_queue q where q.account_id = a.id and q.kind in ('new_job', 'saved_search') and q.created_at > now() - interval '24 hours') < 20
  loop
    continue when s.aid = any(done);   -- one email per hauler per job even if two of their searches match
    done := done || s.aid;
    perform jj._enqueue(s.aid, 'saved_search', jsonb_build_object('listing_id', l.id, 'title', l.title, 'price_cents', l.get_it_now_cents, 'city', lm.city, 'pickup_on', l.pickup_on, 'label', s.label));
    n := n + 1;
  end loop;
  return n;
end $$;

create index if not exists notification_queue_acct_kind_idx on jj.notification_queue (account_id, kind, created_at);
create index if not exists listings_owner_idx on jj.listings (owner_id);
-- a retry of the same post (after a lost answer) finds the job it already made instead of making a second one.
-- (A separate table on purpose: adding a column to jj.listings would break the listing_summary view, which is select l.*.)
create table if not exists jj.post_tokens (
  owner_id uuid not null references jj.accounts(id) on delete cascade,
  token text not null,
  listing_id uuid not null references jj.listings(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (owner_id, token)
);
create index if not exists saved_searches_account_idx on jj.saved_searches (account_id);

create or replace function jj.add_search(p_account uuid, p_label text, p_q text, p_cat text, p_metro text, p_radius int)
returns jj.saved_searches language plpgsql as $$
declare s jj.saved_searches;
begin
  if (select count(*) from jj.saved_searches where account_id = p_account) >= 10 then raise exception 'too_many_searches'; end if;
  if p_metro is not null and not exists (select 1 from jj.metros where id = p_metro) then raise exception 'unknown_city'; end if;
  insert into jj.saved_searches (account_id, label, q, category, metro_id, radius_mi)
  values (p_account, left(p_label, 80), left(coalesce(p_q, ''), 80), left(coalesce(p_cat, 'All'), 40), p_metro, coalesce(p_radius, 25)) returning * into s;
  return s;
end $$;

-- ---------- auto-bid: "keep me in the lead on this job, but never go below my floor" ----------
-- Free during the launch, a Pro feature after it. An auto-bid only ever places an ordinary bid (the 2% / $5 step rule and every
-- other bidding check still apply), so it cannot win by shaving a penny and cannot bid below the customer's own minimum.
create table if not exists jj.auto_bids (
  listing_id uuid not null references jj.listings(id) on delete cascade,
  hauler_id uuid not null references jj.accounts(id) on delete cascade,
  floor_cents int not null check (floor_cents between 100 and 500000),
  active boolean not null default true,
  note text,                                   -- why it stopped (for example the plan ended)
  created_at timestamptz not null default now(),
  primary key (listing_id, hauler_id)
);
create index if not exists auto_bids_hauler_idx on jj.auto_bids (hauler_id);

create or replace function jj._autobid_allowed(a jj.accounts) returns boolean language sql stable as $$
  select a.role = 'hauler' and a.deleted_at is null and (jj.launch_free() or jj.tier_rank(a.tier) >= 2)
$$;

-- The next bid that beats the low by the required step (never under the customer's floor).
create or replace function jj._next_bid(l jj.listings) returns int language sql stable as $$
  with cur as (select coalesce((select min(amount_cents) from jj.bids where listing_id = l.id), l.get_it_now_cents) as low)
  select greatest(low - greatest(500, (ceil(low * 0.02 / 100.0) * 100)::int), l.floor_cents) from cur
$$;

-- Caller holds the listing lock. Lets waiting auto-bids answer, one bid at a time, until nobody can go lower.
create or replace function jj._run_autobids(p_listing uuid) returns int language plpgsql as $$
declare l jj.listings; h jj.accounts; ab jj.auto_bids; low int; lowh uuid; nxt int; n int := 0;
begin
  while n < 60 loop
    select * into l from jj.listings where id = p_listing;
    exit when not found or l.status <> 'open' or now() >= l.ends_at;
    select amount_cents, hauler_id into low, lowh from jj.bids where listing_id = l.id order by amount_cents asc, created_at asc limit 1;
    low := coalesce(low, l.get_it_now_cents);
    nxt := jj._next_bid(l);
    exit when nxt >= low;
    select * into ab from jj.auto_bids where listing_id = l.id and active and hauler_id is distinct from lowh and floor_cents <= nxt order by created_at, hauler_id limit 1;
    exit when not found;
    select * into h from jj.accounts where id = ab.hauler_id;
    begin
      if not jj._autobid_allowed(h) then raise exception 'autobid_not_in_plan'; end if;
      perform jj._bid_gate(l, h);
      perform jj._insert_bid(l, h, nxt);
      n := n + 1;
    exception when others then
      update jj.auto_bids set active = false, note = left(sqlerrm, 80) where listing_id = ab.listing_id and hauler_id = ab.hauler_id;
    end;
  end loop;
  return n;
end $$;

create or replace function jj.set_auto_bid(p_account uuid, p_listing uuid, p_floor int) returns jj.auto_bids language plpgsql as $$
declare l jj.listings; h jj.accounts; ab jj.auto_bids;
begin
  select * into l from jj.listings where id = p_listing for update;
  if not found then raise exception 'listing_not_found'; end if;
  select * into h from jj.accounts where id = p_account;
  if not found or h.role <> 'hauler' then raise exception 'not_hauler'; end if;
  if not jj._autobid_allowed(h) then raise exception 'autobid_not_in_plan'; end if;
  perform jj._bid_gate(l, h);
  if p_floor is null or p_floor < 100 then raise exception 'bad_input'; end if;
  if p_floor > jj._next_bid(l) then raise exception 'auto_floor_too_high'; end if;     -- you could never place a bid with that floor
  if (select count(*) from jj.auto_bids a join jj.listings x on x.id = a.listing_id
       where a.hauler_id = p_account and a.active and x.status = 'open' and a.listing_id <> p_listing) >= 20 then raise exception 'too_many_auto_bids'; end if;
  insert into jj.auto_bids (listing_id, hauler_id, floor_cents) values (p_listing, p_account, p_floor)
  on conflict (listing_id, hauler_id) do update set floor_cents = excluded.floor_cents, active = true, note = null
  returning * into ab;
  perform jj._run_autobids(p_listing);
  select * into ab from jj.auto_bids where listing_id = p_listing and hauler_id = p_account;
  return ab;
end $$;

-- Portfolio photos: up to 6 pictures of past work on the public profile (the hauler's own uploads). Free during the launch, a Pro feature after it.
alter table jj.hauler_profiles add column if not exists photos text[] not null default '{}';
-- "Top rated": a 4.8 average or better over at least 10 reviews (see top_rated_acct for the rest). These are my starting numbers (not from any outside rule); change them here only.
create or replace function jj.top_rated(p_rating numeric, p_reviews int) returns boolean language sql immutable as $$
  select coalesce(p_rating >= 4.8 and p_reviews >= 10, false)
$$;
-- The badge also needs reviews from at least 5 different customers, so two accounts cannot trade five-star jobs to earn it (my starting number).
create or replace function jj.top_rated_acct(p_id uuid) returns boolean language sql stable as $$
  select coalesce((select jj.top_rated(p.rating, p.review_count) from jj.hauler_profiles p where p.account_id = p_id), false)
     and (select count(distinct l.owner_id) from jj.awards w join jj.listings l on l.id = w.listing_id where w.hauler_id = p_id and w.status = 'completed' and w.rating is not null) >= 5
$$;
create or replace function jj._portfolio_ok(a jj.accounts) returns boolean language sql stable as $$
  select a.role = 'hauler' and a.deleted_at is null and (jj.launch_free() or jj.tier_rank(a.tier) >= 2)
$$;

create or replace view jj.hauler_directory as
select a.id, a.name, a.tier, (a.tier = 'crew') as featured,
       p.bio, p.services, p.states, p.insured, p.licensed, p.fleet, p.rating, p.review_count, p.jobs_completed,
       (p.verified_at is not null) as verified,
       case when jj._portfolio_ok(a) then p.photos else '{}'::text[] end as photos,
       jj.top_rated_acct(a.id) as top_rated
from jj.accounts a join jj.hauler_profiles p on p.account_id = a.id
where a.deleted_at is null and a.role = 'hauler' and not p.hidden and jj.tier_rank(jj.effective_tier(a.tier)) >= 1;

create or replace function jj.set_hauler_photos(p_id uuid, p_photos text[]) returns text[] language plpgsql as $$
declare a jj.accounts; clean text[];
begin
  select * into a from jj.accounts where id = p_id;
  if not found or a.role <> 'hauler' then raise exception 'not_hauler'; end if;
  select coalesce(array_agg(u order by o), '{}') into clean from (select u, min(o) o from unnest(coalesce(p_photos, '{}')) with ordinality t(u, o) group by u) d;
  if coalesce(array_length(clean, 1), 0) > 6 then raise exception 'too_many_photos'; end if;
  -- saving the pictures already there is always fine (a bio edit after the plan ends must still save); adding new ones needs the plan
  if exists (select 1 from unnest(clean) u where not (u = any(coalesce((select photos from jj.hauler_profiles where account_id = p_id), '{}')))) and not jj._portfolio_ok(a) then raise exception 'portfolio_not_in_plan'; end if;
  -- only pictures this account uploaded itself
  if exists (select 1 from unnest(clean) u where not exists (select 1 from jj.uploads x where x.account_id = p_id and '/uploads/' || x.name = u)) then raise exception 'bad_photo'; end if;
  insert into jj.hauler_profiles (account_id, photos) values (p_id, clean) on conflict (account_id) do update set photos = excluded.photos;
  return clean;
end $$;

-- ---------- price guide: what similar jobs really hired for ----------
-- The middle price and the typical range (25th to 75th percentile) of jobs in the same city and category that were hired in the last 180 days
-- through real competition (a winning bid, an accepted bid or an instant hire; not Get It Now and not offers, which are the customer's own ceiling).
-- Shown only with at least 5 jobs from at least 3 different haulers, so no single deal can be read out of it and two accounts cannot set the number.
-- The 180 days, 5 jobs and 3 haulers are my starting numbers, not from any outside source. Free during the launch, a Pro feature after it.
create or replace function jj.price_guide(p_account uuid, p_listing uuid) returns jsonb language plpgsql as $$
declare a jj.accounts; l jj.listings; n int; h int; med numeric; lo numeric; hi numeric;
begin
  select * into a from jj.accounts where id = p_account;
  if not found or a.role <> 'hauler' then raise exception 'not_hauler'; end if;
  if not (jj.launch_free() or jj.tier_rank(a.tier) >= 2) then raise exception 'priceguide_not_in_plan'; end if;
  select * into l from jj.listings where id = p_listing;
  if not found or l.hidden then raise exception 'listing_not_found'; end if;
  select count(*), count(distinct w.hauler_id),
         percentile_cont(0.5) within group (order by coalesce(w.original_cents, w.amount_cents)),
         percentile_cont(0.25) within group (order by coalesce(w.original_cents, w.amount_cents)),
         percentile_cont(0.75) within group (order by coalesce(w.original_cents, w.amount_cents))
    into n, h, med, lo, hi
    from jj.awards w join jj.listings x on x.id = w.listing_id
   where x.metro_id = l.metro_id and x.category = l.category and x.id <> l.id
     and w.via in ('bid', 'accepted', 'auto') and w.status in ('hired', 'completed') and w.at > now() - interval '180 days';
  if n < 5 or h < 3 then return jsonb_build_object('enough', false); end if;
  return jsonb_build_object('enough', true, 'jobs', n, 'median_cents', round(med / 100.0)::int * 100, 'low_cents', round(lo / 100.0)::int * 100, 'high_cents', round(hi / 100.0)::int * 100, 'category', l.category, 'city', (select city from jj.metros where id = l.metro_id));
end $$;

-- ---------- reporting and blocking people (the app stores require both for user-made content) ----------
-- Anyone signed in can report a hauler profile or a dumpster company page. Three reports for "prohibited" or "scam" from different accounts
-- that are over a day old take it down until a person reviews it (scripts/moderate.mjs). A reporter can file 10 reports a day (listing reports count too).
create table if not exists jj.user_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references jj.accounts(id) on delete cascade,
  target_id uuid not null references jj.accounts(id) on delete cascade,
  kind text not null check (kind in ('hauler', 'dumpster')),
  reason text not null check (reason in ('prohibited', 'scam', 'wrong_info', 'other')),
  note text not null default '',
  status text not null default 'open' check (status in ('open', 'actioned', 'dismissed')),
  created_at timestamptz not null default now(),
  unique (reporter_id, target_id, kind)
);
create index if not exists user_reports_open_idx on jj.user_reports (status, created_at);

create or replace function jj.report_account(p_reporter uuid, p_kind text, p_target uuid, p_reason text, p_note text) returns jj.user_reports language plpgsql as $$
declare r jj.user_reports; n int;
begin
  if p_kind not in ('hauler', 'dumpster') then raise exception 'bad_kind'; end if;
  if p_reason not in ('prohibited', 'scam', 'wrong_info', 'other') then raise exception 'bad_reason'; end if;
  if p_reporter = p_target then raise exception 'cannot_target_self'; end if;
  if not exists (select 1 from jj.accounts where id = p_reporter and deleted_at is null) then raise exception 'account_not_found'; end if;
  if p_kind = 'hauler' and not exists (select 1 from jj.hauler_profiles p join jj.accounts a on a.id = p.account_id where p.account_id = p_target and a.deleted_at is null) then raise exception 'target_not_found'; end if;
  if p_kind = 'dumpster' and not exists (select 1 from jj.dumpster_companies where account_id = p_target) then raise exception 'target_not_found'; end if;
  if (select count(*) from jj.reports where reporter_id = p_reporter and created_at > now() - interval '1 day')
   + (select count(*) from jj.user_reports where reporter_id = p_reporter and created_at > now() - interval '1 day') >= 10 then raise exception 'too_many_reports'; end if;
  insert into jj.user_reports (reporter_id, target_id, kind, reason, note) values (p_reporter, p_target, p_kind, p_reason, left(coalesce(p_note, ''), 500))
    on conflict (reporter_id, target_id, kind) do update set reason = excluded.reason, note = excluded.note, status = jj.user_reports.status   -- a report a moderator closed stays closed
    returning * into r;
  select count(*) into n from jj.user_reports x join jj.accounts a on a.id = x.reporter_id
   where x.target_id = p_target and x.kind = p_kind and x.status = 'open' and x.reason in ('prohibited', 'scam') and a.created_at < now() - interval '1 day' and a.email_verified_at is not null;
  if n >= 3 then
    if p_kind = 'hauler' then update jj.hauler_profiles set hidden = true where account_id = p_target;
    else update jj.dumpster_companies set hidden = true where account_id = p_target; end if;
  end if;
  return r;
end $$;

-- Blocking: neither side can bid on, offer on or take the other's jobs, and the blocker no longer sees the other's open jobs.
create table if not exists jj.user_blocks (
  blocker_id uuid not null references jj.accounts(id) on delete cascade,
  blocked_id uuid not null references jj.accounts(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create index if not exists user_blocks_blocked_idx on jj.user_blocks (blocked_id);
-- the block list shows a label, never the other person's real name or account id (a customer's identity stays private); each block has its own id
alter table jj.user_blocks add column if not exists id uuid not null default gen_random_uuid();
alter table jj.user_blocks add column if not exists label text not null default 'Customer';
create unique index if not exists user_blocks_id_idx on jj.user_blocks (id);

create or replace function jj.block_account(p_blocker uuid, p_target uuid) returns void language plpgsql as $$
begin
  if p_blocker = p_target then raise exception 'cannot_target_self'; end if;
  if not exists (select 1 from jj.accounts where id = p_blocker and deleted_at is null) then raise exception 'account_not_found'; end if;
  if not exists (select 1 from jj.accounts where id = p_target and deleted_at is null) then raise exception 'target_not_found'; end if;
  if (select count(*) from jj.user_blocks where blocker_id = p_blocker) >= 200 and not exists (select 1 from jj.user_blocks where blocker_id = p_blocker and blocked_id = p_target) then raise exception 'too_many_blocks'; end if;
  insert into jj.user_blocks (blocker_id, blocked_id, label)
    values (p_blocker, p_target, coalesce((select a.name from jj.accounts a where a.id = p_target and (exists (select 1 from jj.hauler_directory h where h.id = a.id) or exists (select 1 from jj.dumpster_public d where d.id = a.id))), 'Customer'))
    on conflict do nothing;
  -- Bids already placed stay (a bid is a commitment, and a job with bids cannot be cancelled or repriced, so blocking must not be a way around that).
  -- A bid from a hauler the customer blocked simply cannot win by default (see close_expired). Pending offers from the blocked hauler are closed.
  update jj.offers o set status = 'lapsed' from jj.listings l where l.id = o.listing_id and l.status = 'open' and o.status = 'pending'
    and ((l.owner_id = p_blocker and o.hauler_id = p_target) or (l.owner_id = p_target and o.hauler_id = p_blocker));
  delete from jj.auto_bids a using jj.listings l where l.id = a.listing_id and l.status = 'open'
    and ((l.owner_id = p_blocker and a.hauler_id = p_target) or (l.owner_id = p_target and a.hauler_id = p_blocker));
end $$;

