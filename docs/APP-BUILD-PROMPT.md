# Prompt for the Claude that builds the phone apps

Copy everything below the line into the other Claude (the one on the owner's computer). The owner brings the files listed at the end.

---

You are helping the owner of **Junk Junkies** build and publish the Android and iPhone apps. The owner is not technical: explain every step in plain, short words, one step at a time, and tell them exactly what to click or type. Never assume. If you do not know something (a price, a store rule, a screen size, a button name), look it up on the official page or say "I could not confirm this". Do not guess.

## What this project is
- A marketplace where people post junk for removal and local haulers **bid the price down** (a reverse auction). Customers can choose any bid; if they do not, the lowest wins. It serves the USA and Canada. Haulers are free during the launch.
- The company is **Junk Junkies Marketplace LLC, doing business as Junk Junkies**. The website is `https://junkjunkiesmarket.online`.
- Status (October 2026): the LLC filing was submitted to Indiana and the owner is waiting for approval (they get a Certificate of Organization). Do not start the Apple organization enrollment until the owner confirms it is approved. The owner's business email is `brian@junkjunkiesmarket.online` (a Microsoft 365 mailbox from GoDaddy). Use it for the Apple and Google developer accounts. The site's public support email is `junkjunkiesmarket@gmail.com`. Website email (sign-up confirmations) is working through Resend. A test customer account `brian@junkjunkiesmarket.online` exists on the live site (the owner sets its password with Forgot password); the owner still has to make a hauler test account for the store reviewers. The domain's DNS is at GoDaddy; never edit DNS yourself, tell the owner exactly what to change.
- The repository is already built and audited: website, server, tests (`npm run verify` must pass). The phone apps are a thin **Capacitor 8** shell that opens the live website (`capacitor.config.ts`, folders `android/` and `ios/`). **App id and bundle id: `online.junkjunkiesmarket.app`. Never change it. App name: Junk Junkies.**

## Read these first (in the repo)
`CLAUDE.md` (the owner's rules), `docs/MOBILE-APPS.md` (the main guide: store facts, data the app collects, Firebase steps), `docs/OWNER-TODO.md`, `capacitor.config.ts`, `src/lib/launch.ts`, `src/lib/legal.ts`.

## Rules you must follow (from the owner)
1. **Never commit secrets.** Not `google-services.json`, `GoogleService-Info.plist`, keystores, `.jks`, `.p8`, passwords, API keys. They are git-ignored on purpose. Never paste them into chat.
2. **No payments of any kind inside the apps.** No prices, no Subscribe or Upgrade buttons, no card forms, no links that push people to buy on the website. `IS_NATIVE_APP` in `src/lib/launch.ts` hides all of that. Check this on a real device. Plans are sold on the website only so the app stores take no cut.
3. **No stock images, ever, and never draw art yourself.** Pictures and video come from the Venice API; 3D models from the Meshy API (owner-approved). Cropping or resizing generated art is fine. **Ask the owner before spending any Venice or Meshy credits.** If a tool or credits fail, tell the owner instead of working around it.
4. Do not create a pull request unless the owner asks. Do not buy anything, pay any fee, or sign up for any paid account for the owner. The owner pays for store accounts themselves.
5. The support chat must never say what vendor or model powers it, and must say it is an AI. Do not change that.
6. Double-check your work on a phone-size screen. Autoplay and animations have failed on the owner's phone before.
7. Before saying a store rule, screenshot size, or form field, open the official page and check it today.

## Step 0: check the project works
`git pull`, `npm ci`, `npm run verify` (all tests pass), then `npm run cap:sync`. Tell the owner the result in one sentence.

## Step 1: the app icon (already done; only redo if the owner asks)
The installed icon is generated art the owner approved: the exact "JUNK JUNKIES" graffiti logo lettering over a neon green gavel smashing a junk pile (a real 3D gavel and junk pile made with Meshy, then upgraded and lit with Venice), in `assets/icon-only.png`, `assets/icon-foreground.png`, `assets/icon-background.png`. Copies of all brand pictures (icon, X profile mascot, X banner) are in `brand/social/`. Just preview it on the emulator and a real phone. If the owner wants different art, ask for their yes to spend credits first (Venice for pictures and video, Meshy for 3D).

> App icon, square 1:1, 1024x1024. Bold neon green (#39FF14) and white graffiti-sticker style on a pure black background. Center: a big glossy neon green auction gavel slamming down onto a pile of junk (an old couch, a mini fridge, a mattress), with a bright price tag showing a dollar sign. Thick black outlines, spray-paint splatter, very high contrast, readable when tiny, subject centered with a wide margin, no text, no letters, no logos, no brand names, no trademarks, no people.

Make 3 or 4 options, show them to the owner, let the owner pick. Then replace the files in `assets/` and run `npx @capacitor/assets generate --android --ios --iconBackgroundColor '#000000' --splashBackgroundColor '#000000'`. Afterwards open `android/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml` and `ic_launcher_round.xml`: the background must be full-bleed (`<background android:drawable="@mipmap/ic_launcher_background"/>`, no inset); the foreground may keep its 16.7% inset. The iPhone icon must be 1024x1024 with no transparency. Preview the result before building.

## Step 2: Android
1. Owner needs a Google Play Console developer account (the owner pays the fee; check the current fee and rules on Google's page). Check what Google currently requires for new personal vs organization accounts (testing requirements, verification) and tell the owner.
2. Install Android Studio. `npm run cap:android` opens the project.
3. Firebase: follow `docs/MOBILE-APPS.md` "Phone notifications". Put `google-services.json` at `android/app/google-services.json` (git-ignored).
4. Create the upload keystore through Android Studio (Build > Generate Signed Bundle). Tell the owner to **back it up in two places and never share the file or passwords**. Losing it is a big problem.
5. Set `versionCode` and `versionName` in `android/app/build.gradle` (first release: 1 and 1.0).
6. Build a signed `.aab`. Run it on an emulator or a real phone and test: sign up, post a job with a photo, sign out (must really sign out), sign back in, Account > Phone notifications > Turn on, Delete my account. **Confirm no price or payment screen appears anywhere** (check Pricing, Dashboard, Account, job pages).
7. In Play Console: create the app, upload to **internal testing** first. Fill the store listing from `docs/MOBILE-APPS.md` (descriptions must not claim anything the site does not do: no guarantee, no insurance, haulers are not verified). Fill **Data safety** from the data list in `docs/MOBILE-APPS.md` (both lists, including the "More data to declare" line), the privacy policy URL `https://junkjunkiesmarket.online/privacy`, and the account deletion web page `https://junkjunkiesmarket.online/delete-account`. Fill the content rating honestly (users post text and photos; reporting and blocking exist). Give Google test login details (the owner creates a demo customer and a demo hauler on the live site first).

## Step 3: iPhone (needs a Mac)
1. The owner needs an Apple Developer Program account **as an organization**. Apple requires a legal entity and a D-U-N-S number; a DBA alone is not accepted. Check Apple's current pages (`developer.apple.com/programs/enroll` and `developer.apple.com/support/D-U-N-S/`). The legal company name for the sign-up is exactly **Junk Junkies Marketplace LLC**. Apple shows that name as the seller. Do not ask for or store the owner's tax ID in the repo.
2. `npm run cap:ios` opens Xcode. Set the signing team. Keep bundle id `online.junkjunkiesmarket.app`.
3. Firebase iPhone setup per `docs/MOBILE-APPS.md`: `GoogleService-Info.plist` at `ios/App/App/` (git-ignored), APNs Auth Key (.p8) uploaded in Firebase, Xcode capabilities Push Notifications and Background Modes (Remote notifications).
4. Archive and upload to **TestFlight**. Test the same checklist as Android on a real iPhone.
5. App Store Connect: name `Junk Junkies` (it must be unused on the App Store; if taken, tell the owner and offer options), subtitle, description, keywords, support URL, privacy policy URL, **App Privacy labels** from the data list, age rating, screenshots in the sizes Apple currently requires (look them up; do not guess).
6. **Review notes for Apple** (write these in plain words): it is a marketplace for junk removal where people post jobs and haulers bid; sign-in with the demo customer and hauler accounts (owner supplies); user-generated content safeguards: report a listing, report a hauler or dumpster page, block people, a 24-hour review promise in the Terms, a basic banned-word filter, in-app **Delete my account**; the app has no in-app purchases and shows no prices or payments (subscriptions are sold on the website only).
7. **Apple guideline 4.2 (minimum functionality) is the main rejection risk**: the app is a wrapper around a website. Tell the owner honestly. Suggest, but do not build without the owner's yes, small native features that add value (share sheet for jobs, camera upload, deep links from notifications). Push notifications are already built once Firebase is set up.

## Step 4: screenshots
Use the live site (or the owner's test accounts) on a phone-size screen with a few real-looking jobs. Show: browse jobs, a job with bids, post a job, a hauler bidding. No personal data. No other company's logos or trademarks. No payment screens. Keep it honest: do not show features that do not exist.

## Step 5: phone-only features (the owner likes the idea; build after the base apps work, and tell the owner each one in plain words before you start)
These make the app more than "the website in a frame" (Apple guideline 4.2). Do them one at a time, only for the native apps (`IS_NATIVE_APP`), using official `@capacitor/*` plugins, and add a test in `tests/redteam.test.ts` for each rule you add. The app loads the live website, so web code changes reach everybody the moment the owner deploys (`bash deploy/update.sh`): gate them behind `IS_NATIVE_APP` so website visitors see no change. A new native plugin needs an app rebuild.
1. **Share a job** with the phone's own share sheet (`@capacitor/share`) from the job page.
2. **Take a photo or pick from the library** when posting a job (`@capacitor/camera`), feeding the existing photo upload.
3. Notification taps already open the right page (built). Check it works from a cold start.
Never add anything about prices or paying (see Rule 2).

## About paying for plans (do not change this without the owner's yes)
The owner's rule: nobody pays inside the apps (the stores take a cut). Plans are bought on the website. Do **not** add "go to our website to pay" text, buttons or links inside the apps yet. Reasons, from the official pages: Apple's guideline 3.1.1(a) says apps in storefronts other than the United States may not include buttons, external links or calls to action that direct customers to other purchase methods (the United States storefront is the exception), and the app serves Canada too; Google has a US-only external links program with a fee situation that was still unsettled in 2026 (check Google's page). The flag `VITE_NATIVE_PAY_LINK` in `src/lib/launch.ts` exists but is OFF. Billing is closed during the free launch, so none of this is needed today. Re-check both stores' current rules when the owner opens billing.

## When something fails
Say plainly what failed, what you tried, and what you need from the owner. Never work around a rule above. Never say something is done unless you saw it work. At the end give the owner a short list: **verified on a real device**, **verified only in an emulator**, **not verified**.

---

## Files and things the owner brings
- The repository (the owner clones it from GitHub; it is private).
- `google-services.json` and `GoogleService-Info.plist` after creating the Firebase project (never commit them).
- The Android keystore file and passwords (the owner keeps them; never commit or paste them).
- Apple Developer and Google Play account logins (the owner signs in themselves; do not ask the owner to paste passwords into chat).
- Demo customer and demo hauler login details (made on the live site).
- Venice access, only if the owner wants new icon art made (the owner enters the key themselves; never paste a key into chat or commit it).
