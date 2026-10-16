# Your to-do list (plain words)

Do these in order. Stop after Part 1 if you only want the website live. Parts 2 to 4 are for later.
If a step confuses you, copy the step number and the words on your screen into the chat and Claude will walk you through it.

## Part 1. Put the latest version on your website (about 15 minutes)

You need: the server login you already used (the DigitalOcean droplet).

1. **Log in to your server** (the same way you did last time).
2. **Copy and paste this one line, press Enter, and wait until it stops moving:**
   `cd /opt/junkjunkies && git pull && bash deploy/update.sh`
   What it does: downloads the newest version, saves a backup first, and restarts the site.
   What you should see at the end: a message that the site is running. If you see red errors, copy them into the chat.
3. **Open your website on your phone** and click around for a minute. If it loads, you are done with Part 1.

## Part 2. Make sure the sign-up emails really get to people (about 20 minutes)

Why: when someone signs up, the site emails them a link to confirm. If email is not set up, new people cannot post or bid.

1. On the server, open the settings file: `nano /opt/junkjunkies/.env`
2. Make sure these lines have something after the `=` sign (the file has a note above each line saying what goes there):
   - `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`: these come from the email service you picked (Brevo or similar). Copy them from that service's website.
   - `SUPPORT_EMAIL`: your own inbox. The site emails you here when someone reports a job.
   - `MAIL_FOOTER_ADDRESS`: your mailing address. The law says every email must show one.
3. Save and close: press Ctrl+O, Enter, then Ctrl+X.
4. Restart: `cd /opt/junkjunkies && docker compose up -d`
5. **The test that matters:** open your website, sign up with your own email address, and check that the "confirm your email" message arrives within a minute (look in spam too).
   - It arrived: good, you are done.
   - It did not arrive: type `docker compose logs --tail 50 app | grep failed` on the server and copy what it prints into the chat.
6. **Save a copy of the `.env` file** somewhere safe (a password manager, or email it to yourself privately). If the server dies, that file is how we rebuild it. Never put it on GitHub.

## Part 3. Optional but smart (do any time)

- **Block more bad words:** in the same `.env` file, add a line like `BLOCKED_TERMS=word one,word two`. The site already blocks a short list. You add the rest.
- **New keys:** the Venice and Resend keys were shown in older chats. Make new ones on their websites, paste the new ones into `.env`, and delete the old ones on their websites.
- **A lawyer:** have one read the Terms of Service and the email sign-up wording, especially for Canada. Claude is not a lawyer.

## Part 3b. Your company name (do before the phone apps)

Your company is **Junk Junkies Marketplace LLC**, doing business as **Junk Junkies**. The site's Terms, Privacy page, sign-up wording and email footer now say that.

1. **Make sure the LLC is registered with the state of Indiana.** Search your company name on the Indiana Secretary of State's INBiz website. A tax ID alone does not make an LLC.
2. **Register the name "Junk Junkies" as a business name** for the LLC (an assumed business name filing). It is a different name from the LLC's legal name. Check INBiz for the exact steps and fee; I could not confirm them.
3. **Fix the typo on the IRS letter.** It says "INDIANPOLIS". Write to the IRS at the address at the top of the letter and ask them to correct it.
4. **Search the name "Junk Junkies"** in the US trademark database (USPTO) and on Google. Having an LLC does not protect the name.
5. **Get a free D-U-N-S number** from Dun & Bradstreet using Apple's page: https://developer.apple.com/support/D-U-N-S/index.html (allow up to 5 business days). Apple shows your company's legal name as the seller on the App Store.

## Part 4. The phone apps (do later, it is a bigger job)

The prompt to give the Claude that builds the apps is in `docs/APP-BUILD-PROMPT.md` (copy it in, then bring the files listed at the bottom of it). Background: `docs/MOBILE-APPS.md`. In short:
- Android and iPhone each need a developer account (these cost money and are yours to buy).
- iPhone needs a Mac to build.
- Apple may say no because the app is mostly the website in a wrapper. That can happen. Claude cannot promise it will be approved.
- Make two practice accounts on the live site (one customer, one hauler) and give them to the store reviewers.
- Google asks for a web page about deleting your account. Use `https://junkjunkiesmarket.online/delete-account` (it already exists).

## Part 5. Charging money (NOT now)

Nothing charges anyone yet. Do not do this until you want to. When you do, tell Claude "turn on Square" and it will tell you exactly which keys to get.

## Things that are your call (tell Claude what you want)

- **Limits I picked:** a hauler can hold 10 jobs at once (30 on the biggest plan), and the 4th free job-drop in 30 days counts as a strike. Want different numbers? Say so.
- **Text-message alerts:** not built yet.
- **Canada money and tax:** not decided yet.
