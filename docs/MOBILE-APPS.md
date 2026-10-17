# Mobile apps (Android and iPhone)

The apps are a native shell around the live website (Capacitor 8). They open `https://junkjunkiesmarket.online`, so a site update reaches the apps at once and sign-in works exactly like the browser. The shell lives in `android/` and `ios/`, the settings in `capacitor.config.ts`, the icon and splash sources in `assets/`.

## Decisions already made (change BEFORE the first store upload, never after)
- **App id / bundle id:** `online.junkjunkiesmarket.app` (reverse of the owned domain). It becomes permanent once an app is created in a store.
- **App name:** Junk Junkies.
- **Colors:** black `#000000`, neon green `#39FF14`.
- Icons and splash were generated from `public/img/favicon-512.png` and `public/img/logo.png`. The 512px icon was enlarged to 1024px, so a 1024px original would look sharper. Replace `assets/icon-only.png` and run `npx @capacitor/assets generate --android --ios --iconBackgroundColor '#000000' --splashBackgroundColor '#000000'`.
- **App icon (final, Oct 2026):** the owner approved generated art: the exact site-logo "JUNK JUNKIES" lettering over a neon green gavel smashing a junk pile (3D gavel and junk pile built with Meshy, lit and upgraded with Venice, no stock). It is `assets/icon-only.png` (iPhone, 1024px, no transparency) and `assets/icon-foreground.png` (Android; the XML keeps its 16.7% inset, background full-bleed), then `@capacitor/assets` was run. The link-preview picture `public/img/og.jpg` (1200x630) shows a 3D phone with three bids dropping and the words BID IT DOWN / YOU PICK. The X profile picture (a hi-vis hauler mascot) and X banner are in `brand/social/`. The website's own small icons (favicons, `apple-touch-icon.png`) were not changed. Not yet seen on a real phone.

## Facts for the store listings (all from the site itself)
- **Short description:** Post junk for removal, let local haulers bid it down. Free for homeowners; free for haulers during our launch.
- **Long description:** write from `src/pages/Landing.tsx` and `src/lib/faq.ts`. Do not claim anything the site does not do (no guarantee, no insurance, we do not verify haulers: see `DISCLAIMER` in `src/lib/legal.ts`).
- **Support email, address, state:** `CONTACT` in `src/lib/legal.ts` (the email is the `SUPPORT_EMAIL` you set on the server, so no personal address is written in the code; the mailing address is 6516 Tampa Lane, Indianapolis, IN 46241; Indiana law).
- **Links:** privacy `https://junkjunkiesmarket.online/privacy`, terms `https://junkjunkiesmarket.online/terms`, marketing `https://junkjunkiesmarket.online/`.
- **Data the app collects** (for the stores' privacy forms; check against the Privacy Policy before answering): name, email, optional phone, city, photos and descriptions of jobs, bids and ratings, device and usage information. A Google Ads tag runs on the website only (it is skipped inside the apps; I could not test that on a real device, so check once). Phone notifications store a device token (Firebase Cloud Messaging). Hauler and dumpster-company pages are public. Payments are not live yet and are never taken inside the apps; on the website they are handled by Square and we store no card numbers. The policy says personal information is not sold.
- **More data to declare, found by the audit (check each against the stores' current forms, which I did not fetch):** approximate location (the city centre of each job and the hauler's service cities; no GPS is used), IP address (kept up to a day for rate limits; also seen by Google Fonts and OpenStreetMap map tiles), free text users write (bios, reviews, offer, report and dispute notes), consent records (the wording agreed to), notification preferences, dumpster quote requests (shared with the company), chat messages (sent to a third-party AI provider, with a one-time agree step in the chat), crash reports (logged, not stored), and payment ids (unused until billing opens).
- **Filtering objectionable posts (Apple 1.2, Google Play UGC):** public text is checked against a short built-in list of unambiguous terms plus anything you put in `BLOCKED_TERMS` in `.env` (comma separated). That list is deliberately short so real jobs are not refused: extend it. Reports, blocking, the 24-hour review promise (`scripts/moderate.mjs`) and auto-hide after three reports do the rest. Photos are not checked automatically; say so honestly in the review notes.
- **Account deletion:** Account > Delete my account (needs the password and the word DELETE). Built and tested; both stores ask for it.
- **Google Play wants a web address for deletion too** (support.google.com/googleplay/android-developer/answer/13327111, per the audit): the public page `https://junkjunkiesmarket.online/delete-account` explains how to delete in the app and how to ask by email. Put that address in the Play Console Data safety form. I could not confirm whether Play will accept this exact page, so check the form says it passes.
- **Age rating:** the app is for adults arranging junk removal; there is no live chat between users, but users write bios, offer notes and reviews and post photos (so the stores' user-generated-content rules apply: reporting for listings, hauler profiles and dumpster pages, and blocking people, are built; terms section 5A promises a review within 24 hours, so make sure the owner can keep that). Answer the questionnaires honestly from that.
- **Test login for the reviewers:** create a dedicated demo customer and hauler account on the live site, with a few real-looking jobs. Reviewers need a way in.

## Gaps to close before submitting (honest list)
1. **Apple 4.2 risk:** Apple's guideline says an app should go beyond a repackaged website. This one is a thin shell today. Push notifications are built (see the Firebase steps below) but stay off until the Firebase project and the Apple push key exist. Adding more native value (camera, share sheet, deep links) lowers the rejection risk.
2. **In-app account deletion** is built (Account page). Confirm each store's current wording on the policy page.
3. **Payments inside the app:** the apps never show payment screens (`IS_NATIVE_APP` in `src/lib/launch.ts` turns them off), because the stores may require their own purchase system for digital subscriptions. Plans are sold on the website only. Before billing opens, re-check each store's current rule on whether an app may point people to the website to pay.
4. **Screenshots** for each device size the stores ask for (take them from the live site once real jobs are on it).
5. **Building:** Android needs the Android SDK and JDK (`npm run cap:sync`, then Android Studio, Build > Generate Signed Bundle). iPhone needs a Mac with Xcode (`npm run cap:ios`). The signing key (Android keystore) and Apple certificates belong to the owner; never commit them.

## Everyday commands
- `npm run cap:sync`: rebuilds the web files and copies the config into both projects (run after changing `capacitor.config.ts` or adding a plugin).
- `npm run cap:android` / `npm run cap:ios`: open the project in Android Studio / Xcode.

## Phone notifications (built; needs Firebase to switch on)
Server side is done and tested (`api/_lib/push.ts`): a phone registers after the person says yes, new bids, wins, offers and new jobs are sent as notifications, and a tap opens the right page. It stays off until the server has the Firebase service account.

Steps for whoever does the browser work:
1. Create a Firebase project (console.firebase.google.com). Add an **Android app** with package name `online.junkjunkiesmarket.app` and an **iOS app** with bundle id `online.junkjunkiesmarket.app`.
2. Download `google-services.json` and put it at `android/app/google-services.json`. Download `GoogleService-Info.plist` and put it at `ios/App/App/GoogleService-Info.plist`. Both are git-ignored on purpose.
3. For iPhone: the AppDelegate forwarders and the camera/photo permission texts are already in the project. In the Apple developer account make an **APNs Auth Key** (.p8) and upload it in Firebase (Project settings, Cloud Messaging, Apple app configuration). In Xcode turn on the **Push Notifications** capability and **Background Modes, Remote notifications** for the App target.
4. Make a **service account key** in Firebase (Project settings, Service accounts, Generate new private key). Put the file on the server at `/opt/junkjunkies/secrets/fcm.json` (the folder is mounted read-only into the app) and add `FCM_SERVICE_ACCOUNT_FILE=/secrets/fcm.json` to `/opt/junkjunkies/.env`, then `docker compose up -d`. The log shows "phone notifications are on".
5. Then run `npm run cap:sync` and build the apps. In the app: Account, Phone notifications, Turn on.

I could not test notifications on a real phone from here (no device, no Firebase project). The server part is tested against a fake Firebase, including the signed sign-in token.
