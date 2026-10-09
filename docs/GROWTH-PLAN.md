# Growth plan (Oct 2026)

Sources are vendor pages, blogs and review sites unless noted. Numbers are
marked **(vendor)** when the seller of the service published them. Re-check
anything before spending money on it. Things I could not confirm are listed
at the bottom.

## 1. Stay free until the marketplace works (recommended)

Why: a two-sided marketplace dies from empty sides, not from missing revenue.
Guidance found: supply first, one side hand-held, one city and one category at
a time, concierge before fancy matching. One consultancy suggests about 1,000
successful transactions before expanding (a suggestion, not a rule).

Trigger to charge, so it is a number and not a feeling. Run
`node scripts/report.mjs` and look at "Marketplace health". Suggested bar
(my judgment, not a researched standard) in the home area for 4 weeks:
- at least 70% of jobs get a bid within 24 hours
- at least 40% of jobs get hired
- at least 50 completed jobs
Then publish a date at least 30 days out (the Founding Hauler plan exists for
this) and email every hauler.

Why per-month plans, not a cut: in the research, commissions leak the most
(both sides take the deal off-site); flat fees reduce that incentive but need
volume. BidForJunk's hauler page states a flat 22% on won jobs (vendor),
Curb-It haulers keep 80% (review site).

## 2. SEO timing (the owner's winter idea holds up)

- Junk removal peaks in spring (Apr-Jun) in most sources; Dec-Feb is slow.
- Local SEO usually shows results in 3-6 months; new domains 6-12 months in
  competitive markets; first indexing 6-10 weeks. Starting now lands in the
  spring peak.
- Do NOT mass-generate city pages. Google treats thin templated pages as
  "scaled content abuse". Each page needs its own facts (that city's bulk
  pickup rules, dump fees, prices from `src/lib/data.ts`). Publish in
  batches of a few cities, starting with Spring/Houston.

## 3. Getting customers and haulers

- Haulers first: phone-call local haulers by area; they bring customers.
- Paid Google search is expensive for this category: vendor CPC $5-$25,
  cost per lead about $50-$130 (vendor); Local Services Ads about $25-$90 per
  lead. Not recommended until a paid plan earns more than a lead costs.
- Dense start: Houston/Spring (Aaron), while the site stays open nationwide.

## 4. Email (near free, but set up right)

- Send from a domain with SPF, DKIM and DMARC (p=none is fine) aligned.
- Keep spam complaints under 0.3% (target 0.1%) per Google guidance
  (secondary sources). Marketing mail needs one-click unsubscribe;
  transactional is narrower. Bulk-sender rules apply above 5,000/day.

## 5. Before charging money (to-do, needs an accountant)

- Texas: SaaS taxed as data processing on 80% of price, 6.25% state plus up
  to 2% local (CPA article). Verify against Texas Rule 3.330.
- Canada: GST/HST small-supplier threshold $30,000 over four quarters.
  Foreign digital sellers need a separate check.

## 6. Later revenue levers (not built)

Annual plans, Crew featured placement, dumpster partner page ($99.99),
recurring commercial accounts.

## Could not confirm

- A reliable count of haulers per market.
- Market size (estimates conflict, $4.5B-$10.7B).
- Average job size (one source $350-$550, another about $241).
- Solo-operator income ($5-15K/month had no source).

## 7. Getting people to use it, and features to add (research, Oct 2026)

All sources below are review sites, vendor blogs or agency pages, so treat them
as direction, not proof. Items marked "my reasoning" are judgment, not sourced.

What customers complain about (ConsumerAffairs, Dropcurb (a competitor),
Forbes, review sites): price changes on site, no-shows and reschedules,
cancellation fees, surcharges missing from the quote, damage, jobs left
incomplete. What they praise: on-time crews, a clear price up front, clean-up.
No formal survey found.
- We already have: price lock (change only if the customer agrees), no-show
  and cancel rules with strikes. These ARE the selling points. Say them on the
  home page and in ads (my reasoning).

Hauler side: lead platforms are described as shared leads at about $15-$85+
(Angi, per a junk-removal blog and a competing lead vendor) and Thumbtack
users on Reddit reportedly paying about 30% of the job, but both are second-
hand and I could not check the original threads. Hauler anecdotes on
Trustpilot call many leads weak. Our pitch: free now, no lead fees, no cut.

Where work comes from: realtors (cleanouts before listing), property managers
(move-outs, called the best recurring source by one operator), estate lawyers
and estate-sale companies, movers, restoration firms. No reliable data on
referral-fee rates or how much revenue commercial accounts bring.

Cold start: narrow area, seed one side by hand, short sign-up, announce early.
Thumbtack scraping providers is claimed on Quora only; do not copy it (my
reasoning: scraping and cold email can break site terms and email law).

Features worth adding, in order (my reasoning from the above):
1. Verified hauler badge: hauler uploads license and insurance papers, owner
   checks them by hand. Trust is the weak spot in this category.
2. One-tap "book the same hauler again" and recurring pickups for landlords.
3. Partner links for realtors and property managers: a link or QR code that
   opens the post form, plus a page of their jobs. Free at first; any referral
   fee waits for Stripe.
4. Before and after photos on completed jobs (also settles disputes).
5. Two-way reviews tied to completed jobs only.
6. Concierge launch: owner or Aaron posts real local jobs and calls haulers.
Not recommended yet: a platform guarantee or damage insurance (it makes us
liable, which the owner does not want; ask a lawyer first).

## 8. Is bidding the right model? (research, Oct 2026)

Short answer: no independent data says bidding is best, or worst. Do not treat
it as settled. Test it with the Marketplace health report.

Found:
- Only 7 of 50 junk companies called (14%) gave a firm price before a visit;
  national franchises 0 (Dropcurb's own audit, and Dropcurb sells instant
  pricing). 1-800-GOT-JUNK says volume must be seen in person.
- No head-to-head data on which quoting style converts better.
- Reverse auctions in construction: a 2004 study warns of a race to the
  lowest bid, cut corners and margins. The low-price pressure is the known
  risk. No study of junk removal or home-service auctions found.
- Competitors already bid: Curb-It (photo, bids, in-app pay, Portland OR plus
  some areas, app listing looks old) and BidForJunk (Canada; says 22% fee on
  wins, 128 haulers and 30 customers served, all self-reported). BidForJunk's
  Windsor and Halifax pages say it is now "BidForJunk Pro", aimed at property
  managers: a possible sign that consumer bidding alone was not enough.
- Instant price: Dropcurb curbside $79 first item; LoadUp area fee $50-$80
  per third parties. No take rates published by either.
- Thumbtack/Angi: moving toward instant book / fixed price for simple
  services, but the reasons are third-party inference, not company statements.

My reasoning (not sourced): instant fixed price suits small single-item jobs;
firm photo quotes suit truckloads; bidding suits mid-size jobs where prices
vary. A hybrid is likeliest. We already have Get It Now (customer's price
ceiling that a hauler can take at once) and customer-picks-winner, which soften
the race to the bottom.

Test plan once real jobs exist: per job size, compare % hired, time to first
bid, hired price vs ceiling, completion and re-book rate. Candidate changes:
an instant-price path for small jobs, and weighting rating over price in the
"best bid" badge.

## 9. Landfills, dumpster companies and "free dump" pages (research, Oct 2026)

Landfill / transfer station data:
- No free API found that has both locations and tipping fees.
- EPA Facility Registry System: free state CSV/shapefile downloads with
  facility name, address and coordinates, but no fees (EPA Envirofacts).
- Fees live in scattered official rate sheets (CalRecycle study of all 98
  California public landfills; LA County Sanitation Districts; Morris County NJ
  MCMUA). Aggregators exist (Wastenaut has an API, price not found; a
  "dumpstercontrols" site lists state averages, terms unknown).
- Earth911: no official developer API page found. Only a third-party Apify
  scraper of its public locator; do not use (scraping may break its terms).
- OpenStreetMap has the tag amenity=waste_transfer_station (wiki confirmed).
  Data is ODbL: credit OpenStreetMap, and a database built from it must stay
  under ODbL. Could not test coverage: the Overpass API was unreachable from
  the build sandbox. Test from the real server before relying on it.
- Houston and Dallas bulk-pickup schedules: no public API found. Dallas has a
  Socrata open-data portal and GIS hub; whether a bulk-pickup layer exists is
  unchecked. Texas TCEQ publishes registered solid-waste entities on
  data.texas.gov.

Pulling in dumpster companies:
- Google Places: terms let you store only the place ID (and lat/lng for up to
  30 days). Names, phones, ratings must be fetched live with Google attribution.
  Bulk-pulling listings into our own directory likely breaks the terms (secondary
  summaries; have a lawyer read the current text).
- So: do not scrape or bulk-copy. Better paths: companies add themselves
  (page exists), the owner enters a few by hand after calling them, and each
  listing has a "claim this listing" step.
- How comparison sites earn: DumpsterComparison.com says haulers pay it, free to
  consumers (rate not published). Others sell leads per lead. Weight limits are
  the trap: a $350 quote with a 1-ton limit can cost more than $420 with 3 tons,
  so show cost with the weight limit. No commission data found for Dumpsters.com.

Built from this: /dump-sites/houston-tx, a page of Houston's free city drop-off
sites (rules from the official page, read 2026-10-09, with what is unconfirmed
listed on the page). Houston's own sites being free for residents is honest
content that earns trust and search traffic, and it ends in "rather not haul
it? post it". More cities only after reading their official pages.
