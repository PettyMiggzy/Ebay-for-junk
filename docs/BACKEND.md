# Junk Junkies back end

Postgres (Neon) + Vercel Functions in `/api`. The auction rules live in database functions (`db/schema.sql`) so every bid is atomic and race-safe. `npm test` runs the whole schema and API against an in-process Postgres (PGlite) with no external services.

## Status
Built and tested: schema, auction functions, notification outbox, consent log, API routes.
Not wired yet: the React app still runs on local demo data. Auth, payments and messaging are not connected.

## Turn it on
1. **Create a new Neon project for this app.** Do not reuse an existing project. (The Neon project connected to the build session belongs to a different live app and has its own `users` and `listings` tables.)
2. Apply the schema: `psql "$DATABASE_URL" -f db/schema.sql` (safe to re-run).
3. In Vercel set `DATABASE_URL` (Neon pooled connection string) and `CRON_SECRET` (any long random string).
4. Pick an auth provider (see below), implement `verifyBearer` in `api/_lib/auth.ts`.
5. Call `GET /api/cron/close` every minute with `Authorization: Bearer $CRON_SECRET` (Vercel Pro cron, or any pinger). Listings also close lazily on every read, so this only matters for notifications and awards on idle auctions.

## Auction rules (enforced in SQL)
- Reverse auction: a bid must be lower than the current low bid (or the Get It Now price if none) and not below the floor (35% of Get It Now, min $25).
- **Get It Now** is available only until the first bid, then it disappears (eBay style). Decide whether you want this or "anytime".
- Lowest bid wins at the end; ties go to the earliest bid. No bids = expired. The customer can accept any bid early.
- Bidding needs a paid plan. The first 15 minutes after posting are Pro/Crew only. Distance is checked against the hauler's radius, capped by plan (25 / 100 / 150 mi).
- Email alerts need Pro+, text alerts need Crew. Turning a channel on writes the exact consent wording, version and time to `jj.consents` (append-only). Messages are only queued for channels that are on AND allowed by the current plan.

## API
All money is integer cents. Errors are `{error, message}` with proper status codes.

| Route | Auth | Purpose |
|---|---|---|
| `GET /api/listings?metro=&radius=&category=&commercial=1` | no | open listings |
| `POST /api/listings` | yes | create listing (photos must be https URLs) |
| `GET /api/listings/:id` | no | detail, photos, bid history, award |
| `POST /api/listings/:id/bids` `{amount_cents}` | yes | place bid |
| `POST /api/listings/:id/buy` | yes | Get It Now |
| `POST /api/listings/:id/accept` `{bid_id}` | yes (owner) | accept a bid |
| `PUT /api/me/channels` `{channel,enabled,address,consent_text}` | yes | opt in/out of email or text |
| `GET /api/haulers?state=&service=&min_rating=&insured=1` | no | directory, Crew featured first |
| `GET /api/cron/close` | `CRON_SECRET` | close finished auctions |

Auth is deliberately closed: until a provider is wired, protected routes return 401/501 instead of trusting any header.

## Dumpster partners
Tables exist (`jj.dumpster_companies`, `dumpster_sizes`, `dumpster_leads`) for the $99.99/mo partner page, but there are no API routes yet. The React preview already has the directory, company pages, editor and quote requests on local data. A page may only be `published` while the partner subscription is active (enforce this in the Stripe webhook).

## SEO
`npm run build` runs `scripts/prerender.ts`, which writes a real HTML file per public route (home, haulers, dumpsters, pricing, terms, privacy and one page per city under `/junk-removal/<city>`) with its own title, description, canonical, Open Graph tags and JSON-LD, plus `sitemap.xml` and `robots.txt`. Set `SITE_URL` in Vercel to the real domain so canonicals, social images and the sitemap use it. Sample haulers and dumpster companies are demo data and are deliberately left out of the sitemap.

## Still to build
- **Auth** (needs a decision): Neon Auth, Clerk, or Auth.js. Create `jj.accounts` on first sign-in (`auth_id`).
- **Photo storage:** upload to Vercel Blob (or Neon storage) and store the https URL. The API rejects non-https URLs and does not accept raw uploads.
- **Stripe:** Checkout + webhook that writes `jj.subscriptions` and updates `jj.accounts.tier`. Subscriptions are sold on the website only.
- **Notification worker:** drains `jj.notification_queue`: email provider for email, Twilio for text (needs 10DLC or toll-free verification, STOP/HELP handling that writes `jj.consents`, and inbound `BID 120` parsing).
- **Profile/crew endpoints:** hauler profile editing (`jj.hauler_profiles`), crew members, saved haulers, account onboarding.
- **Ratings/reviews** after a completed job, and verification of insurance/licenses (currently self-reported).
- Rate limiting, abuse reporting, admin tools, and moving the React app from local demo state to these endpoints.
