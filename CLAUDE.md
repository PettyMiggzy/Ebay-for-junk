# Junk Junkies: rules for Claude

## Hard rule: never assume, never guess. Look it up.
- If you do not know something, research it (web search, official docs, the code, the database). Do not fill the gap with a plausible guess.
- This applies to prices, fees, laws, vendor limits, API behavior, model names, anything a user or customer will rely on.
- Write the source next to the number in a code comment or doc. If a value is derived (for example "two full loads"), say so.
- If research still does not answer it, stop and tell the owner what is missing. They will find it. Do not ship a guess.
- Never state a guess to the owner as fact. Say "I could not confirm this".

## Owner's standing rules
- No stock images, ever, and never draw art yourself. All art and video are generated: the Venice API for pictures and video, and the Meshy API (3D models) since the owner approved it in October 2026. Cropping, resizing or placing generated art is fine.
- Do not spend Venice or Meshy credits without asking first. If credits or a tool fail, tell the owner instead of working around it. API keys are never written into the repo or docs.
- Double-check your work before saying it is done, on a phone-size screen too. Autoplay and animations have failed on the owner's phone before.
- The support chatbot must never reveal what vendor or model powers it, and must say it is an AI. Keep it declining yes/no questions about what powers it.
- Never commit secrets. Keys live in Vercel environment variables.
- Do not create a pull request unless asked. Do not buy domains or take paid actions without the owner's explicit yes.
- Login is not required in the preview until the dev (Aaron) has approved it. Neon, auth, Stripe and Twilio come after that.
- Demo data is behind `VITE_DEMO` (src/lib/demo.ts). Do not remove it until the owner says so. The data is saved in /demo-data.

## Project facts
- Brand: neon green (#39FF14), white, black, graffiti "Junk Junkies". Serves the USA and Canada.
- Reverse auction: customer sets a Get It Now ceiling, haulers bid down by at least 2% (minimum $5). When the auction ends the customer chooses (window = a quarter of the auction length, 30 minutes to 24 hours); if they do not, the lowest bid wins. The hired price is locked unless the customer accepts one price-change request. Only Crew works outside its home state or province.
- Prices the app suggests are in src/lib/data.ts with their sources. Fix them there, not in the UI.
- Verify with `npm run verify` (typecheck, tests, API route load check) and `npm run build` before pushing. Use `.js` extensions on relative imports in /api.

- Hosting: Vercel (demo) now; the owner is considering their own DigitalOcean server. `docs/SELF-HOSTING.md` covers it. Plain Postgres works (driver chosen in api/_lib/db.ts), so Neon is optional.

- Launch plan (owner's decision): open to the USA and Canada from day one, free for haulers (Founding Hauler) with free email alerts, no texts yet, and no early-access wait (nobody pays yet, so a Pro-only first 15 minutes would just leave new jobs unbid). Haulers must sign up by email so they can be warned before paid plans start. Subscriptions turn on later with a published date. Nothing charges money until the owner connects Stripe.

- Competitor facts found so far (October 2026, vendor pages and reviews, re-check before using in an ad): BidForJunk states a flat 22% fee on won jobs; Curb-It haulers keep 80% per a review site; WastePlace charges a fee on win (rate not found); Thumbtack charges per lead. Do not name a company in an ad without re-checking its page that day.
- Before saying a fact is unconfirmed, search this conversation's earlier research first (the transcript file) as well as the web.

## Audit habit
- When you add a rule, add a test in tests/redteam.test.ts that tries to break it (bad numbers, wrong user, wrong time, races, injection, spam). The owner asked for audits that try to hack the system.
