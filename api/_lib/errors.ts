export class ApiError extends Error {
  constructor(public status: number, public code: string, message?: string) {
    super(message ?? code)
  }
}

// Short codes raised by the SQL functions in db/schema.sql -> HTTP status and a human message.
const DB_ERRORS: Record<string, [number, string]> = {
  auction_closed: [409, 'This auction has ended.'],
  own_listing: [403, 'You cannot bid on your own listing.'],
  subscription_required: [402, 'A paid plan is required to bid.'],
  early_access: [403, 'Early access: Pro and Crew members bid first.'],
  home_city_required: [400, 'Set your home city first.'],
  outside_radius: [403, 'This job is outside your service radius.'],
  listing_not_found: [404, 'Listing not found.'],
  account_not_found: [404, 'Account not found.'],
  outside_state: [403, 'Only Crew members can work outside their home state or province.'],
  invalid_credentials: [401, 'Wrong email or password.'],
  throttled: [429, 'Too many attempts. Wait 15 minutes and try again.'],
  weak_password: [400, 'Pick a stronger password (10 or more characters).'],
  terms_required: [400, 'Agree to the Terms of Service and Privacy Policy to continue.'],
  no_password: [400, 'This account signs in through another provider.'],
  cross_site: [403, 'That request came from another site, so it was blocked.'],
  phone_required: [400, 'Add your phone number first. It is shared only with the other side after a job is awarded.'],
  suspended: [403, 'This account is suspended after repeated no-shows or late cancels. Contact support.'],
  blocked_from_job: [403, 'You dropped this job, so you cannot bid on it again.'],
  no_contact_yet: [409, 'Contact details appear once a job is hired.'],
  not_party: [403, 'Only the customer and the hired hauler can see that.'],
  bad_rating: [400, 'Rating must be 1 to 5.'],
  not_hired: [409, 'This job is not in the hired state for you.'],
  too_early: [409, 'You can report a no-show only after the pickup day has passed (48 hours after hiring if any day was chosen).'],
  note_required: [400, 'Explain what changed, in at least 10 characters.'],
  bad_adjustment: [400, 'A price change must be at least $5 more and at most double the hired price.'],
  adjustment_used: [409, 'A price change was already asked for on this job.'],
  adjustment_not_found: [404, 'There is no price change waiting for an answer.'],
  listing_hidden: [409, 'This listing was taken down.'],
  bad_reason: [400, 'Pick a reason for the report.'],
  too_many_reports: [429, 'You have sent a lot of reports today. Try again tomorrow.'],
  already_low: [409, 'You already have the lowest bid.'],
  too_many_offers: [409, 'This job already has the maximum number of offers.'],
  offer_unavailable: [409, 'Offers are only possible while a job has no bids.'],
  offer_not_higher: [400, 'An offer must be at least $5 above the Get It Now price. At or under it, just bid.'],
  offer_too_high: [400, 'That offer is more than 3 times the asking price.'],
  offer_declined: [409, 'The customer declined that offer. Offer a higher amount.'],
  offer_not_found: [404, 'Offer not found or already answered.'],
  price_locked: [409, 'You cannot change the price after a bid has come in.'],
  price_not_higher: [400, 'The new price must be at least $5 higher.'],
  price_too_high: [400, 'The new price cannot be more than 5 times the old one.'],
  bid_too_close: [409, 'Your bid must beat the current low by at least 2% (minimum $5).'],
  bid_not_lower: [409, 'Your bid must be lower than the current low bid.'],
  below_floor: [409, 'That bid is below the lowest allowed amount for this job.'],
  buy_now_unavailable: [409, 'Get It Now is no longer available because bidding has started.'],
  not_owner: [403, 'Only the listing owner can do that.'],
  bid_not_found: [404, 'Bid not found.'],
  bad_duration: [400, 'Auction length must be between 2 and 72 hours.'],
  price_too_low: [400, 'The minimum Get It Now price is $50. Nobody hauls for less.'],
  too_many_listings: [429, 'You have too many open jobs. Wait for some to finish or cancel one with no bids.'],
  bad_pickup: [400, 'Pick a pickup day from yesterday to 30 days from now.'],
  auction_too_long: [400, 'The auction must finish by the end of your pickup day. Pick a shorter auction or a later day.'],
  bad_auto: [400, 'Auto-hire must be at or under your Get It Now price and not below the lowest allowed bid.'],
  listing_has_bids: [409, 'Haulers have already bid, so this job cannot be cancelled. You can accept a bid or let it end.'],
  photo_required: [400, 'Add at least one photo.'],
  unknown_city: [400, 'Unknown city.'],
  channel_not_in_plan: [403, 'That alert channel is not included in your plan.'],
  bad_email: [400, 'Enter a valid email address.'],
  bad_phone: [400, 'Enter a valid mobile number.'],
  email_in_use: [409, 'That email already belongs to another account.'],
  bad_role: [400, 'Choose a valid account type.'],
  bad_name: [400, 'Name must be 2 to 60 characters.'],
  too_many_searches: [409, 'You can save up to 10 searches.'],
  bad_email_claim: [401, 'Your sign-in is missing a valid email address.'],
  consent_text_required: [400, 'Consent wording is required to opt in.'],
}

export function fromDbError(e: unknown): ApiError | null {
  const msg = (e as { message?: string })?.message ?? ''
  const hit = DB_ERRORS[msg]
  return hit ? new ApiError(hit[0], msg, hit[1]) : null
}
