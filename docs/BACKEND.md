# Junk Junkies back end

Postgres (Neon) + Vercel Functions in `/api`. The auction rules live in database functions (`db/schema.sql`) so every bid is atomic and race-safe. `npm test` runs the whole schema and API against an in-process Postgres (PGlite) with no external services.

## Status
Built and tested: schema, auction functions, notification outbox, consent log, API routes.
Wired: with `VITE_REMOTE=1` the React app uses these API routes (sign-in, jobs, bids, photos, dumpster pages, plans through Square, email alerts, phone notifications). Without it the site runs as a demo on local sample data. See docs/SELF-HOSTING.md for the live setup.

## Turn it on
Two ways to host: Vercel + Neon (below), or your own server with plain Postgres: see `docs/SELF-HOSTING.md`.

1. **Create a new Neon project for this app.** Do not reuse an existing project. (The Neon project connected to the build session belongs to a different live app and has its own `users` and `listings` tables.)
2. Apply the schema and the full city list: `DATABASE_URL=... node scripts/apply-schema.mjs` (safe to re-run; plain `psql -f db/schema.sql` would leave out the ~3,900 cities, and posting in those cities would fail). Then, for the free launch, `node scripts/launch.mjs on 2026-12-01` (or your own start date).
3. In Vercel set `DATABASE_URL` (Neon pooled connection string) and `CRON_SECRET` (any long random string).
4. Pick any auth provider that issues signed JWTs (Neon Auth, Clerk, Auth0, Supabase, Cognito). In Vercel set `AUTH_JWKS_URL` (required), and `AUTH_ISSUER` / `AUTH_AUDIENCE` (recommended). Tokens need `sub` and `email`; an account is created on first sign-in. An existing account is linked by email only if the provider marks the email verified.
5. Call `GET /api/cron/close` every minute with `Authorization: Bearer $CRON_SECRET` (Vercel Pro cron, or any pinger). Listings also close lazily on every read, so this only matters for notifications and awards on idle auctions.

## Auction rules (enforced in SQL)
Posting rules: minimum price $50; pickup day (`pickup_on`) with auctions of 2 to 72 hours that must finish by the end of the pickup day; optional `auto_accept_cents` (first bid at or under it is awarded instantly, `via = 'auto'`; between the lowest allowed bid and the price); opt-in `digest` (3 lowest bids at most every 24 hours, `jj.send_digests`); 10 open jobs per account (50 for businesses); owners can cancel only before the first bid. A hauler cannot bid when already lowest, offers are capped at 20 per job, and a changed offer alerts the customer at most once per 10 minutes. Public job data never includes the owner id or private settings. Red-team tests for all of this are in `tests/redteam.test.ts`; add one whenever a rule is added.

After the award: a phone number is required to post or bid (`accounts.phone`, digits only, never in public data). The customer and the hired hauler can read each other's phone through `jj.job_contact`, nobody else. The customer rates the hauler once (`jj.complete_job`, updates the hauler's average). No-shows: `jj.report_no_show` (customer; only after the pickup day, or 48h after hiring if any day), `jj.hauler_cancel` (free if more than a day before the pickup day, otherwise a strike), `jj.report_customer_no_show` (hauler). A dropped job reopens for 24h with the other bids intact and the dropper blocked from it (`jj.listing_blocks`, history in `jj.award_log`). Three strikes suspend bidding and posting. The strike and timing numbers are product choices, not researched facts; change them in `db/schema.sql` and `src/lib/data.ts` together.

Low-priced jobs: offers (`jj.make_offer`, `accept_offer`, `decline_offer`), owner price raises (`jj.raise_price`) and a one-time "no bids yet" nudge (`jj.nudge_quiet`, run from `close_expired`). Customers and businesses always receive notices about their own listings; hauler plans only gate hauler alerts.
- Reverse auction: a bid must be lower than the current low bid (or the Get It Now price if none) and not below the floor (35% of Get It Now, min $25).
- **Get It Now** is available only until the first bid, then it disappears (eBay style). Decide whether you want this or "anytime".
- When the auction ends with bids it moves to `choosing`: the customer picks any bid until `pick_until` (a quarter of the auction length, 30 minutes to 24 hours). If they do not, the lowest bid wins (earliest first on a tie). No bids = expired. The customer can accept any bid early. After hiring, one price-change request per job (`jj.request_adjustment`, `answer_adjustment`): only the customer can approve it, and a declined request lets the hauler leave with no strike.
- Bidding needs a plan, except while the free launch is on (`node scripts/launch.mjs on <date>`), when every hauler bids like a Hauler. The early-access window for Pro/Crew is off during the free launch. Distance is checked against the hauler's radius (and any extra cities), capped by plan (10 / 25 / 100 / 3000 mi for Lookie-Loo / Hauler / Pro / Crew).
- Email alerts need Pro+, text alerts need Crew. Turning a channel on writes the exact consent wording, version and time to `jj.consents` (append-only). Messages are only queued for channels that are on AND allowed by the current plan.

## API
All money is integer cents. Errors are `{error, message}` with proper status codes.

| Route | Auth | Purpose |
|---|---|---|
| `GET /api/listings?q=&sort=ending\|new\|low\|near&metro=&radius=&category=&commercial=1&since=&limit=&offset=` | no | open listings, returns `{listings,total}` |
| `GET /api/me`, `PUT /api/me` | yes | profile (name, role, metro, radius, terms). Plan/tier and email can never be set here |
| `PUT/DELETE /api/watch/:id` | yes | watchlist |
| `POST /api/me/searches`, `DELETE /api/me/searches/:id` | yes | saved searches (max 10) |
| `POST /api/listings` | yes | create listing (photos must be files uploaded to this site through `/api/uploads`; the server drops any other address) |
| `GET /api/listings/:id` | no | detail, photos, bid history, award |
| `POST /api/listings/:id/bids` `{amount_cents}` | yes | place bid |
| `POST /api/listings/:id/buy` | yes | Get It Now |
| `POST /api/listings/:id/accept` `{bid_id}` | yes (owner) | accept a bid |
| `PUT /api/me/channels` `{channel,enabled,address,consent_text}` | yes | opt in/out of email or text |
| `GET /api/haulers?state=&service=&min_rating=&insured=1` | no | directory, Crew featured first |
| `GET /api/listings/:id/offers` | yes | owner sees every offer, a hauler sees only their own |
| `POST /api/listings/:id/offers` `{amount_cents, note}` | yes | hauler offers above the Get It Now price (only while no bids; at least $5 over, at most 3x) |
| `PUT /api/listings/:id/offers/:offerId` `{action: accept\|decline}` | yes (owner) | answer an offer; accept awards at the offered price |
| `PUT /api/listings/:id/price` `{price_cents}` | yes (owner) | raise the Get It Now price while no bids; extends the auction to at least 24h |
| `POST /api/listings/:id/cancel` | yes (owner) | cancel a job that has no bids |
| `GET /api/listings/:id/contact` | yes (customer or hired hauler) | the other side's name and phone, only while a job is hired or done |
| `POST /api/listings/:id/outcome` `{action: complete\|no_show\|hauler_cancel\|customer_no_show\|contest_no_show\|adjust_request\|adjust_answer, rating?, review?, note?}` | yes | after the award: customer confirms and rates, either side reports a no-show, hauler drops the job (free only now and then: the 4th drop in 30 days is a strike; `hauler_cancel` also answers `struck: true/false`), a customer can dispute a hauler's no-show report with `contest_no_show` (a note for the owner; see `scripts/moderate.mjs disputes`). A hauler can hold at most 10 hired jobs whose pickup day is not more than 2 days past (30 on Crew): `too_many_jobs` |
| `POST /api/auth/signup` `{email, password, name, terms}`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/status`, `POST /api/auth/password` | no / cookie | built-in sign-in (see `api/_lib/localauth.ts` for what it protects against and what it does not do yet) |
| `POST /api/listings/:id/report` `{reason, note?}` | yes | report a listing; three reports from different accounts (a day old or more) as prohibited or scam hide it until reviewed |
| `GET /api/cron/close` | `CRON_SECRET` | close finished auctions |

Plan changes are billing-only (`jj.set_tier`, called by the Stripe webhook later); a downgrade automatically pulls back radius and alert channels, with consent withdrawals logged.

Auth is deliberately closed: until a provider is wired, protected routes return 401/501 instead of trusting any header.

## AI chat assistant
`POST /api/chat` powers the Help bubble (`src/components/ChatWidget.tsx`). It calls an OpenAI-compatible chat API (Venice) from the server, so the key never reaches the browser, and replies are returned as plain `{reply}` with no provider or model details. The bubble only shows when `GET /api/chat` says `enabled`, so nothing appears until you set the key.

Env vars (Vercel): `VENICE_API_KEY` (create a new key for this, never the admin key), optional `CHAT_MODEL` (default `google-gemma-4-31b-it`), `CHAT_FALLBACK_MODEL` (default `deepseek-v4-flash`), `CHAT_ENABLED=0` (kill switch), `SUPPORT_EMAIL`, `CHAT_STATUS_NOTE` (set to empty once memberships are live), `CHAT_PER_MIN` (10), `CHAT_PER_DAY` (80), `CHAT_DAILY_CAP` (3000).

Safety layers: our system prompt is added server-side (clients can only send user/assistant text); provider persona and web search are switched off; replies containing vendor or model names, fragments of our instructions, links or email addresses are replaced or scrubbed; per-visitor and global rate limits; the provider's own "out of credits" or outage errors are never shown to visitors. The in-memory rate limit is per serverless instance, so add a Vercel Firewall rate-limit rule for `/api/chat` too.

Model choice came from `scripts/chat-eval.ts` (about 10 cents per run): Gemma 4 31B passed every injection, impersonation and vendor-probe test. Mistral Small 3.2 leaked its instructions and Gemma 3 27B pretended to be a human, so they are not used. Re-run the script before changing models: `VENICE_API_KEY=... npx tsx scripts/chat-eval.ts <model>` (add `ATTACKS=1` or `ATTACKS=vendor` for the adversarial sets).

## Dumpster partners
Tables `jj.dumpster_companies`, `dumpster_sizes`, `dumpster_leads` with routes under `api/dumpsters` and `api/me/dumpster`. During the free launch a page may be published freely; afterwards only with the customer discount or an active partner plan (see `jj.save_dumpster`).

## SEO
`npm run build` runs `scripts/prerender.ts`, which writes a real HTML file per public route (home, haulers, dumpsters, pricing, terms, privacy and one page per city under `/junk-removal/<city>`) with its own title, description, canonical, Open Graph tags and JSON-LD, plus `sitemap.xml` and `robots.txt`. Set `SITE_URL` in Vercel to the real domain so canonicals, social images and the sitemap use it. Sample haulers and dumpster companies are demo data and are deliberately left out of the sitemap.

## Still to build
- **Text alerts** through Twilio (needs 10DLC or toll-free verification, STOP/HELP handling that writes `jj.consents`, and inbound `BID 120` parsing). Not started.
- **Verification of insurance and licenses** is by hand (`scripts/verify-hauler.mjs`); profile details are otherwise self-reported.
- Sales tax and currency handling for Canada have not been decided.
