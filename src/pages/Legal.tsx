import type { ReactNode } from 'react'
import { useSeo } from '../lib/seo'
import { CONTACT, DISCLAIMER, DUMPSTER_DISCLAIMER, LEGAL_VERSION, SMS_FINE_PRINT } from '../lib/legal'

/** The support email the owner set on the server, or the Help button when none is set. */
function Contact() {
  return CONTACT.email ? <a href={`mailto:${CONTACT.email}`}>{CONTACT.email}</a> : <>the Help button on this site</>
}

function Doc({ title, children }: { title: string; children: ReactNode }) {
  return (
    <article className="legal">
      <h1 className="stencil title">{title}</h1>
      <p className="dim sm">Version {LEGAL_VERSION}.</p>
      {children}
    </article>
  )
}

export function Terms() {
  useSeo('Terms of Service', 'The terms for using Junk Junkies, the junk removal and dumpster rental marketplace for the USA and Canada.')
  return (
    <Doc title="Terms of Service">
      <h2 className="stencil">1. What Junk Junkies is</h2>
      <p>Junk Junkies Marketplace LLC, doing business as Junk Junkies ("we", "us"), runs an online marketplace in the United States and Canada where customers post junk, hauling or pickup jobs and independent haulers bid to do them. We provide the platform only. We do not haul, we do not employ haulers, and we are not a party to any agreement between a customer and a hauler.</p>
      <h2 className="stencil">2. Accounts</h2>
      <p>You must be 18 or older and able to form a binding contract. You are responsible for your account and for everything done under it. Give accurate information and keep it current.</p>
      <h2 className="stencil">3. How auctions work</h2>
      <p>A customer sets a "Get It Now" price and an auction length. Haulers place bids lower than the current low bid. When the timer ends, the customer has a limited time to choose any bid; if the customer does not choose in that time, the lowest bid wins (the earliest bid, if bids tie). Until the first bid is placed, a hauler may instead claim the job at the Get It Now price, which ends the auction immediately. A customer may also accept any bid early. Bids and claims are commitments to perform the job as described. Customers must describe the items and access honestly and accurately. If a job differs materially from its description, the hauler may ask the customer once, in the app, for a revised price with a reason. The price changes only if the customer accepts; if the customer declines, the hired price stands and the hauler may complete the job or withdraw without a strike.</p>
      <h2 className="stencil">3A. Automatic features and price suggestions</h2>
      <p>A customer may set an auto-hire price: the first bid at or under it hires that hauler on the spot, with no waiting. A hauler may turn on auto-bid, which places ordinary bids for them, each one lower than the current low by the usual step, and never below the lowest price the hauler chose. A hauler may also send an offer above a customer's price while a job has no bids; the customer can accept or decline it. Prices and price ranges shown on the site (for example "haulers typically charge about" or a price guide) are estimates from published fee lists and past jobs here; they are not quotes, promises or advice, and the final price is whatever the bids and the customer decide.</p>
      <h2 className="stencil">4. We only connect you. We do not verify.</h2>
      <p><b>{DISCLAIMER}</b></p>
      <p>Haulers are independent businesses. They are solely responsible for their own licenses, permits, insurance, taxes, equipment, safety and lawful disposal of what they collect. Any license, insurance, fleet or experience details shown on a profile are provided by the hauler, are not checked by us, and may be wrong or out of date. A "Featured" or "Pro" label shows the hauler's subscription plan, not an endorsement, certification or background check. Customers should confirm credentials, ask for proof of insurance where it matters, and agree on the price and scope in writing before work starts.</p>
      <h2 className="stencil">4A. Dumpster rental partners</h2>
      <p>{DUMPSTER_DISCLAIMER} Partner pages are free during the launch. After paid plans start (announced by email with a date), a partner either pays the flat monthly fee shown on the Pricing page or agrees to give Junk Junkies customers 10% off the prices on its page; a partner that agrees to the discount has its phone number shown on its page. We do not check whether a partner gives the discount, the discount is between the customer and the partner, and we may remove a listing that does not honor it. A listing is advertising by the partner and is not a recommendation by us. Quote requests sent through the site are passed to the partner, and the rest of the transaction happens between the customer and the partner.</p>
      <h2 className="stencil">5. Prohibited items and conduct</h2>
      <p>You may not post or haul hazardous or illegal materials, including but not limited to asbestos, chemicals, fuel, paint that is not fully dried, medical waste, firearms, ammunition, explosives, human or animal remains, or stolen property. You may not use the platform to harass anyone, post false or misleading information, manipulate bids, take transactions off the platform to avoid fees owed, scrape the site or interfere with its operation.</p>
      <h2 className="stencil">5A. Reports and removal</h2>
      <p>Anyone signed in can report a listing, a hauler profile or a dumpster company page, and can block another person so that neither of you can bid on or hire the other. We may hide or remove any listing, profile, page or photo, and suspend any account, at any time, with or without a report. We do not review content before it appears. We review reports and aim to act on objectionable content within 24 hours; we may remove it and suspend the account that posted it. Reporting something falsely or repeatedly to hurt another user is a breach of these terms. To reach us directly, use the contact details in section 14.</p>
      <h2 className="stencil">5B. Junk Junkies is not a store</h2>
      <p>The platform is for getting items hauled away. It is not a place to buy or sell goods, and we do not sell, hold, ship, inspect or guarantee any item. Anything offered "free" or left for pickup is taken as is, and moving it safely and lawfully is the responsibility of the person who takes it.</p>
      <h2 className="stencil">6. Payments between customers and haulers</h2>
      <p>Customers and haulers settle the price of a job directly with each other unless we tell you otherwise in the app. We do not take a commission on job prices. We do not hold or move your money, so we cannot refund, reverse or resolve a payment between you and the other person. Agree on the price, and on what is included, before work starts.</p>
      <h2 className="stencil">6A. After a job is hired</h2>
      <p>When a job is hired, we show the customer and the hired hauler each other's name, email and phone number (the phone only if the person added one) so they can arrange the pickup. Nothing is shown before the hire. Use those details only for that job. Customers can rate the hauler afterwards. If a hired hauler does not show, the customer can report it once the pickup day has passed; the job reopens and that hauler may not bid on it again. A hauler who drops a job the day before the pickup day or later (or, for a job with no set pickup day, more than 2 hours after being hired), or who drops a fourth job within 30 days even when it is early (dropping a job is free only now and then), a hauler who does not show, and a customer who is not there for a pickup each receive a strike. A customer who believes a no-show report about them is wrong can tell us from the job page, and we review it. A hauler can hold at most 10 hired jobs at once (30 on Crew), counting jobs whose pickup day is not more than 2 days past. Three strikes suspend bidding and posting. These are our own platform rules, not a legal remedy, and we are not responsible for lost time, costs or damages from a no-show.</p>
      <h2 className="stencil">7. Hauler and partner subscriptions</h2>
      <p>Haulers can choose a paid plan (Hauler, Pro or Crew), and dumpster rental companies can buy a partner listing, for a flat recurring monthly fee shown on the Pricing page. Plans renew automatically until cancelled. Fees are charged in advance for each billing period. You can cancel at any time and keep access until the end of the period you paid for. We may change prices with advance notice before your next renewal.</p>
      <h2 className="stencil">7B. Refunds</h2>
      <p>While the launch is free there is nothing to pay and nothing to refund. After paid plans start, you can ask for a full refund of your first payment within 7 days of paying, as long as you have not used the plan. Not used means your account has not placed a bid and has not published a dumpster partner listing. After you bid or publish a listing, or after the 7 days, the fee for that billing period is not refunded, but you can still cancel to stop future charges. To ask for a refund, contact us: <Contact />.</p>
      <h2 className="stencil">7A. Free launch</h2>
      <p>While we are launching, haulers may bid for free and email alerts are free. Paid plans will start on a date we announce on the site and by email to signed-up haulers before it takes effect. After that date, bidding will need an active paid plan. Anything you won before then is yours to complete.</p>
      <h2 className="stencil">8. Notifications</h2>
      <p>If you opt in, we may send job alerts and account notices by email, and where your plan allows, by text message. Text messages are recurring, message frequency varies, and message and data rates may apply. Reply STOP to cancel or HELP for help. Opting in is optional and is never a condition of using Junk Junkies. See our Privacy Policy for how we handle your contact details.</p>
      <h2 className="stencil">9. Content you post</h2>
      <p>You keep ownership of the photos, videos and text you post, and you give us a worldwide, non-exclusive licence to host, display and use them to run and promote the platform. You promise you have the right to post them.</p>
      <h2 className="stencil">9A. AI assistant</h2>
      <p>The chat assistant on Junk Junkies is an automated AI, not a person. It can make mistakes, cannot access your account, and does not give legal, tax, insurance or professional advice or make promises on our behalf. Do not rely on it for decisions about hiring a hauler. Check important details yourself and with the hauler.</p>
      <h2 className="stencil">10. Disclaimers</h2>
      <p>The platform is provided "as is" and "as available". We do not guarantee that it will be uninterrupted or error-free, that any job will receive bids, or that any bid will be honoured.</p>
      <h2 className="stencil">11. Limitation of liability</h2>
      <p>To the fullest extent the law allows, we are not liable for indirect, incidental or consequential damages, or for any loss arising from a job, a hauler, a customer or a dispute between them. Our total liability to you for any claim is limited to the greater of the fees you paid us in the 12 months before the claim or $100. Some places do not allow these limits, so they may not apply to you.</p>
      <h2 className="stencil">12. Suspension and ending your account</h2>
      <p>We may suspend or end accounts that break these terms or put others at risk. You may stop using the service or delete your account at any time.</p>
      <h2 className="stencil">13. Governing law</h2>
      <p>These terms are governed by the laws of {CONTACT.state}, without regard to conflict-of-law rules, and subject to any mandatory consumer rights where you live, including in Canada.</p>
      <h2 className="stencil">14. Changes and contact</h2>
      <p>We may update these terms. If a change is material we will tell you in the app or by email, and continued use after the change means you accept it. Questions: <Contact />.</p>
    </Doc>
  )
}

/** A public page that says how to delete an account without installing the app (Google Play asks for a web address for this). */
export function DeleteAccountHelp() {
  useSeo('Delete your Junk Junkies account', 'How to delete your Junk Junkies account and what happens to your information.')
  return (
    <Doc title="Delete your account">
      <p><b>In the app or on the website:</b> sign in, open <b>Account</b>, scroll to <b>Delete my account</b>, type DELETE and your password. It takes effect at once.</p>
      <p><b>Cannot sign in?</b> Contact us (<Contact />) from the address on the account, with "Delete my account" in the subject. We reply when we have confirmed it is you.</p>
      <h2 className="stencil">What happens</h2>
      <p>Your name, email, phone, sign-in, saved searches, alerts, phone notification tokens, blocks and company page are removed. Jobs, bids and ratings other people rely on stay, shown as "Deleted user", with your photos and description text removed. A job in progress or a paid plan must be finished or cancelled first. See the <a href="/privacy">Privacy Policy</a> for how long other records are kept.</p>
    </Doc>
  )
}

export function Privacy() {
  useSeo('Privacy Policy', 'How Junk Junkies collects, uses and protects your information, including text and email alert consent.')
  return (
    <Doc title="Privacy Policy">
      <p>This policy covers the Junk Junkies website and apps, run by Junk Junkies Marketplace LLC, doing business as Junk Junkies ("we", "us").</p>
      <h2 className="stencil">1. What we collect</h2>
      <p><b>You give us:</b> your name or company name, email address, mobile number (if you provide it), city, the photos, videos and descriptions you post (including photos of your work and company), your bids, ratings and messages, and your notification choices. If you turn on phone notifications in our app, we also store a token that identifies your phone to the notification service. <b>We collect automatically:</b> device and browser information, approximate location from the city you choose, and how you use the service. Payment details for subscriptions are handled by our payment processor, and we do not store full card numbers.</p>
      <h2 className="stencil">2. How we use it</h2>
      <p>To run the marketplace, show your listings and bids to the right people, send the notifications you ask for, bill subscriptions, prevent fraud and abuse, support you, and improve the service.</p>
      <h2 className="stencil">3. Text message and email notifications</h2>
      <p>We only send job-alert text messages and alert emails if you opt in on your account settings. We keep a record of when and how you agreed. You can withdraw consent at any time: reply STOP to any text, use the unsubscribe link in any email, or switch the channel off in your account. Message frequency varies, and message and data rates may apply. Reply HELP for help.</p>
      <p><b>{SMS_FINE_PRINT}</b> No mobile opt-in data or consent is shared with third parties for their marketing purposes. We do share it with service providers, such as our messaging provider, only as needed to deliver the messages you asked for.</p>
      <h2 className="stencil">3A. Chat assistant</h2>
      <p>Messages you type into our AI chat assistant are sent to an AI service provider that processes them on our behalf only to generate a reply. Please do not enter card numbers, passwords or other sensitive details in the chat. The assistant is an automated AI, not a person.</p>
      <h2 className="stencil">3B. Phone notifications</h2>
      <p>If you turn on notifications in the Junk Junkies app, we store a device token for your phone and send notifications through Google's Firebase Cloud Messaging (and, on iPhone, Apple's notification service). Notifications are about your own jobs and bids. You can turn them off in Account or in your phone's settings. We delete the token when you turn them off, when the phone stops accepting them, and when you delete your account.</p>
      <h2 className="stencil">4. Who we share with</h2>
      <p>We do not sell your personal information. We share it with: customers and haulers as needed for a job (for example your name, rating and bid); service providers who work for us under contract (hosting, payments, messaging, email, analytics); and authorities when the law requires it or to protect safety and rights. If we are part of a merger or sale, data may transfer to the new owner.</p>
      <h2 className="stencil">4B. What is public</h2>
      <p>Hauler profiles (name, bio, services, areas, equipment, photos of work, ratings and number of jobs) and dumpster company pages (company name, description, photos, prices, areas, website, and the phone number when the company gives Junk Junkies customers a discount) can be seen by anyone, including people without an account. A job you post is visible to haulers, without your phone number or email. Your phone and email are shared with the person you hire or who hires you after the hire, and with a dumpster company when you send it a quote request (it receives the name, phone, email and message you typed). Nobody else sees them.</p>
      <h2 className="stencil">4A. Affiliate link (Upside)</h2>
      <p>Haulers see a link to Upside, a cash-back app for gas. If you sign up through our link, Upside may pay us a referral reward and may share limited sign-up information with us for that purpose. We never see your Upside login or payment details. Your use of Upside is covered by Upside's own terms and privacy policy.</p>
      <h2 className="stencil">5. Cookies and local storage</h2>
      <p>We use local storage and similar technology to keep you signed in, remember your choices (such as hiding the intro) and run the site. You can clear this in your browser. We also use a Google tag (Google Ads) that sets cookies and sends Google information about how visitors reach and use the site, such as the pages viewed, the device and browser, and the approximate location, so we can measure our ads. Google handles that data under its own privacy policy. You can block these cookies in your browser settings or with Google's opt-out tools. The website also loads its fonts from Google Fonts, which means Google receives your IP address and browser information when a page loads. The Google tag is not loaded in our phone apps. Maps (a Pro feature) load picture tiles from OpenStreetMap, which sees your IP address and the area you look at.</p>
      <h2 className="stencil">6. How long we keep it</h2>
      <p>We keep information while your account is active and as long as needed for legal, tax, safety and dispute purposes, then delete or anonymise it.</p>
      <h2 className="stencil">7. Your choices and rights</h2>
      <p>You can access, correct or delete your information, and turn notifications on or off, from your account or by contacting us. To delete your account, open Account and choose Delete my account (it needs your password). We then remove your sign-in, name, phone, email address, alert settings, saved searches, uploaded photos and phone tokens, and cancel your open jobs. We keep records of finished jobs, ratings, payments and reports, without your name, as long as needed for legal, tax, safety and dispute purposes. You cannot delete while a job is in progress. Depending on where you live, including California, other US states, and Canada (PIPEDA and provincial laws such as Quebec's Law 25), you may have additional rights, including to know what we hold, to withdraw consent and to complain to a regulator. We will not discriminate against you for using these rights.</p>
      <h2 className="stencil">8. Security</h2>
      <p>We use reasonable technical and organisational measures to protect your information, but no system is perfectly secure.</p>
      <h2 className="stencil">9. Children</h2>
      <p>Junk Junkies is for adults 18 and over. We do not knowingly collect information from children.</p>
      <h2 className="stencil">10. Changes and contact</h2>
      <p>We may update this policy and will post the new version here with its date. Contact us: <Contact />.</p>
    </Doc>
  )
}
