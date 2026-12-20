# COS Companion

A small phone app for one Dungeons & Dragons group. Everyone in the group can read and write in it. After it is set up, nobody needs to touch the code: everything is done through forms in the app.

## What it does

- **Home:** the next session, who is coming, the session counter and the last cliffhanger.
- **Recaps:** one per session. You can paste a whole recap, and the app sorts it using headings such as "What happened:", "New leads:", "New people:" and "Cliffhanger:". New leads and people go onto their own pages automatically.
- **Leads and People:** shared lists that anyone can add to and edit.
- **Me:** a journal, to-do list, theories, and one "what stood out" note per session.
- **The menu, at the top right:** Party, Fallen, shared theories, Safety (lines and veils) and Settings.

The round **+** button adds anything: a journal entry, to-do, theory, lead, person or recap. Tap a lead or a person to open its details.

Nothing can be permanently deleted from the app. Things are archived, and can be brought back with "Show archived".

## Where things live

| What | Where | Cost |
| --- | --- | --- |
| The app itself | GitHub Pages, from this repository | Free |
| Everything you type | A Firebase database (Google) | Free "Spark" plan, no payment card |
| The key to the campaign | The long code after the `#` in your invite link | Not stored in this repository |

**Keep the invite link safe, and never post it in public.** Anyone who has it can read and change the notes. This repository is public, so never put the link or its code in here.

Notes on the Me page are private by trust. The app never shows them to other players, but someone technical who has the link could find them. Keep real secrets elsewhere.

## Backing up

Do this about once a month: open the **menu, Settings, Export everything**, and keep the file somewhere safe, such as your email or Google Drive.

- The file holds everything in the app. The top part is readable text.
- Other people's private notes are in the coded block at the bottom, so you do not read them by accident. Do not edit that block.
- **Restore from a file**, in the same place, adds back anything that is missing. It never changes what is already there.

## If something goes wrong

1. **Check the internet connection**, then close the app completely and open it again.
2. **"This link does not work":** open the full invite link again, including everything after the `#`. The Dungeon Master can also find the code in Firebase: Firestore Database, then Rules, on the line that starts with `match /campaigns/`.
3. **The app asks for the link again, or asks who you are:** the phone cleared its storage. Open the invite link and pick your character. Your notes are in the database, not only on the phone.
4. **The page does not load at all:** check https://www.githubstatus.com. If GitHub is fine, open this repository, then Settings, then Pages, and check it still says the site is live.
5. **Still stuck:** paste this README and a screenshot of the problem to Claude, or show them to a friend who codes. The app is plain HTML, CSS and JavaScript, with no build step.

## If the free database stops or changes its limits

- **"The free database is resting":** the daily free limit (50,000 reads and 20,000 writes when this was built) was used up. Wait a day. Four people should never get near it, so if it keeps happening, the link may have leaked: see below.
- **Firebase is not known to pause quiet projects**, but Google can change its rules. It would normally email the Google account that owns the project, so read those emails.
- **If Google ever asks for a payment card, you do not have to add one.** Export everything first, then decide.
- **Moving to a new database:** make a new Firebase project, publish the same rules in it, put its settings in `js/config.js`, then use **Restore from a file** with your latest backup. Everything comes back, private notes included.

## If the invite link leaks

1. Export everything.
2. Make up a new code: 20 to 64 letters and numbers, no spaces.
3. In Firebase, open Firestore Database, then Rules. Replace the old code on the `match /campaigns/` line and press Publish. The old link stops working at once.
4. Open the app's address with `#` and the new code at the end, then restore from your backup.
5. Send the new link to the group.

## GitHub may email you about a "Google API key"

The `apiKey` in `js/config.js` looks like a secret, but it is not one. Firebase designs it to be public: it only says which project to talk to. The database rules and the code in your invite link do the protecting. You can close that alert.

## Changing a file later (only if you ever want to)

Phones keep their own copy of the app, so after a change people may need to open it twice to see it.

Firebase's library is included in `js/firebase.js` (Apache 2.0 licence). The typefaces are Cormorant Garamond and Hanken Grotesk (both SIL Open Font Licence, in the `fonts` folder).
