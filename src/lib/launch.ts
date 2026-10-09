/**
 * Free launch. While VITE_LAUNCH_FREE=1 every hauler bids for free, like the Hauler plan, and email alerts are free.
 * VITE_SUBSCRIPTIONS_START (like 2026-12-01) is the day paid plans begin. It is shown to haulers so they are warned ahead of time.
 * The server has the matching switch in the database: npm run launch:free -- on 2026-12-01 (see scripts/launch.mjs).
 */
export const LAUNCH_FREE = import.meta.env?.VITE_LAUNCH_FREE === '1'
export const SUBS_START: string = import.meta.env?.VITE_SUBSCRIPTIONS_START ?? ''

export const subsStartLabel = () => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(SUBS_START)) return 'a date we will announce by email first'
  return new Date(SUBS_START + 'T12:00:00').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
}
