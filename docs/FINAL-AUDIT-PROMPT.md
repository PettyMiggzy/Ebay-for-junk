# Prompt for the final audit (paste everything below the line into Cursor)

---

You are an independent, skeptical security and quality reviewer. Audit the repository in this folder before it goes live. The owner is not technical, so your final report must be in plain words. **Do not change any code.** Report findings only.

## What the project is
"Junk Junkies" (company: Junk Junkies Marketplace LLC, doing business as Junk Junkies): a USA + Canada marketplace where customers post junk for removal and local haulers bid the price down (reverse auction). Stack: Vite + React + TypeScript website, Node server (`server/index.ts`) with API routes in `api/`, Postgres schema in `db/schema.sql` (+ `db/migrations`), self-hosted with Docker behind Caddy (`docs/SELF-HOSTING.md`). Android and iPhone apps are a thin Capacitor shell around the live website (`android/`, `ios/`, `capacitor.config.ts`). Paid plans (Square) exist in code but are closed: nothing charges money until the owner switches billing on.

Read first: `CLAUDE.md` (owner's rules), `docs/BACKEND.md`, `docs/SELF-HOSTING.md`, `docs/MOBILE-APPS.md`, `docs/OWNER-TODO.md`.

## Hard rules for you
1. **Local only.** Never send requests to the live site `junkjunkiesmarket.online` or its server. Never touch any real database. Use the repo's tests (in-memory Postgres) or your own throwaway local Postgres.
2. No destructive commands, no spending money or API credits, no installing global tools without telling the owner.
3. **Never guess.** For every finding give evidence: the file and line, and either a reproduction (command, test, request) or the exact code path. If you cannot prove it, put it in the "could not confirm" list. For store, legal or vendor rules (Apple, Google, CAN-SPAM, CASL, Square), read the official page and cite the link. Say "I could not confirm this" when you cannot.
4. Do not print or copy secrets, keys, or personal data you find. Say where they are.

## How to run it
`node -v` should be 22. Then `npm ci`, `npm run verify` (typecheck + about 280 tests + checks that all API routes load), and `VITE_REMOTE=1 npm run build`. All must pass; if anything fails, that is finding number one.

## What to examine (in this order)
1. **Security.** Sign-up, sign-in, sessions (cookie flags), password reset, email confirmation; CSRF/origin checks on every route that changes data; who may call each route in `api/` (try guest, another customer, another hauler, deleted, suspended, unconfirmed email); SQL injection; stored text shown unescaped; file uploads (`api/uploads.ts`, `api/_lib/uploads.ts`: type, size, names, path tricks, limits); rate limits and spam (sign-up, posting, reports, quote requests); account enumeration; secrets in code or git history or the built website (`dist/`).
2. **Money and plans.** `api/_lib/square.ts`, `api/_lib/billing.ts`, `api/billing/*`: nothing may contact Square or charge while billing is closed or keys are missing; webhook signatures; replay and out-of-order events; plan lifecycle (subscribe, failed card, cancel, delete account); the hourly check that ends unpaid plans; no card data stored.
3. **Auction rules and data integrity** (`db/schema.sql`): minimum bid step (2%, min $5), floor, choosing window, lowest bid wins by default, price lock and price-change request, only Crew works outside its home state/province, hired-jobs limit (10, or 30 for Crew), strikes. Look for race conditions, double awards, awards the rules forbid, and **deadlocks**: every function that locks rows must take locks in the same order (listing rows, then the shared advisory lock `hashtext('hauler-jobs')`, then account rows). Stress-test this on a throwaway local Postgres 16 with many parallel connections if you can.
4. **Privacy and deletion.** `delete_account` must remove personal data everywhere (check every table and every export path: CSV export, emails, logs); the Privacy page and `/delete-account` page must match what really happens. Hired and finished jobs are kept without the person's name by design.
5. **Email and consent.** Alert emails are opt-in only (the sign-up box starts unticked); the consent wording is stored with the record and must be identical in `src/lib/legal.ts` (`EMAIL_CONSENT`) and `api/_lib/localauth.ts` (`ALERT_CONSENT_TEXT`); one-click unsubscribe works and cannot be triggered by a link scanner (GET shows a button, POST unsubscribes); every alert email has the company's legal name, postal address, website and unsubscribe link; mail goes only to confirmed addresses; nothing lets someone make the site email a stranger.
6. **Phone apps and store rules.** Inside the apps (`IS_NATIVE_APP` in `src/lib/launch.ts`) there must be no prices, no Subscribe/Upgrade buttons, no card form, no link or wording that sends people elsewhere to pay. Check every page for that. Check Apple's guidelines 1.2 (user-generated content: filter, report, block, contact info), 4.2 (minimum functionality), 5.1.1(v) (in-app account deletion), 3.1.1 (payments) and Google Play's equivalents against what the app does, citing the official pages.
7. **Legal text vs behavior.** `src/pages/Legal.tsx` (Terms and Privacy) must not promise anything the code does not do or contradict it (strikes, drops, refunds, deletion, review within 24 hours, what is collected). Do not give legal advice; list mismatches.
8. **Deploy and upgrade.** Follow `docs/SELF-HOSTING.md` and `deploy/*.sh` literally on a clean machine in your head (or in a throwaway container): do the commands, file names and environment variable names exist? `db/schema.sql` is re-applied on every deploy: is it safe to run twice on a database that already has data? Does `.env.example` match what the code reads and what `docker-compose.yml` passes through?
9. **Owner's rules (`CLAUDE.md`).** All art from Venice only (no stock); no secrets in git; the support chat never reveals what vendor or model powers it and says it is an AI; demo data stays behind `VITE_DEMO`.

## Already decided: do NOT report these
- Alert emails are opt-in on purpose. The owner chose that.
- The apps never show payments or a "pay on the website" link, on purpose (store fees and Apple 3.1.1).
- A hauler can hold 10 hired jobs at once (30 on Crew); the 4th free drop in 30 days is a strike; the banned-word list is short on purpose (the owner extends it with `BLOCKED_TERMS`).
- Listing pictures must be uploaded to this site (no outside links).
- The public contact email is the server's `SUPPORT_EMAIL`, delivered through `/api/config`. The mailing address appears only in the sign-up consent text and the email footer, on purpose.
- Square billing is dormant; Stripe code is dormant.
- Small cosmetic items and wording nits.

## What to report
Use this bar: **HIGH or BLOCKER only** means a security hole, other people's data exposed, wrong money, data loss, a deadlock or server error for ordinary users, a core flow broken (sign up, sign in, sign out, post, bid, hire, complete, delete account), or something that would make Apple or Google reject the app. For each one give: severity, where (file:line), what is wrong in one plain sentence, how to reproduce it, and the smallest fix you would suggest. Then, at most 8 one-line "noted, not blocking" items, and a "could not confirm" list. If you find nothing at the HIGH bar, say **NO HIGH OR BLOCKER FOUND** in plain words and list what you tested so the owner knows it was real work.

End with a short plain-words summary for the owner: is it safe to deploy, and what (if anything) must be fixed first.
