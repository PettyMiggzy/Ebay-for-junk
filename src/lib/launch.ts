/**
 * Free launch. While VITE_LAUNCH_FREE=1 every hauler bids for free, like the Hauler plan, and email alerts are free.
 * VITE_SUBSCRIPTIONS_START (like 2026-12-01) is the day paid plans begin. It is shown to haulers so they are warned ahead of time.
 * The server has the matching switch in the database: npm run launch:free -- on 2026-12-01 (see scripts/launch.mjs).
 */
export let LAUNCH_FREE = import.meta.env?.VITE_LAUNCH_FREE === '1'
export let SUBS_START: string = import.meta.env?.VITE_SUBSCRIPTIONS_START ?? ''

/** When the site is connected to the server, the server's launch setting wins over the build-time one (see api/config.ts). */
/** True only when the owner has opened paid plans on the server (scripts/billing.mjs on). */
/** True inside the Android and iPhone apps (Capacitor adds its bridge to the page). */
export const IS_NATIVE_APP = typeof window !== 'undefined' && !!(window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.()
/**
 * Owner's rule: nobody ever pays inside the phone apps. Plans are bought on the website so the app stores take no cut.
 * Inside the apps the Pricing page shows no prices and no buy buttons, and no card form opens anywhere.
 * A "pay on our website" link inside the apps is OFF: Apple allows such links only on its US storefront (per a 2025 US court
 * ruling, under appeal) and I could not confirm Google Play's rule. Turn it on only after checking both stores' current policy.
 */
export const NATIVE_WEB_PAY_LINK = import.meta.env?.VITE_NATIVE_PAY_LINK === '1'
/** Text alerts are not built yet (no messaging provider). Keep false so no one is asked to agree to texts we cannot send. */
export const TEXT_ALERTS_LIVE = false
export let BILLING_OPEN = false
/** Which payment service the server uses: Square (default) or the dormant Stripe setup. */
export let BILLING_PROVIDER: 'square' | 'stripe' = 'square'

export function setLaunch(free: boolean, start: string | null, billing = false, provider: 'square' | 'stripe' = 'square') {
  BILLING_PROVIDER = provider
  LAUNCH_FREE = free
  SUBS_START = start ?? ''
  // the phone apps never show payment screens: the app stores have their own purchase rules, so plans are sold on the website only
  BILLING_OPEN = billing && !IS_NATIVE_APP
}

export const subsStartLabel = () => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(SUBS_START)) return 'a date we will announce by email first'
  return new Date(SUBS_START + 'T12:00:00').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
}
