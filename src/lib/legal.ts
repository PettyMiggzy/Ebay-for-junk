export const LEGAL_VERSION = 'v4-2026-10'
// api/_lib/service.ts (CONSENT_VERSION) and api/_lib/localauth.ts must carry the same value. tests/legal.test.ts checks it.

// Bracketed fields are placeholders the business must fill in before launch.
/** The company behind the site (the legal name on the IRS letter) and the name customers see. */
export const LEGAL_NAME = 'Junk Junkies Marketplace LLC'
export const BRAND_NAME = 'Junk Junkies'
export const FACEBOOK = 'https://www.facebook.com/junkjunkiesmarket'
/**
 * The public contact email is NOT written in the code: it is the SUPPORT_EMAIL the owner sets on the server, delivered by /api/config.
 * Until it arrives (or if none is set) the pages say to use the Help button instead of showing an address.
 */
export const CONTACT = { email: '', address: '6516 Tampa Lane, Indianapolis, IN 46241', state: 'Indiana' }
export const setContactEmail = (e: unknown) => { if (typeof e === 'string' && /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(e) && e.length <= 120) CONTACT.email = e }

export const SMS_CONSENT =
  'I agree to receive recurring automated text messages from Junk Junkies at the mobile number above, such as new-job alerts, outbid notices and win notifications. Consent is not a condition of purchase or of using Junk Junkies. Message frequency varies. Message and data rates may apply. Reply STOP to cancel at any time, or HELP for help.'

export const SMS_FINE_PRINT = 'Mobile information is not shared with third parties or affiliates for marketing or promotional purposes.'

export const EMAIL_CONSENT =
  'I agree to receive email alerts from Junk Junkies Marketplace LLC, doing business as Junk Junkies (6516 Tampa Lane, Indianapolis, IN 46241, junkjunkiesmarket.online) about new jobs and my bids. I can unsubscribe at any time with the link in any email or in my account settings.'

export const DISCLAIMER =
  'Junk Junkies only connects people who need things hauled with independent haulers. We do not verify licenses, insurance, identity or background, and we do not employ, supervise or guarantee any hauler. It is up to you to confirm credentials and agree on price and details before work starts.'

export const DUMPSTER_DISCLAIMER =
  'Dumpster rental companies are independent businesses. Junk Junkies does not verify their licenses, permits or insurance and is not a party to any rental. Rental terms, prices, delivery and placement permits are between you and the company.'

/** Owner's Upside referral link (copied from the Oversize-Escort-Hub repo, app/pricing/page.tsx). Using it may earn Junk Junkies a referral reward from Upside. */
export const UPSIDE_URL = 'https://upside.app.link/9WR232'
