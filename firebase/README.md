# The Firebase version

The same two pages (check-in form and program setup), run on Firebase instead of Vercel and the Google Sheet. What's different:

- **Sign-in with an email link** instead of a shared passcode. Only addresses on the team's list get in, and every save records who made it.
- **The data lives in Firestore**, not in a sheet. The pages save as you type, exactly as before.
- **A change log.** Every edit is recorded once, with who, when, which program, what it was and what it is now, and (for program setup) which other programs share the thing that changed. Quick typing in one field is one entry, not one per keystroke.
- **What changed** (`/changes/`): the log, newest first, filterable by program, person, version, kind and date, grouped by day or by program, with the edits since your last visit marked.
- **A report instead of the old sheet**: five tabs, each with one job (Summary, What changed, Nos and comments, Still open, Setup values). It goes to a Google Sheet of your choosing every 15 minutes when something changed, and anyone can download it as Excel, with the data-model tables added.
- **Someone else saved**: if a teammate saves while you have a page open, a bar at the bottom says who and offers to reload.
- **Admin** (`/admin/`): who can sign in, loading new drafts, bringing over the old site's data, and the report sheet.

The pages themselves are the same files as the Vercel site (`public/checkin/index.html`, `public/setup/index.html`). `tools/build-firebase.js` copies them in and adds `site/js/bit.js`, which signs people in and answers the pages' `/api/...` calls from Firestore. So a fix to either page reaches both versions.

## Addresses

| Address | What it is |
| --- | --- |
| `/` | Sign in, then the home page: both versions, the latest changes, and the report. |
| `/checkin/`, `/setup/` | The two versions, as on Vercel. |
| `/changes/` | What changed. Filters stay in the address, so a filtered view can be shared: `/changes/?program=we-build`. |
| `/admin/` | Admins only. |

## Setting it up (about 30 minutes, once)

You need Node 22 and the Firebase CLI: `npm install -g firebase-tools`, then `firebase login`.

1. **Create the project.** In the [Firebase console](https://console.firebase.google.com), add a project. Put its project ID in `firebase/.firebaserc` in place of `YOUR-FIREBASE-PROJECT-ID`.
2. **Switch it to the Blaze plan** (Upgrade, bottom left). Cloud Functions and the 15-minute schedule need it. At this team's size the usage stays inside the free allowance; set a budget alert of a few dollars anyway.
3. **Register a web app**: Project settings → General → Your apps → the `</>` icon. Any nickname. You don't need to copy the settings it shows: Firebase Hosting hands them to the site.
4. **Turn on email link sign-in**: Authentication → Get started → Sign-in method → Email/Password → turn on **Email link (passwordless sign-in)** → Save. Your `PROJECT.web.app` address is already an authorized domain; add your own domain under Authentication → Settings if you use one.
5. **Create the database**: Firestore Database → Create database → production mode, location `nam5 (United States)`. The access rules come from `firestore.rules` when you deploy.
6. **Turn on the Google Sheets API** for the same project: Google Cloud console → APIs & Services → Library → Google Sheets API → Enable.
7. **Deploy**, from this folder:
   ```
   cd firebase/functions && npm install && cd ..
   firebase deploy
   ```
   The first deploy may ask to turn on a few Google Cloud services (Cloud Functions, Cloud Build, Artifact Registry, Cloud Scheduler). Say yes. Each deploy first runs `node ../tools/build-firebase.js`, which builds `firebase/web` and copies the drafts into the functions.
8. **Sign in** at `https://PROJECT.web.app` with your own email. The list is empty, so the page offers **Make me the first admin**. That only works while nobody is on the list.
9. On the **Admin** page:
   - **Drafts → Load this deploy's drafts.** The pages won't open until you do.
   - **People → add** Gabe, Richard and anyone else, as Editor or Admin.
   - **Bring over the old site's data**: the Vercel address and its passcode. It copies the newest check-in save for each program and phase, the quick checks, every program setup tab and the setup final answers. The old site and its sheet are left as they are. Run it once; running it again asks before replacing.
   - **Report sheet**: make a new Google Sheet, share it as an **Editor** with the address shown there (the functions' service account, usually `NUMBER-compute@developer.gserviceaccount.com`), paste its link, Save, then **Update the sheet now**.
10. Tell the team the new address. From then on, edits on the old Vercel site don't reach the new one, so retire it once you're happy (or leave it up read-only for reference).

## Changing the drafts

As before: edit `tools/build_programs.py` or `tools/build_setup_seed.py`, run it, run `python3 tools/check_versions.py`, then `firebase deploy`. The new drafts don't go live until an admin presses **Load this deploy's drafts** on the Admin page (it shows when the deploy has newer ones). Saved work picks up a changed draft the same way it does on Vercel, through `revisions`.

## Where things are kept

| Firestore | What |
| --- | --- |
| `people/{email}` | Who can sign in: name, role (`editor` or `admin`), active. |
| `drafts/checkin`, `drafts/setup` | The drafts both pages start from. Only the `loadDrafts` function writes them. |
| `checkin/{key}` | The latest save for one program and phase (`we-build`, `we-build:participation` …), as on the old **Working copy** tab. |
| `checkin_triage/latest` | The quick checks. |
| `setup/{tab~id}` | One row of a program setup tab. |
| `setup_status/{program}` | Each program's setup summary for the report. |
| `finals/{id}` | Every final Yes or No, from either version. Added to, never changed. |
| `changes/{id}` | The change log. Added to, never changed or deleted. |
| `config/export` | Which Google Sheet the report goes to, and when it last went. |

Access (`firestore.rules`): nobody reads anything unless they're on the list. Editors save work; every save must carry their own address. The change log and final answers can't be edited or deleted from the browser. Only admins change the list and the report sheet. Drafts are written only by the functions.

| Cloud Function | What |
| --- | --- |
| `claimFirstAdmin` | The first sign-in becomes admin, only while the list is empty. |
| `info` | The drafts this deploy carries, and the service account to share the sheet with. |
| `loadDrafts` | (Admin) loads the deploy's drafts. |
| `exportSheet` | Writes the report to the sheet now. |
| `exportScheduled` | The same, every 15 minutes, when something changed. It rewrites only its five tabs; any other tab in the sheet is left alone. |
| `importOld` | (Admin) brings over the old site's data. The passcode is used for that one call and not kept. |

## Trying it on your computer

`firebase/test/server.js` stands in for Firebase: sign-in links go to a mailbox page instead of email, Firestore is in memory with the same rules, the real functions run against it, and the Sheets API is faked.

```
node tools/build-firebase.js
node firebase/test/server.js          # then open http://localhost:5055/?fake
                                      # sign-in links: http://localhost:5055/__test__/mailbox
```

`node firebase/test/e2e.js` runs the whole thing end to end (sign-in, the list, drafts, import from the old site running beside it, edits on both versions becoming change entries, the notice, What changed, the sheet export, the download, the access rules, phone widths). It needs Playwright: `npm i -D playwright && npx playwright install chromium`.
