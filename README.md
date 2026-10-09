# Junk Junkies

Junk-pickup auction marketplace for the USA and Canada. Customers post junk with photos and a **Get It Now** price; haulers bid it down; when the timer ends the customer picks from the lowest bids (the lowest bid wins if they do not).

## Run
```
npm install
npm run dev      # local
npm run build    # tsc + vite build -> dist/
```
Deploys on Vercel as a Vite SPA (`vercel.json` rewrites all routes to `index.html`).

## What works today (demo mode)
All state is local to the browser (`localStorage`) and competing haulers are simulated.
- Browse with city, radius, category, sort and search; live countdowns
- Job detail: reverse-auction bidding with validation, Get It Now, bid history
- Post a job with photo upload, customer bid view and Accept
- Tier gating: Lookie-Loo (free), Hauler $9.99, Pro $19.99, Crew $39.99
  - Pro: early access, bigger radius, live alerts, coverage map, weekly report
  - Crew: roster, dispatch calendar, bids-shown-first, leaderboard, job notes
- Pricing page, account page with alert settings

## Back end
See `docs/BACKEND.md`. Schema in `db/schema.sql`, API in `api/`, tests with `npm test` (no external services needed).

## Not built yet (needs your accounts)
- Real auth and database (Neon Postgres)
- Payments for subscriptions on the web (Stripe)
- Text alerts and bid-by-text/phone (Twilio; needs 10DLC or toll-free verification)
- Map tiles use OpenStreetMap for the demo; use a paid provider for production traffic

`brand/` holds the logo, hero art, animations and mockups. API keys never go in this repo.
