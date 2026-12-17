# BiT Program Check-in

A page Richard uses with Build in Tulsa staff to confirm, program by program and phase by phase, how each program runs. There are four phases, so whoever knows one part can answer just that part:

| Phase | Sections |
| --- | --- |
| **Intake & Review** | Getting in, Steps, What rules someone out, After someone is picked, Open questions, Confirm |
| **Program participation** | The basics, What they do, To finish, Ways out, Open questions, Confirm |
| **Post-participation** | Finishing, What alumni get, Staying in touch, Open questions, Confirm |
| **Tracking** | What we measure, When and how, Where it goes, Open questions, Confirm |

It follows Gabe's Workflow Intake Form: the form on the left, the picture BiT sees on the right, updating as you type. Every answer, step and rule has **Yes** and **No** buttons and a **Comment** button. Everything autosaves to a Google Sheet, and each Yes or No at the end is logged there, ready to turn into the data dictionaries.

## Two ways to run it

- **Vercel and a Google Sheet** (this README): a shared passcode, and everything saves to the team sheet through Apps Script.
- **Firebase** ([`firebase/README.md`](firebase/README.md)): the same two pages, with email-link sign-in for the people on a list, the data in Firestore, a change log with a **What changed** page (who, when, what it was and what it is now), and a five-tab report that goes to a Google Sheet every 15 minutes and downloads as Excel. It can bring over everything the Vercel site's sheet holds.

Both are built from the same page files, so a fix to either page reaches both.

## The addresses

| Address | What it is |
| --- | --- |
| `/` | The home page: the passcode, then two buttons, **Check-in form** and **Program setup**, each with a link to its guide. Old links with a program in them (`/#we-build`, `/#we-build/participation/map`) go straight to the check-in. |
| `/checkin/` | The check-in form (version 1, in use with BiT). |
| `/checkin/guide.html` | Its guide. |
| `/setup/` | Program setup, the data-model version (version 2; see below). |
| `/setup/guide.html` | Its guide. |

One passcode opens both: the home page checks it once and both pages reuse it for the rest of the browser tab. The name in each page's top bar goes back to the home page.

## What's in the folder

| Path | What it is |
| --- | --- |
| `public/index.html` | The home page. |
| `public/checkin/index.html` | The whole check-in page (HTML, CSS and JS in one file). |
| `api/auth.js` | `GET /api/auth`: checks the passcode for the home page. Never touches the sheet. |
| `api/programs.js` | `GET /api/programs`: checks the passcode, returns the drafts plus the latest saved answers from the sheet. |
| `api/submit.js` | `POST /api/submit`: checks the passcode, validates, forwards to the sheet. |
| `api/moved.js` | `GET /api/moved`: the Firebase version's address once `MOVED_TO` is set (see **Retiring this version**). |
| `api/_lib.js` | Shared helpers (not a route). |
| `data/programs.json` | The "here's what we think" drafts. Not public: only the API serves it, behind the passcode. |
| `google-apps-script/Code.gs` | The script that writes to the Google Sheet. |
| `tools/build_programs.py` | Source of the Intake & Review drafts. Edit this, then run it to rebuild `data/programs.json`. |
| `tools/phase_drafts.py` | Source of the Participation, Post-participation and Tracking drafts (read by `build_programs.py`). |
| `tools/dev-server.js` | Local test server with a fake sheet that runs the real `Code.gs`. |
| `firebase/` | The Firebase version: `root/` (the IS hub at the domain's root, with the one sign-in, and the page that opens documents), `site/` (BiT, under `/bit/`: its home page, What changed, option lists, admin, `js/bit.js`, which signs people in and stands in for the Vercel API, `js/model.js`, which lets both versions share one record, and `js/isbar.js`, the bar across the top of every page), `docs/` (the handbooks and other documents, served only to people on the list, with `docs.json` listing them), `functions/` (Cloud Functions), `firestore.rules`, `test/` (a local stand-in for Firebase and an end-to-end test). See [`firebase/README.md`](firebase/README.md). |
| `tools/build-firebase.js` | Builds `firebase/web`: the IS hub (`firebase/root/`) at the root, and BiT (`firebase/site` plus the two pages in `public/`) under `/bit/`. Copies `firebase/docs` into the functions, so the documents never sit on the public site. Runs by itself before each `firebase deploy`. |
| `tools/build-preview.js` | Builds the one-file version with the drafts embedded: `dist/bit-intake-review-offline.html` (opens from disk, saves in that browser) or, with `--artifact`, `dist/bit-intake-review.html` for a Claude artifact. Also refreshes both guide pages from `guide/`. |
| `guide/bit-checkin-guide.html` | The visual guide to the check-in form, for Richard and the team. Edit this one, then run `build-preview.js`. |
| `guide/bit-setup-guide.html` | The visual guide to program setup. Same: edit it, then run `build-preview.js`. |
| `public/checkin/guide.html`, `public/setup/guide.html` | The two guides as full pages. Built, don't edit. They're static, so anyone with the link can read them without the passcode; they hold no answers or drafts. |
| `public/guide.html` | Forwards the guide's old address to `/checkin/guide.html`. Built. |
| `dist/` | Built files. Not deployed. |
| `public/setup/index.html` | The data-model version at `/setup` (see below). One file, like the check-in page. |
| `api/setup.js` | `GET /api/setup`: the setup schema, shared lists and drafts plus the setup tabs from the sheet. `POST /api/setup`: saves one program's setup, writes the drafts into empty tabs, or logs a final Yes or No. Same passcode. |
| `data/setup-seed.json` | Built by `tools/build_setup_seed.py`: the schema (every model object, its tab and fields), the shared lists, W.E. Build from the handbook and the other 11 programs converted from the check-in drafts. Not public. |
| `tools/build_setup_seed.py` | Source of the setup seed. Edit it, then run `python3 tools/build_setup_seed.py`. |
| `tools/check_versions.py` | Checks the check-in drafts and the setup seed say the same thing. Run it after either build. |

## `/setup`: the data-model version

A second page at `/setup`, next to the check-in at `/checkin`, so the two can be compared. Its guide is at `/setup/guide.html` (the **Guide** button in its top bar), and **Compare: check-in form** opens the same program in the check-in. It follows Gabe's Nov 30 feedback: the form uses the data model's own names and nesting, in setup order, and saves one tab per model object. The Dec 1 review with Gabe added the changes listed under **Dec 2 changes** below.

- **One nested form, in setup order:** Program › Cohort › Program Workflow (which workflow each cohort uses: the **Every cohort** row, which the model calls the program default, or an **Only <cohort>** row for one that runs differently, with a line saying which) › Workflow › Workflow Stage › Rubric › Rubric Criterion. Each level sits inside the one above it on a blue rail. Every record has a round open/close button and, when closed, a **Show 6 fields · 6 stages** bar; **Open every level** and **Close every level** sit at the top. Labels are the model's field names (Stage Name, Sequence, Stage Type, Reviewers per Application, Score Scale Maximum, What Each Score Means…), with one line of plain help under each. Stop at any level: every change autosaves.
- **Yes, No and Comment on every record, every field and every criterion.** No turns it red and asks what isn't right. Editing a value is **not** an answer: the field gets a **Changed** tag (hover it to see what the draft said), and the final panel lists every change. The strip under the bar counts Yes answers per level.
- **Help on everything:** every button, tag, level and flowchart box has a tooltip (on hover, or on keyboard focus).
- **Sticky header:** the program picker, save state and the seven levels stay at the top while scrolling, on phones too.
- **Search dropdowns** on every field with a known set of values (Program Type, Cadence, Status, Stage Type, Scoring Type, How Scores Combine, Cohort, Workflow, Rubric): type to filter, arrow keys and Enter to pick, and **Add “…” as a new option** when it isn't there (or **Create a new workflow / rubric**). Yes/No fields stay as buttons; number fields bring up the number keyboard on phones.
- **Shared, not copied.** Workflows and rubrics are a library. W.E. Build and ARCH use the same "Accelerator · 6-stage" workflow, and its two interview stages share one rubric. Editing a shared workflow warns who else uses it and offers **Make a copy for this program**. Pick an existing workflow or rubric, or make a new one: **+ Create a new workflow / rubric / cohort** is always the last line of its dropdown, and a stage with no rubric has a **+ New rubric** button. Either one opens the new record with its name selected.
- **Stages:** drag to reorder (or use the arrows); Sequence, the flowchart and the sheet follow. Add or remove stages and criteria. Rubric criteria line up as a table when the pane is wide (900px or more), and take a few lines each when it's narrow. **Hide ⇥** puts the views away so the form gets the whole width; **Flowchart & sheet** on the right edge brings them back.
- **Same data, other views:** the form, a **Detailed flowchart** (the default: three lanes for Application Status, review and where an application can go, a Decision after every stage with Decline, Hold and Waitlist, stages that run alongside each other side by side, colored by BiT's answers; click a stage to open it in the form; **Full screen**, **Download PNG**, **Download SVG**), the original **Flowchart** (**Copy as Mermaid**), and **Sheet**, which shows each tab exactly as it is written, for this program or all programs.
- **Questions for BiT:** under each stage, the questions for its Stage Type (from the Stage Type tab's **Questions to ask** column, one per line, so the team can edit them there); at the end of a program, its open questions (W.E. Build: where Intake & Review ends and Participation starts). Answers save to BiT Answers with the question as the field, count as still to confirm until answered, and go in the Setup Log.
- **The final answer:** at the bottom, a Yes or No on the whole setup with a name, role and comment. Yes turns everything nobody answered into a Yes; Nos stay. It's logged in **Setup Log**.
- **All programs in one sheet, W.E. Build first.** W.E. Build opens by default and is filled in from the Intake & Review Handbook (Nov 19) and the Dec 1 review. The other 11 programs are listed under "Drafts from the check-in", converted from the check-in drafts; programs with the same stages and rubrics share one workflow (12 programs, 10 workflows in use; a workflow is shared only when the steps match exactly, names included). The first visit writes them all into the sheet. **+ New program** at the bottom of the picker starts one from scratch; it's listed under "Added on this page".
- Scope for now: Intake & Review only, from Application Submitted until someone is fully accepted, reference and background checks included. The flowcharts end at Accepted, then the participation record (pending). Participation, Post-participation and Tracking stay on the check-in page until their models exist. A pilot note at the top says so.
- The form is built from the schema in `data/setup-seed.json`, so it can move to SurveyJS later without changing the data. SurveyJS wasn't used yet: it couldn't be downloaded and tested where this was built.

**Its tabs in the same spreadsheet** (the page sends the column names, so they always match the schema):

| Tab | Columns |
| --- | --- |
| Program | Program ID, Program Name, Program Type, Cadence, Status |
| Cohort | Cohort ID, Program, Cohort Name, Cohort Number, Year, Status, Application Open Date, Application Deadline, Program Start Date, Capacity, Application Form |
| Program Workflow | Program Workflow ID, Program, Cohort, Workflow, Applies To, Active, Effective From, Notes |
| Workflow | Workflow ID, Workflow Name, Description, Status, Version, Previous Version, Stage Count |
| Workflow Stage | Workflow Stage ID, Workflow, Stage Name, Sequence, Stage Type, Rubric, Reviewers per Application, Active, Starts (proposed field) |
| Rubric | Rubric ID, Rubric Name, Score Scale Maximum, How Scores Combine (proposed field), Status, Version, Previous Version, Criteria Count |
| Rubric Criterion | Criterion ID, Rubric, Criterion Name, What Each Score Means, Order, Scoring Type (proposed field), Weight |
| Program Type, Cadence, Program Status, Cohort Status, Workflow Status, Rubric Status, Stage Type, Scoring Type, Score Rollup | The option lists behind the search dropdowns: Value, Status, Note. Stage Type has Application Status while here, In use (instead of Status), Note and Questions to ask. Score Rollup is the How Scores Combine list. See below. |
| Application Status, Stage Decision | Reference lists for the flowchart. Not picked on the page yet. |
| BiT Answers | Answer ID, Program, Record Type, Record Key, Record, Field, BiT Said, Comment, Answered At |
| Setup Log | One row per final Yes or No, never overwritten: who, still open, BiT's Nos and comments, what was changed on the page, and the full JSON |
| Setup Meta | Key (program ID), Value (the date of that program's draft the sheet holds), Note |

Lookups (Program, Workflow, Rubric…) hold the other record's ID. A save writes only the rows that program's setup reaches; rows it removed are removed, and other programs' rows are never touched. Cells are plain text, so dates and IDs stay exactly as typed.

**Managing the option lists.** Each list is a tab in the team sheet, written once from the drafts and then left to the team.

- An option added from a search dropdown is appended as a new row with Status **Proposed** and the note "Added on the setup page, <date>". It's usable right away and shows "proposed" in the dropdown.
- In the sheet, set Status to **Active** once it's agreed, or **Retired** to hide it from the dropdowns (records that already use it keep it). Fix spelling there too. Add a row to add an option.
- The page only ever adds rows to these tabs; it never changes or removes a row the team edited.
- Records store the option's text. Renaming an option in the list doesn't rename it on records that already use it: change those on the page.
- Gabe and Chris own the lists. When the model moves to Salesforce, they become its picklists.

To turn it on: deploy the new `Code.gs` as a new version (the same one the check-in uses). No new Vercel settings. If a Setup Log tab already exists, the new "Changed on the page" column is added on the next final answer.

**Dec 2 changes** (from the Dec 1 review with Gabe). No new `Code.gs` this time: the new tab and columns go through the script that's already deployed.

- W.E. Build: **Reference Check** and **Background Check** stages after Committee Review (pending BiT's answers), so the workflow is now "Accelerator · 6-stage" (same ID, updated in place; ARCH shares it, and its note says so). Only cohort C5; C2, C3 and their retired workflows are gone from the draft.
- Check stages have no rubric and exit only as "Doesn't pass → Not Selected" in the flowcharts.
- Stage Type questions (see above). Screening asks "What kind of screening is this?" instead of having subtypes.
- **Scoring Type** on each criterion (Scale (1 to max), or Yes / No) and **How Scores Combine** on each rubric, both proposed fields. Tulsa Location / Relocation Readiness is flagged as likely Yes / No.
- "Every cohort" / "Only W.E. Build C5 (2027)" instead of "Program default".
- Open questions for BiT at the end of W.E. Build; the check-in form's W.E. Build Intake & Review asks the same four (q6 to q9). Saved check-in work picks up new draft questions by ID, unanswered, and keeps its answers.
- **+ New program**, **Hide** views, the pilot note and the scope line.
- The check-in form has **+ New program** too (see **How the page behaves**). Still no new `Code.gs`.

**Both versions say the same thing** (Dec 2, second pass). Program setup had the Dec 1 changes and the check-in form didn't, so they were brought into line, and `tools/check_versions.py` now checks it: every program's name and type, each step in order (name, stage type, rubric, reviewers), each rubric's criteria and scale, the questions each stage type asks, and the open questions. Run it after either build; it lists every difference and exits 1.

- W.E. Build in the check-in: **Reference Check** and **Background Check** are steps 5 and 6 (they were under "After someone is picked"); step and criterion names are the handbook's, as in setup; the committee's yes is a conditional offer; "After someone is picked" is now *fully accepted, participation record pending*, then agreements and orientation; C5's dates and form, as in setup (marked as from the handbook's worked example).
- Reviewers per stage: **1** in both, the Nov 19 decision ("one person files the review for a stage"). Setup had 3, 3, 4 and 3 from the pages before that decision; its notes say so.
- ARCH in the check-in gets the same six steps, as guesses, because setup has it on W.E. Build's workflow.
- Female Founders Pitch Night: the interview uses the same rubric as application scoring, so it lists the same criteria in the check-in too.
- AfroTech, Business Coaching and Bookkeeping each get their own workflow in setup. They had shared First Friday's, so their stage showed as "Vendor selection".
- Questions per kind of step come from one list (`STAGE_QUESTIONS` in `tools/build_programs.py`). Setup writes them to the Stage Type tab; the check-in shows them in the step's Details and under Open questions, each step with its own answers.
- The check-in loads newer drafts into saved work, like setup: `REVISIONS` in `tools/build_programs.py`. Saved work on an older draft takes the new one by itself if nobody answered or edited anything (your Nov 30 W.E. Build save is like that), otherwise it shows **Load the new draft**. Anything BiT answered or someone edited stays; a Yes or No stays only where the wording didn't change. `was` lists the old draft's IDs so something removed on purpose stays removed.
- Setup's revisions now carry `v` (here `2026-12-02b`), so a sheet that took this morning's draft picks this one up. Loading a new draft clears a Yes or No on any value the draft changed, and keeps the comment.

**How a changed draft reaches a sheet that already has one.** `revisions` in `tools/build_setup_seed.py` gives a program's draft a date; the sheet's **Setup Meta** tab records which draft each program holds. On load, if the sheet holds an older draft and nobody has answered anything on that program (no answers, no final answer), the page replaces that program's records with the new draft by itself and says so. Otherwise it shows a **Load the new draft** banner. Either way: answers on records that stay are kept, answers on removed records go, it happens once, and the program's own rows are rewritten (workflows or rubrics it shares are updated in place). Retired rows no program uses any more (for example C2/C3-era workflows, or the old "Check" stage type) stay in their tabs; delete them by hand if you like. Option lists are merged the same way on every load: the sheet's rows win, and new options or columns from the draft are added.

## Deploy (about 15 minutes)

### 1. Google Sheet

1. Create a Google Sheet, for example "BiT Intake & Review responses", in a shared team drive.
2. Open Extensions > Apps Script. Replace `Code.gs` with `google-apps-script/Code.gs`.
3. Change `SECRET` at the top to a long random string. Keep it; Vercel needs the same value.
4. Deploy > New deployment > type **Web app**. Execute as: **Me**. Who has access: **Anyone**. Authorize when asked.
   "Anyone" lets Vercel's server reach it. The secret is what keeps everyone else out.
5. Copy the web app URL (ends in `/exec`).

### 2. Vercel

1. Put this folder in a GitHub repo and import it in Vercel, or run `npx vercel` from inside the folder.
2. Framework preset: **Other**. Leave the build command empty. `vercel.json` already sets the output folder to `public`.
3. Settings > Environment Variables (Production), then redeploy:

| Name | Value |
| --- | --- |
| `ACCESS_CODE` | The passcode you'll give Richard. |
| `SHEET_WEBHOOK_URL` | The Apps Script `/exec` URL. |
| `SHEET_SECRET` | The same `SECRET` as in `Code.gs`. |

### 3. Check it

Open the Vercel URL, enter the passcode on the home page, pick **Check-in form**, and change any answer, then press **Yes** on it. Within a couple of seconds the top bar should say **Saved to team sheet**, and the program appears in the sheet's **Working copy** tab. Change the answer back. (The row stays; that's fine. Delete it if you want a clean sheet, and the page falls back to the draft.)
If the bar says **Saved on this device (sheet not connected)**, one of the two sheet variables is missing or wrong.

## Retiring this version

Once the team uses the Firebase version, add `MOVED_TO` in Vercel (Settings → Environment Variables, Production) set to its address, `https://is.tulsaforyou.com/bit`, and redeploy. Every page here then opens with **This site has moved**, linking to the same page on the new site; people can still look at the old copy, but nothing saves (`/api/submit` and `POST /api/setup` answer 410). Reading still works, so the Firebase version's import can run again. Remove `MOVED_TO` and redeploy to undo.

## Running it locally

```
node tools/dev-server.js          # http://localhost:3100 (home), /checkin and /setup, passcode: test-code, fake sheet
NO_SHEET=1 node tools/dev-server.js 3101   # same, with the sheet switched off
```

Node 18 or newer. No packages to install.

## Changing the drafts

Edit `tools/build_programs.py` (Intake & Review) or `tools/phase_drafts.py` (the other three phases), run `python3 tools/build_programs.py`, and redeploy. Bump `version` at the bottom of that file when you do, so people can see which drafts they confirmed against. Every value carries a confidence (`doc`, `guess` or `unknown`) and the source ids it came from.

After changing either, run `python3 tools/check_versions.py` to confirm the two versions still agree.

Program setup's drafts come from `tools/build_setup_seed.py` (W.E. Build from the handbook, the rest converted from `data/programs.json`): edit it, run `python3 tools/build_setup_seed.py`, and redeploy. If you change a program whose draft may already be in someone's sheet, give it a new `v` in `revisions` there (and, for the check-in, in `REVISIONS` in `tools/build_programs.py`), with one line on what changed, so saved work picks it up (see **How a changed draft reaches a sheet**).

## How the page behaves

- **One phase, one program at a time.** The phase switch at the top (Intake & Review, Participation, Post-participation, Tracking) stays put while you move between programs, so Richard can run through one phase for every program. The dropdown lists all 12 programs with a dot for the current phase (grey draft, amber in progress, green confirmed, red BiT said no) and four small dots for all four phases, plus **Other forms and programs** for the quick checks. The arrows go to the previous and next program. Each program and phase has its own link (`/checkin/#build-up`, `/checkin/#build-up/participation`, `/checkin/#build-up/post`, `/checkin/#build-up/tracking`). The top bar stays at the top as you scroll, on phones too; there, Session notes, Team view and Guide move under the program name.
- **Two panes, like Gabe's form.** The left side is the form, one section open at a time. The right side is **What BiT sees** for that phase: the sentence and the cards. Click a phrase or a card on the right to jump to its field on the left. On a phone the picture comes first.
- **Yes, No and Comment on every item.** Each answer, step, rule, activity, measure and so on has its own **Yes** / **No**. No turns the item red and opens a comment box ("What isn't right?"), which is asked for but not required. **Comment** opens the same box without changing the answer. Editing an item does **not** count as a Yes: it shows a teal **Changed** tag (hover it to see what our draft said) until BiT presses Yes or No. Anything added starts as Changed too. Every No and comment is listed on the Confirm step and saved with the answer.
- **Search dropdowns.** Answers in BiT's own words (how people get in, how often it runs…) suggest common answers as you click in; whatever you type is kept, and **Use “…” as written** makes that clear. Fixed lists (kind of step, how they decide, the score scale, what kind of activity) take one of their options: type to filter, ↑ ↓ and Enter to pick, Esc to put it back.
- **Help on every button.** Hover any button, tag or underlined phrase (or tab to it) for one line on what it does. Sections and Details have round, filled-when-open buttons.
- **Solid underline** means BiT's own documents say it. **Dashed** is our guess. **Amber pill** means nothing was written down. Green means BiT said yes, red means BiT said no.
- **Guide** (top right) opens the visual guide in a new tab: `/checkin/guide.html` on the Vercel page, the guide artifact in the Claude version (share it with the same people as the check-in).
- **Session notes** (top right) shows Richard what to ask in each section. **Team view** shows the model terms: stage types, the status roll-up, rubrics, workflow pattern, flags, and the copy buttons. Keep both off while sharing the screen, unless notes help.
- **Autosave.** Every change goes to the sheet about a second after you stop typing; the top bar shows when it last saved. The browser keeps a copy too, so a dropped connection or closed tab loses nothing: the page sends it the next time it opens. A different laptop sees the latest saved version.
- **Three diagrams per program and phase**, in tabs next to **Check the answers**, all drawn from the answers and redrawn whenever one changes:
  - **Journey map**: left to right, with lanes for what the person does, who at BiT runs or decides it, and what it leads to. For Intake & Review the columns are the review steps; for Participation, the activities (optional extras are grouped into one column when there are more than six); for Post-participation, what alumni get; for Tracking, each time numbers are collected.
  - **Flowchart**: every step and decision point top to bottom, with each branch (not selected, drops out, doesn't complete).
  - **Status journey**: what the status says at each point (Applied … Selected, Active … Completed, Alumni, Baseline … Tracking ends), what happens in it, and every way out.
  Gaps show in amber, a No in red; click any part to jump to it in the form. Each has **Download PNG**, **Download SVG** and **Copy as Mermaid**. Links add the view: `/checkin/#we-build/map`, `/checkin/#we-build/participation/flow`, `/checkin/#we-build/tracking/status`.
- **Confirm** ends each phase with **Yes, confirm** or **No, not yet**, a name, a role and an optional comment (No asks for one first; press No again to record it without one). Either way a row goes to **Responses** with the answer, the comment, the changes from our draft, what's still open, every No and comment, and the full JSON. Yes also turns every item nobody answered into a Yes; items marked No stay No. Editing afterwards marks it "Changed since confirmed" (or "Changed since BiT said no") until someone answers again. The name and role carry over to the next phase.
- **+ New program** at the bottom of the program list starts a program that isn't in the drafts. It opens blank in Intake & Review, with its name selected; a box under the name holds its name, kind (a search dropdown of the kinds in use, or anything typed) and one line about it, the same in all four phases. It's listed under "Added on this page", and its ID starts with `new-` (`/api/submit` accepts those). There's no list of them in the sheet: every save carries the program's name, kind and line, so other browsers find it in **Working copy** (or shared storage, in the Claude version), and this browser also keeps its own list. **Remove this program** (press twice) saves it as removed, which hides it everywhere; its rows stay in the sheet. Everything entered for it shows as Changed until BiT answers, since there's no draft to compare against.
- The passcode is shared. Change `ACCESS_CODE` in Vercel to rotate it.

## The sheet

| Tab | What it holds |
| --- | --- |
| **Working copy** | One row per program and phase (key `we-build` for Intake & Review, `we-build:participation`, `we-build:post`, `we-build:tracking`; plus `_triage` for the quick checks), overwritten on every autosave. Phase, status, last saved, who answered, the summary sentence, changes from our draft, what's still open, every No and comment, and the JSON. This is what the page loads. |
| **Responses** | One row per Yes or No at the end of a phase, never overwritten. Answer (Confirmed or Not yet), program, phase, who, their comment, and the same columns as above. The record of what BiT agreed to. |

**Upgrading a sheet made before phases:** paste the new `Code.gs` over the old one and deploy a new version (Deploy > Manage deployments > Edit > New version). On the first load or save, the script rewrites both tabs into the new columns, rebuilding each row from its own JSON. Nothing needs moving by hand.

## The Claude artifact version

The same page also runs as a Claude artifact (`node tools/build-preview.js --artifact`, then publish `dist/bit-intake-review.html` with the `db`, `user` and `sample` capabilities). There it saves to the artifact's shared storage instead of the sheet, shows who saved each program last, updates live when someone else edits, and adds a **Describe what's different** box: type a change in plain words and Claude drafts the edits for you to apply or discard. People with view-only access see the page but can't change it.

## Turning confirmations into data dictionaries

Every **Responses** row's JSON payload carries `phase`, `comments` (every No and comment, as text), `note` (the comment on the final Yes or No), `diagrams` (the journey map, flowchart and status journey as Mermaid, exactly as answered) and `model`:

- For Intake & Review, the program's intake and review mapped onto the W.E. Build model: the Program Workflow row, the workflow and its stages (stage type, status shown, rubric type and criteria, reviewers, decisions), the knock-out rules, the application status path, post-selection steps, and the answered questions.
- For the other three phases, the basics and each list (activities, finish requirements, ways out; alumni offers, touchpoints; measures, collection schedule), each item with what BiT said (`bitSaid`: yes, no or blank) and its comment.

The same JSON is in Team view under **Copy data dictionary JSON** (Intake & Review) or **Copy JSON** (the other phases).

## Conventions this build uses (change in `public/index.html`, the `KINDS`, `JUDGE` and `OUT` lists)

- Stage decisions: Advance, Hold, Waitlist, Decline. These were not settled as of Nov 19.
- Status names use the "-ing" form where it reads naturally: Screening, Interviewing. "Committee Review" is flagged because it has no natural "-ing" form.
- A knock-out run automatically at submission is not a numbered step (W.E. Build). A knock-out done by hand is shown as an "Eligibility check" step, stage type Knock-out.
- Pitch Night judging and prizes sit under "After someone is picked", because they belong to participation, not intake.
