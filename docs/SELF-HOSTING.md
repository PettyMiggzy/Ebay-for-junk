# Run Junk Junkies on your own server (DigitalOcean or anywhere)

You do not need Neon. The database is plain Postgres. The app has two database drivers: Neon's (used automatically for
`neon.tech` addresses) and standard Postgres over TCP (used for everything else). Postgres 13 or newer is required
(the schema uses `gen_random_uuid()`, which is built in from 13).

## Option A (recommended): everything on one droplet
One machine runs Postgres, the app (website + API) and Caddy, which handles HTTPS. No Vercel, no Neon, no fixed-IP fees.

What is in the repo for this: `Dockerfile`, `docker-compose.yml`, `Caddyfile`, `.env.example`, `server/index.ts`.

1. Point your domain's DNS **A record** at the droplet's IP address.
2. On the droplet: install Docker, then
   ```
   git clone <your repo> junkjunkies && cd junkjunkies
   cp .env.example .env     # fill in DOMAIN and a long random DB_PASSWORD, plus keys when you have them
   docker compose up -d --build
   ```
3. The first start creates the database and applies `db/schema.sql`. Open `https://your-domain`.
4. Firewall: allow only ports 22, 80 and 443 (for example `ufw allow 22 && ufw allow 80 && ufw allow 443 && ufw enable`).
   The database has no published port, so it is not reachable from the internet.
5. Backups: schedule `docker compose exec -T db pg_dump -U junkjunkies junkjunkies | gzip > backup-$(date +%F).sql.gz`
   from cron and copy the file off the server. DigitalOcean droplet backups are a second layer.

Finished auctions are closed once a minute by the server itself. No cron service is needed.

## Option B: keep the website on Vercel, run only the API + database on the droplet
Add a rewrite to `vercel.json` (Vercel documents rewrites to external origins:
https://vercel.com/docs/routing/rewrites):
```json
{ "source": "/api/:path*", "destination": "https://api.your-domain.com/api/:path*" }
```
and run the same compose file on the droplet with `api.your-domain.com` as `DOMAIN`.
Do not point Vercel Functions straight at a database on the droplet: Vercel's outgoing IP addresses change, and
Vercel's fixed-IP feature is a paid add-on (a search of Vercel's docs showed about $100/month per project; check the
current price before relying on that number).

## Managed database instead of a database on the droplet
DigitalOcean Managed PostgreSQL works with this app: set `DATABASE_URL` to its connection string and `DATABASE_SSL=1`
(add `DATABASE_SSL_VERIFY=0` only if you cannot install its CA certificate), then run `npm run db:apply` once.
Add the droplet as a trusted source on the database. Entry price was reported at about $15/month in one 2026 review
that disagreed with other sources, so check DigitalOcean's pricing page.

## Things to know
- **Sign-in is still needed.** The API only trusts signed tokens from a sign-in provider you configure
  (`AUTH_JWKS_URL`, `AUTH_ISSUER`, `AUTH_AUDIENCE`). Any provider that publishes a JWKS works. Until then, anything that
  needs an account returns 401/501 by design.
- **Changing an existing database needs a migration.** `db/schema.sql` uses `create table if not exists`, so it creates
  everything on a new database but does not add columns to tables that already exist. Before real users arrive, new
  columns are free (start from a new database). After that, every schema change needs a written migration.
- **Run the server on localhost behind Caddy.** The support chat's rate limit trusts the `x-forwarded-for` header that
  the proxy sets. Do not expose port 3000 to the internet.
- **Untested here:** the server, the Postgres driver, the schema script and the production build were tested against a
  real Postgres connection and the built site. The Docker images and compose file could not be built in the environment
  where this was written (no Docker daemon), so expect to fix a small issue or two on the first run and send me the output.
- **Plain commands without Docker:** `npm ci && npm run build && npm run build:server`, set `DATABASE_URL`, run
  `npm run db:apply`, then `npm start` (listens on `127.0.0.1:3000`; set `PORT` and `HOST` to change).
