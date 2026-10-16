# Run Junk Junkies on your own server (DigitalOcean or anywhere)

You do not need Neon. The database is plain Postgres. The app has two database drivers: Neon's (used automatically for
`neon.tech` addresses) and standard Postgres over TCP (used for everything else). Postgres 13 or newer is required
(the schema uses `gen_random_uuid()`, which is built in from 13).

## Quick start on a fresh Ubuntu droplet (22.04, 24.04 or 26.04)
The repository is private, so the server needs a read-only "deploy key" to download it.
1. On the server: `ssh-keygen -t ed25519 -N "" -C "junkjunkies-deploy" -f ~/.ssh/jj_deploy && cat ~/.ssh/jj_deploy.pub`
2. On GitHub: the repository, Settings, Deploy keys, Add deploy key. Paste the line from step 1. Leave "Allow write access" unchecked
   (steps per https://docs.github.com/en/authentication/connecting-to-github-with-ssh/managing-deploy-keys).
3. On the server:
   ```
   apt-get update && apt-get install -y git
   export GIT_SSH_COMMAND="ssh -i $HOME/.ssh/jj_deploy -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new"
   git clone git@github.com:PettyMiggzy/Ebay-for-junk.git /opt/junkjunkies
   cd /opt/junkjunkies && git config core.sshCommand "$GIT_SSH_COMMAND"
   bash deploy/setup.sh
   ```
   `deploy/setup.sh` installs Docker (following Docker's official Ubuntu steps), adds swap on a small server, writes `.env`
   with random secrets, builds, starts, and prints the address. Add a domain later with `DOMAIN=example.com bash deploy/setup.sh`.
4. Update later: `cd /opt/junkjunkies && bash deploy/update.sh` (backs up, pulls, rebuilds, applies database changes, checks the site).
   A plain `docker compose up -d --build` does NOT change an existing database: the schema file only runs when the database is first created.
4b. Set `SUPPORT_EMAIL=` in `.env` to the inbox you read: it receives a short email whenever someone reports a job or a hauler or dumpster page (the stores expect reports to be acted on quickly), and the support chat offers it to people. Then `docker compose up -d`.
5. Backups: `deploy/setup.sh` and `deploy/update.sh` schedule a nightly backup (3:17 am, `/etc/cron.d/junkjunkies-backup`) of the database and the uploaded
   photos into `/opt/junkjunkies-backups`, 14 days kept. Run one by hand with `bash deploy/backup.sh`. Copy the folder off the server too (DigitalOcean droplet
   backups, or `scp` the newest files to your computer): a backup on the same server is lost with the server.
   **Also keep a copy of `/opt/junkjunkies/.env` somewhere safe** (password manager or your computer): it holds `DB_PASSWORD` and your keys, and the backups do not contain it.
6. Restore (new server or a broken one): run `bash deploy/setup.sh` once, copy your old `.env` over the new one, then
   `bash deploy/restore.sh /opt/junkjunkies-backups/db-<date>.sql.gz /opt/junkjunkies-backups/uploads-<date>.tar.gz` and type RESTORE when asked.
   Do not restore with a plain `gunzip | psql` on top of a fresh database: it fails halfway and quietly keeps the wrong settings (and a new unsubscribe secret, which breaks the unsubscribe links in emails you already sent).

## If the server already runs nginx (ports 80 and 443 are taken)
Caddy cannot start, so turn it off and let nginx pass the domain to the app:
1. `docker-compose.override.yml` next to `docker-compose.yml`:
   ```
   services:
     app:
       ports:
         - "127.0.0.1:3010:3000"
     caddy:
       profiles: ["unused"]
   ```
   then `docker compose rm -sf caddy && docker compose up -d`.
2. An nginx site for the domain that proxies to `http://127.0.0.1:3010` with `proxy_set_header Host $host;`,
   `proxy_set_header X-Forwarded-For $remote_addr;` (replace, never append: the app trusts the first address),
   `proxy_set_header X-Forwarded-Proto $scheme;` and `client_max_body_size 2m;`. Check with `nginx -t`, then `systemctl reload nginx`.
3. HTTPS: `certbot --nginx -d your-domain` (the DNS A record must already point at the server).
4. If `deploy/setup.sh` stopped early because Caddy could not start, run `docker compose exec app node scripts/launch.mjs on`
   yourself: that last step is what switches the free launch on.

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
3. The first start creates the database and applies `db/schema.sql`. Then load the full city list (about 3,900 US and Canadian cities) and any later database changes: `docker compose exec app node scripts/apply-schema.mjs`. (`deploy/setup.sh` and `deploy/update.sh` do this for you.) Turn the free launch on, otherwise haulers cannot bid: `docker compose exec app node scripts/launch.mjs on 2026-12-01` (use your own date for when paid plans may start; `deploy/setup.sh` does this on a fresh install). Open `https://your-domain`.
   Use only letters and digits in `DB_PASSWORD` (symbols like `@` or `/` break the connection address).
4. Firewall: allow only ports 22, 80 and 443 (for example `ufw allow 22 && ufw allow 80 && ufw allow 443 && ufw enable`).
   The database has no published port, so it is not reachable from the internet.
5. Backups: schedule `docker compose exec -T db pg_dump -U junkjunkies junkjunkies | gzip > backup-$(date +%F).sql.gz`
   from cron and copy the file off the server. DigitalOcean droplet backups are a second layer.

Finished auctions are closed once a minute by the server itself. No cron service is needed.

## Email (confirmations, password resets, job alerts)
DigitalOcean blocks outgoing mail on ports 25, 465 and 587 from droplets
(https://docs.digitalocean.com/support/why-is-smtp-blocked/, last verified July 2026), so use a mail service on another port.
Brevo's own docs list 587 and 2525 for plain SMTP and say 2525 is the usual fallback when 587 is blocked
(https://help.brevo.com/hc/en-us/articles/10905415650322); its free plan is described as 300 emails a day (check its pricing page).
1. Make a Brevo account, add the sending domain, and add the DNS records it shows (SPF, DKIM) at your domain host. Also add a DMARC record
   (`_dmarc` TXT `v=DMARC1; p=none`). Create an **SMTP key** (not an API key).
2. In `/opt/junkjunkies/.env` set: `SMTP_HOST=smtp-relay.brevo.com`, `SMTP_PORT=2525`, `SMTP_USER=` (the login Brevo shows),
   `SMTP_PASS=` (the SMTP key), `MAIL_FROM="Junk Junkies <alerts@your-domain>"`, `MAIL_FOOTER_ADDRESS=` (your mailing address; alert emails must carry one).
3. `docker compose up -d`, then `docker compose logs --tail 20 app` should say `email sending is on`. That line only means the settings were read, not that they work: sign up with your own email address and check the confirm-your-email message arrives within a minute. If it does not, run `docker compose logs --tail 50 app | grep failed` (it names the reason, for example a wrong mail password) and `docker compose exec app node scripts/report.mjs` (the Account emails section counts failures). Until it works, new people cannot post or bid.
4. From then on, new accounts must confirm their email before posting or bidding. Accounts made before this was on see a banner with "Send it again".
Free option, Resend (https://resend.com/docs/send-with-smtp): `SMTP_HOST=smtp.resend.com`, `SMTP_PORT=2587`, `SMTP_USER=resend`, `SMTP_PASS=` your Resend API key, and
`MAIL_FROM` on a domain you verified in Resend (it gives you DNS records to add). Resend's SMTP ports include 2465 and 2587, which are not on DigitalOcean's blocked list.
Its free plan is reported as 3,000 emails a month and 100 a day (third-party comparison articles; check resend.com/pricing). Job alerts count toward that, so set `MAIL_DAILY_LIMIT` in `.env` to your plan's daily number (for example 100): new-job alerts then stop at 70% of it and other alerts at 90%, which keeps room for sign-up confirmation and password-reset emails.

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
- **Sign-in.** The server has its own email + password sign-in (`/api/auth/signup`, `login`, `logout`, `status`, `password`),
  with hashed passwords, cookie sessions, throttling and cross-site protection. An outside provider (`AUTH_JWKS_URL`,
  `AUTH_ISSUER`, `AUTH_AUDIENCE`) also still works. Confirming an email address and resetting a forgotten
  password work once SMTP is set up (they send email). **The website talks to these endpoints when it is built with `VITE_REMOTE=1`** (the setup script sets it): real
  sign-up, jobs, bids, hiring, contact numbers, ratings, photo upload (stored in the `uploads` volume) and haulers list. Sample data is always
  off in that mode. Still local-only in that mode: dumpster partner pages and quote requests, crew members, and saved haulers.
- **Changing an existing database.** `db/schema.sql` is safe to re-run: it creates what is missing and adds new columns
  with `add column if not exists`. Anything it cannot do by itself (renaming or dropping a column, changing a type,
  fixing data) goes in `db/migrations/NNNN_what_it_does.sql`. `npm run db:apply` runs the schema, then every migration that
  has not run yet, each in its own transaction (a broken one is rolled back and stops the rest). Write migrations so they
  are also safe on a brand-new database, and update `schema.sql` to the new shape in the same change.
- **Run the server on localhost behind Caddy.** The support chat's rate limit trusts the `x-forwarded-for` header that
  the proxy sets. Do not expose port 3000 to the internet.
- **Untested here:** the server, the Postgres driver, the schema script and the production build were tested against a
  real Postgres connection and the built site. The Docker images and compose file could not be built in the environment
  where this was written (no Docker daemon), so expect to fix a small issue or two on the first run and send me the output.
- **Plain commands without Docker:** `npm ci && npm run build && npm run build:server`, set `DATABASE_URL`, run
  `npm run db:apply`, then `npm start` (listens on `127.0.0.1:3000`; set `PORT` and `HOST` to change).

## Free launch, email and your daily numbers
- **Free launch** is on by default after `deploy/setup.sh`: every hauler can bid for free (25 mile radius, like the Hauler plan)
  and email alerts are free. Text alerts stay a paid feature, and there is no early-access wait while launch is free. Nothing in this app charges money yet
  (Stripe is not connected).
  - Set the day paid plans begin: `docker compose exec app node scripts/launch.mjs on 2026-12-01`, and put the same date in
    `VITE_SUBSCRIPTIONS_START` in `.env`, then `docker compose up -d --build` so the website shows it.
  - Turn it off when subscriptions start: `docker compose exec app node scripts/launch.mjs off` and set `VITE_LAUNCH_FREE=` in `.env`.
- **Email.** Fill in `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS` and `MAIL_FROM` in `.env` with any email account that offers SMTP,
  then `docker compose up -d`. Until then, alerts wait in a queue and nothing is sent. The server sends queued mail every 15 seconds,
  retries failures three times, and never emails an address whose alerts were switched off.
  `MAIL_FOOTER_ADDRESS` puts your mailing address at the bottom of emails. Alert emails are sent only to people who ticked the unticked consent box, and every one carries the postal address,
  the website address and a one-tap unsubscribe link (CAN-SPAM in the US; CASL in Canada asks for express consent, the sender's
  mailing address plus a phone, email or web address, and an unsubscribe that works within 10 business days; per laws-lois.justice.gc.ca,
  Act E-1.6 s.6, s.10, s.11 and regulation SOR/2012-36). Factual notices about an account (like "paid plans start on <date>") are treated differently from promotions,
  but I could not confirm the exact exemption wording, so ask a Canadian lawyer before sending anything promotional. `scripts/export-emails.mjs` lists every non-deleted account regardless of consent: use it for account notices only, never for promotions.
- **Who signed up and where jobs are waiting:** `docker compose exec app node scripts/report.mjs` shows sign-ups with phone
  numbers, haulers and open jobs by state or province, and jobs with no bids after 24 hours, so you can phone the right
  people. `docker compose exec app node scripts/export-emails.mjs --role hauler > haulers.csv` gives you the list for the
  "paid plans start on ..." announcement.

## Moderation
Reported listings: `docker compose exec app node scripts/moderate.mjs list` shows them, `hide <listing-id> [why]` takes one down,
`restore <listing-id>` puts it back, `dismiss <listing-id>` closes the reports. A listing with three reports (prohibited or scam,
from accounts at least a day old) hides itself until you review it. Keep checking this list; the platform has no staff review step yet.
Disputed no-show strikes: when a customer says a hauler's "customer was not there" report is wrong, you get an email. `moderate.mjs disputes` lists them, `clear-strike <job-id>` takes the strike back from the customer, `uphold <job-id>` closes the dispute and leaves the strike.

Password help without email: `docker compose exec app node scripts/reset-link.mjs someone@example.com` prints a one-time reset link (60 minutes) for you to send to them yourself. Check it is really them first.

Email confirmation turns on by itself once SMTP is set up (`SMTP_HOST`, `MAIL_FROM`, `SITE_URL`): new accounts must click the link in their email before posting or bidding. With no SMTP it stays off, because nobody could confirm.

Verified badge: after you have looked at a hauler's license and insurance papers, run `docker compose exec app node scripts/verify-hauler.mjs on <email>` (`off <email>` removes it, `list` shows everyone). Nothing on the website can give a hauler this badge.

## Paid plans with Square (built, switched off)

The code for paid plans is in the site, but nobody can pay until you switch it on. Plans keep unlocking free during the free launch. Stripe was built first and is left dormant (its code, products and webhook still exist); the setting `billing_provider` chooses which one the site uses and is `square`.

How it works: the card form on the Pricing page is Square's own (Web Payments SDK), so card numbers never reach our server. The server creates the Square customer (tagged with our account id), saves the card on file and creates the subscription; Square charges monthly. Cancelling lets the plan run to the end of the paid month. All US dollars (the Square seller account is US).

Plans are found by NAME in the Square catalog (Catalog, Subscription plan variations), so no ids go in settings. The four names must exist exactly:
`Junk Junkies Hauler monthly` $9.99, `Junk Junkies Pro monthly` $19.99, `Junk Junkies Crew monthly` $39.99, `Junk Junkies Dumpster partner monthly` $99.99.

To turn it on later:
1. In the Square Developer dashboard (developer.squareup.com/apps) create an application. Copy its **Application ID** and its **production Access Token**.
2. The seller location id is in the Square dashboard (Account, Business, Locations).
3. Add a webhook subscription for `https://junkjunkiesmarket.online/api/billing/webhook` with events `subscription.created` and `subscription.updated`; copy its **Signature key**.
4. Put these in `/opt/junkjunkies/.env` (never in the code or in chat): `SQUARE_ACCESS_TOKEN`, `SQUARE_APPLICATION_ID`, `SQUARE_LOCATION_ID`, `SQUARE_WEBHOOK_SIGNATURE_KEY`. Optional: `SQUARE_WEBHOOK_URL` if the registered address differs, `SQUARE_ENV=sandbox` for testing. Then `docker compose up -d`.
5. Try it first in Square's sandbox (SQUARE_ENV=sandbox with sandbox credentials and a sandbox location) with Square's test card numbers.
6. Announce the start date by email first, then: `docker compose exec app node scripts/launch.mjs off` (ends the free launch) and `docker compose exec app node scripts/billing.mjs on` (opens checkout). It refuses to open if the Square settings are missing.
7. To close it again: `docker compose exec app node scripts/billing.mjs off`. People who already pay keep their plan.

Still open before step 6: sales tax (ask an accountant), refunds (7 days, done by hand in the Square dashboard), and whether Canadian cards work on a US Square account (not confirmed).
