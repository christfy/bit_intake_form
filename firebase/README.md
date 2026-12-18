# The Firebase version

The same two pages (check-in form and program setup), run on Firebase instead of Vercel and the Google Sheet. What's different:

- **Sign-in with an email link** instead of a shared passcode. Only addresses on the team's list get in, and every save records who made it.
- **Five roles**: View only, Commenter, Reviewer, Editor, Admin (see **Who can do what** below).
- **Comment threads.** Each item (in the check-in) and each record or field (in program setup) has its own thread: every comment kept with who wrote it and when, replies, and Resolve / Reopen. Nobody overwrites anybody's comment, and new ones appear on everyone's screen as they're posted.
- **The data lives in Firestore**, not in a sheet. The pages save as you type, exactly as before.
- **A change log.** Every edit is recorded once, with who, when, which program, what it was and what it is now, and (for program setup) which other programs share the thing that changed. Quick typing in one field is one entry, not one per keystroke.
- **What changed** (`/bit/changes/`): the log, newest first, filterable by program, person, version, kind and date, grouped by day or by program, with the edits since your last visit marked.
- **A report instead of the old sheet**: five tabs, each with one job (Summary, What changed, Nos and comments, Still open, Setup values). It goes to a Google Sheet of your choosing every 15 minutes when something changed, and anyone can download it as Excel, with the data-model tables added.
- **Put back**: each edit on What changed has a Put back button (Editors and Admins). It opens the form at that field, shows what's there now and what it would go back to, and on Yes saves the old value like any edit, under your name, marked as a put back in the log. On the check-in it also takes out an added step, rule or entry, or brings back a removed one (removals logged from Dec 17 on keep the whole thing).
- **One record for both versions** (`/bit/differences/`, from Admin): the check-in and program setup can share one record of Intake & Review instead of each keeping a copy. See **The shared record** below.
- **Someone else saved**: if a teammate saves while you have a page open, a bar at the bottom says who and offers to reload. Once the record is shared, that includes edits made in the other version.
- **Who's here**: on either form, the bar at the top shows who else has the same program open right now, in either version (`presence/{email}`, refreshed every half minute while a form is open).
- **History on the field**: click into any field on either form and a small **History** button shows at its corner: every change to that field, newest first, with who and when, and Put back on each. Once the record is shared, a step's shared fields list the other version's changes too.
- **What changed · 12**: the What changed link in the top bar counts other people's changes since you last looked at it (in this browser), live.
- **Suggestions** (`/bit/suggestions/`): an admin can set anyone who answers or edits to **suggest** (Admin → People → Suggests). Their forms work as usual and keep showing their edits, but nothing they change is saved as the record: each edit, Yes, No or comment becomes a suggestion, one per field, keeping what was there before. Editors accept or reject them, one at a time or all of a person's at once; accepting saves it like any edit, under the editor's name, marked in What changed. The top bar counts what's waiting. A final answer can't be a suggestion. The rules hold this too: someone who suggests can't write the forms' data directly.
- **Versions** (`/bit/versions/`): save a named copy of one program as it stands (both forms, every answer), compare any version with now field by field, or restore it. Restoring saves a version of how it was first, and logs each field it changes, each with Put back.
- **Only what you changed is saved**: program setup writes only the cells you edited since the page loaded, so a page that's been open a while doesn't undo a teammate's edit (or, once shared, the check-in's).
- **Option lists** (`/bit/lists/`): the choices in program setup's dropdowns. Editors set options Active, Proposed or Retired, add new ones, and edit Stage Type's questions. (On the Vercel site this was done by editing the sheet's tabs.)
- **Guide** (`/bit/guide/`): one page that explains how it all fits together. What each page is for, step-by-step how-tos for the usual jobs (going through a program with BiT, seeing what someone changed, Put back, suggestions, versions, the shared record, the report, adding people, backups, handbooks), who can do what with your own role highlighted, and the words we use. Each how-to has its own link (`/bit/guide/#task-undo`). It's in the top bar, on BiT's home page and on the hub's Intake & Review tile. When a page or button changes, update its how-to in `firebase/site/guide/index.html`.
- **Admin** (`/bit/admin/`): who can sign in and with which role, loading new drafts, bringing over the old site's data, the report sheet, the shared record, and **Download everything**: a backup of the whole database in one file, kept on your computer.

The pages themselves are the same files as the Vercel site (`public/checkin/index.html`, `public/setup/index.html`). `tools/build-firebase.js` copies them in and adds `site/js/bit.js`, which signs people in and answers the pages' `/api/...` calls from Firestore. So a fix to either page reaches both versions.

## Addresses

The domain's root is the **IS hub**: **https://is.tulsaforyou.com/** (and `tulsa-for-you-424b3.web.app`). It says what the hub is and has the one sign-in for everything. Once you're in, it lists every tool and document, a section per program area. BiT lives under **`/bit/`**. That path is set once, as `BASE` at the top of `tools/build-firebase.js`; every page and link follows it.

| Address | What it is |
| --- | --- |
| `/` | The IS hub. Signed out: what the hub is, and Sign in. Signed in: every tool and document. |
| `/bit/` | BiT's home page: the handbooks and the Intake & Review tool side by side, then the latest changes and the report. `/bit/#handbooks` goes straight to the handbooks. |
| `/bit/checkin/`, `/bit/setup/` | The two versions, with BiT's links in a thin bar above each. |
| `/bit/changes/` | What changed. Filters stay in the address, so a filtered view can be shared: `/bit/changes/?program=we-build`. |
| `/bit/lists/` | Option lists. Everyone can read them; Editors and Admins change them. |
| `/bit/admin/` | Admins only. |
| `/bit/docs/<name>/` | A document, such as `/bit/docs/participation-handbook/`. |

Everyone signs in at `/`. Open any other page while signed out and it sends you there, then back to that page once you're in.

**The IS bar.** Every page opens with the same strip across the top (`site/js/isbar.js`): the trail back (IS Hub / Build in Tulsa / this page, each step a link), BiT's pages (Handbooks, Check-in, Program setup, What changed, Option lists, and Admin for admins), and who's signed in with Sign out. It stays at the top as you scroll; on the check-in and program setup it sits inside their own sticky bar. On a document it's the first thing on the page and scrolls away with it, because the handbooks have their own sticky header. The guides get it baked in when the site is built. To add a program area, add it to `SECTIONS` in `isbar.js`.

**Old addresses still work.** `/bit-intake-form/…` and the addresses from before that (`/checkin/`, `/setup/`, `/changes/`, `/lists/`, `/admin/`) redirect to the same page under `/bit/` (the redirects are in `firebase.json`). `/#we-build` opens the check-in at that program, as before.

### Documents

The handbooks (and any other document you add) are served only to people on the team's list. They are not public files on the site: they're bundled with the Cloud Functions, and a page at `/bit/docs/<name>/` asks for one after checking who you are, then becomes that document. Links inside a handbook (`#journey`, `#data-model` and so on) work as before.

To add one:

1. Put the file in `firebase/docs/`. It has to be a single self-contained HTML page (images, styles and scripts inside it), like the two handbooks. A link to Google Fonts is fine.
2. Add an entry to `firebase/docs/docs.json`: `slug` (its address, lowercase with hyphens), `section` (`bit` for now), `program`, `kind` (Handbook, Data model, Resource…), `title`, a one-line `description`, `file` and `updated` (YYYY-MM-DD).
3. `firebase deploy`. It shows on the hub and on BiT's home page.

To replace a document, overwrite its file, change `updated`, and deploy. A new program area gets its own entry under `sections` in `docs.json` and a section in `firebase/root/index.html`.

### The custom domain

1. **Connect it** (done): Hosting → Add custom domain → `is.tulsaforyou.com`, then add the records Firebase shows at whoever runs DNS for tulsaforyou.com. Remove any other A, AAAA or CNAME record for `is`. If the DNS is behind Cloudflare, set the record to DNS only (grey cloud), at least until the certificate is issued. Hosting shows Needs setup, then Pending, then Connected; the certificate can take up to 24 hours. Until then the address may not open, or warn about the certificate.
2. **Let sign-in use it**: Authentication → Settings → Authorized domains → Add domain → `is.tulsaforyou.com`. Without it, “Email me a sign-in link” fails on that address with “This web address isn't on the project's list of authorized domains”.
3. **Deploy** (`firebase deploy`).
4. **Point the old Vercel site there**: `MOVED_TO` = `https://is.tulsaforyou.com/bit` (see step 11 below).

Sign-in is kept per address, so everyone signs in once more the first time they use the new one.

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
8. **Sign in** at `https://PROJECT.web.app/` (or your custom domain, see above) with your own email. The list is empty, so the page offers **Make me the first admin**. That only works while nobody is on the list.
9. On the **Admin** page:
   - **Drafts → Load this deploy's drafts.** The pages won't open until you do.
   - **People → add** Gabe, Richard and anyone else, each with a role.
   - **Bring over the old site's data**: the Vercel address and its passcode. It copies the newest check-in save for each program and phase, the quick checks, every program setup tab and the setup final answers. The old site and its sheet are left as they are. Run it once; running it again asks before replacing.
   - **Report sheet**: make a new Google Sheet, share it as an **Editor** with the address shown there (the functions' service account, usually `NUMBER-compute@developer.gserviceaccount.com`), paste its link, Save, then **Update the sheet now**.
10. **Turn on daily backups.** Firestore keeps none by default. In the Firebase console: Firestore Database → Disaster recovery → Edit → Daily, keep for 14 weeks. Or from this folder: `firebase firestore:backups:schedules:create --database '(default)' --recurrence DAILY --retention 14w`. A backup restores into a new database (Disaster recovery → the backup → Restore).
11. **Retire the old site.** Tell the team the new address, then in Vercel add the environment variable `MOVED_TO` = `https://is.tulsaforyou.com/bit` (no slash at the end) and redeploy. Every page there then says the site has moved, with a link to the same page here, and nothing saves on Vercel any more. Reading still works, so **Bring over the old site's data** can run again if needed. Remove `MOVED_TO` to undo.

## Who can do what

| Role | See everything | Comment | Yes, No and the final answer | Change values | People and settings |
| --- | --- | --- | --- | --- | --- |
| View only | ✓ | | | | |
| Commenter | ✓ | ✓ | | | |
| Reviewer | ✓ | ✓ | ✓ | | |
| Editor | ✓ | ✓ | ✓ | ✓ | |
| Admin | ✓ | ✓ | ✓ | ✓ | ✓ |

Any Reviewer, Editor or Admin can also be set to **suggest** (Admin → People): what they'd change goes in as a suggestion for an editor to accept, not as an edit.

On the pages, fields a person can't change don't take typing, the add, remove and move buttons are hidden, and Yes and No stay in view but greyed out. The save label says "View only" or "Comments only".

That's enforced on the server too, not just on the page. `firestore.rules` lets Commenters write only comments (their own) and comment entries in the change log; Reviewers also the BiT Answers rows in program setup, final answers and setup statuses. A Reviewer's check-in saves go through the `reviewSave` function, which takes only BiT's Yes and No (and the final answer) from what the page sends and applies them to the saved version, so values can't change that way.

## The shared record

Until it's turned on, each version keeps its own copy, as before. Program setup holds Intake & Review as a data model (Program, Workflow, Workflow Stage, Rubric, Rubric Criterion, BiT's answers) and the check-in shows part of it in plain words. Once it's on, that data model is the one record, and the check-in reads and writes it through `site/js/model.js`:

| On the check-in | In the record |
| --- | --- |
| A step: its name, kind, reviewers, and order | A Workflow Stage of the program's workflow: Stage Name, Stage Type, Reviewers per Application, Sequence |
| A scored step's rubric, scale and the questions they score | The stage's Rubric: Rubric Name, Score Scale Maximum, and its criteria in order |
| BiT's Yes or No on a step, and the comment | BiT's answer on the stage as a whole |
| Answers to the questions for a kind of step | BiT's answers to the stage's questions |
| An open question's answer | BiT's answer to the program's open question with the same words |
| The program's name and kind; the questions for each kind of step | Program Name and Program Type; Stage Type's "Questions to ask" (shown, not edited, on the check-in) |

Everything else on the check-in (who does a step, how they decide when it isn't scored, what can happen next, the rules, the other phases) stays the check-in's own. A stage two programs share (W.E. Build and ARCH Accelerator use one workflow) is one stage: renaming it in one program renames it in the other, as it always did in program setup.

To turn it on: download a backup (Admin → Backup), then open **Settle the differences** (Admin → One record). It lists, program by program, every place the two versions disagree, with both values and who last changed each. Pick a side for each (or for a whole program) and save; then **Turn on the shared record**. Any difference still open keeps program setup's value. Each settled difference is in What changed. Turning it off sends each version back to its own copy: the check-in's is what it last saved, so a change made only in program setup since won't show there.

`config/shared` holds whether it's on, and which step is which stage for each program (pairs are made by name, then in order, and kept). The check-in also keeps them in its document as `links`.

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
| `comments/{id}` | One comment, or a "resolved" / "reopened" marker, in a thread (`thread` names the item). People can edit or delete only their own. |
| `config/export` | Which Google Sheet the report goes to, and when it last went. |
| `config/shared` | Whether the two versions share one record, since when, which step is which stage, and the differences settled in program setup's favour. |
| `presence/{email}` | Which program someone has open, on which form, and when they last said so. Theirs alone to write. |
| `suggestions/{id}` | One suggestion: who, which field, what was there and what they suggest, and once decided, who decided and how. |
| `versions/{id}` | A named copy of one program: its check-in documents and its program setup rows. Kept as made; only admins delete. |

Access (`firestore.rules`): nobody reads anything unless they're on the list, and what they can write depends on their role (see **Who can do what**). Every save must carry the writer's own address. The change log and final answers can't be edited or deleted from the browser. Only admins change the list and the report sheet. Drafts are written only by the functions.

| Cloud Function | What |
| --- | --- |
| `claimFirstAdmin` | The first sign-in becomes admin, only while the list is empty. |
| `info` | The drafts this deploy carries, and the service account to share the sheet with. |
| `loadDrafts` | (Admin) loads the deploy's drafts. |
| `reviewSave` | (Reviewer and up) saves a reviewer's Yes, No and final answer in the check-in, and nothing else. |
| `exportSheet` | Writes the report to the sheet now. |
| `exportScheduled` | The same, every 15 minutes, when something changed. It rewrites only its five tabs; any other tab in the sheet is left alone. |
| `importOld` | (Admin) brings over the old site's data. The passcode is used for that one call and not kept. |
| `listDocs` | The documents in `firebase/docs/docs.json`, for anyone on the list. |
| `getDoc` | One document, for anyone on the list, sent compressed. |
| `backupAll` | (Admin) every collection in the database, every document as saved, for **Download everything**. Changes nothing. |

## Trying it on your computer

`firebase/test/server.js` stands in for Firebase: sign-in links go to a mailbox page instead of email, Firestore is in memory with the same rules, the real functions run against it, and the Sheets API is faked.

```
node tools/build-firebase.js
node firebase/test/server.js          # then open http://localhost:5055/?fake
                                      # sign-in links: http://localhost:5055/__test__/mailbox
```

`node firebase/test/e2e.js` runs the whole thing end to end (the hub, sign-in and the redirects, the documents and who can open them, the list, drafts, import from the old site running beside it, edits on both versions becoming change entries, the notice, What changed, each role's limits on the page and in the rules, comment threads, the sheet export, the download, phone widths). It needs Playwright: `npm i -D playwright && npx playwright install chromium`.

`node firebase/test/features.e2e.js` covers the new-changes count, who's here, field history, versions, suggestions (with a third person set to suggest), the report's Nos once shared, and the guide (its links all open and land where they say). `node firebase/test/record.e2e.js` does the same for the backup, Put back and the shared record (differences, settling, turning it on, edits in each version showing in the other, a page that's behind not undoing anyone). `node firebase/test/model.test.js` checks the record's translation against the real drafts, without a browser.
