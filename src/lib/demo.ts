import { REMOTE } from './api'

/**
 * Demo mode. While true the app shows sample jobs, simulated competing haulers and a busy activity ticker so a
 * preview looks like a launched marketplace. Build with VITE_DEMO=0 (Vercel env var) to turn all of it off:
 * no sample jobs, no fake bids, no sample ticker lines. The sample data itself is saved in /demo-data
 * (regenerate with `npm run demo:export`).
 * It is always off when the site is connected to the server (VITE_REMOTE=1): real sites never show sample data.
 */
export const DEMO = !REMOTE && (import.meta.env?.VITE_DEMO ?? '1') !== '0'

/** Extra ticker lines used only in demo mode. */
export const DEMO_TICKER = [
  'Crew hauler in Phoenix just won a $320 construction cleanout',
  '126 jobs posted in the last 24 hours',
  'Average winning bid is 31% under the asking price',
  'Pro hauler in Atlanta saved a customer $85 on a couch and recliner',
  'New dumpster partner: Mile High Roll-Off, Denver',
  'Toronto estate cleanout just closed at $410',
  'Houston garage cleanout got 6 bids in 20 minutes',
]
