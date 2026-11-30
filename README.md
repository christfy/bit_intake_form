# BiT Program Check-in

A page Richard uses with Build in Tulsa staff to confirm, program by program and phase by phase, how each program runs. There are four phases, so whoever knows one part can answer just that part:

| Phase | Sections |
| --- | --- |
| **Intake & Review** | Getting in, Steps, What rules someone out, After someone is picked, Open questions, Confirm |
| **Program participation** | The basics, What they do, To finish, Ways out, Open questions, Confirm |
| **Post-participation** | Finishing, What alumni get, Staying in touch, Open questions, Confirm |
| **Tracking** | What we measure, When and how, Where it goes, Open questions, Confirm |

It follows Gabe's Workflow Intake Form: the form on the left, the picture BiT sees on the right, updating as you type. Every answer, step and rule has **Yes** and **No** buttons and a **Comment** button. Everything autosaves to a Google Sheet, and each Yes or No at the end is logged there, ready to turn into the data dictionaries.

## What's in the folder

| Path | What it is |
| --- | --- |
| `public/index.html` | The whole page (HTML, CSS and JS in one file). |
| `api/programs.js` | `GET /api/programs`: checks the passcode, returns the drafts plus the latest saved answers from the sheet. |
| `api/submit.js` | `POST /api/submit`: checks the passcode, validates, forwards to the sheet. |
| `api/_lib.js` | Shared helpers (not a route). |
| `data/programs.json` | The "here's what we think" drafts. Not public: only the API serves it, behind the passcode. |
| `google-apps-script/Code.gs` | The script that writes to the Google Sheet. |
| `tools/build_programs.py` | Source of the Intake & Review drafts. Edit this, then run it to rebuild `data/programs.json`. |
| `tools/phase_drafts.py` | Source of the Participation, Post-participation and Tracking drafts (read by `build_programs.py`). |
| `tools/dev-server.js` | Local test server with a fake sheet that runs the real `Code.gs`. |
| `tools/build-preview.js` | Builds the one-file version with the drafts embedded: `dist/bit-intake-review-offline.html` (opens from disk, saves in that browser) or, with `--artifact`, `dist/bit-intake-review.html` for a Claude artifact. Also refreshes `public/guide.html` from `guide/`. |
| `guide/bit-checkin-guide.html` | The visual guide (how the check-in works, for Richard and the team). Edit this one, then run `build-preview.js`. |
| `public/guide.html` | The same guide as a full page, served by Vercel at `/guide.html`. Built, don't edit. It's a static page, so anyone with the link can read it without the passcode; it holds no answers or drafts. |
| `dist/` | Built files. Not deployed. |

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

Open the Vercel URL, enter the passcode, and change any answer. Within a couple of seconds the top bar should say **Saved to team sheet**, and the program appears in the sheet's **Working copy** tab. Change the answer back. (The row stays; that's fine. Delete it if you want a clean sheet, and the page falls back to the draft.)
If the bar says **Saved on this device (sheet not connected)**, one of the two sheet variables is missing or wrong.

## Running it locally

```
node tools/dev-server.js          # http://localhost:3100, passcode: test-code, fake sheet
NO_SHEET=1 node tools/dev-server.js 3101   # same, with the sheet switched off
```

Node 18 or newer. No packages to install.

## Changing the drafts

Edit `tools/build_programs.py` (Intake & Review) or `tools/phase_drafts.py` (the other three phases), run `python3 tools/build_programs.py`, and redeploy. Bump `version` at the bottom of that file when you do, so people can see which drafts they confirmed against. Every value carries a confidence (`doc`, `guess` or `unknown`) and the source ids it came from.

## How the page behaves

- **One phase, one program at a time.** The phase switch at the top (Intake & Review, Participation, Post-participation, Tracking) stays put while you move between programs, so Richard can run through one phase for every program. The dropdown lists all 12 programs with a dot for the current phase (grey draft, amber in progress, green confirmed, red BiT said no) and four small dots for all four phases, plus **Other forms and programs** for the quick checks. The arrows go to the previous and next program. Each program and phase has its own link (`/#build-up`, `/#build-up/participation`, `/#build-up/post`, `/#build-up/tracking`).
- **Two panes, like Gabe's form.** The left side is the form, one section open at a time. The right side is **What BiT sees** for that phase: the sentence and the cards. Click a phrase or a card on the right to jump to its field on the left. On a phone the picture comes first.
- **Yes, No and Comment on every item.** Each answer, step, rule, activity, measure and so on has its own **Yes** / **No**. No turns the item red and opens a comment box ("What isn't right?"), which is asked for but not required. **Comment** opens the same box without changing the answer. Editing an item counts as a Yes. Every No and comment is listed on the Confirm step and saved with the answer.
- **Solid underline** means BiT's own documents say it. **Dashed** is our guess. **Amber pill** means nothing was written down. Green means BiT said yes, red means BiT said no.
- **Guide** (top right) opens the visual guide in a new tab: `/guide.html` on the Vercel page, the guide artifact in the Claude version (share it with the same people as the check-in).
- **Session notes** (top right) shows Richard what to ask in each section. **Team view** shows the model terms: stage types, the status roll-up, rubrics, workflow pattern, flags, and the copy buttons. Keep both off while sharing the screen, unless notes help.
- **Autosave.** Every change goes to the sheet about a second after you stop typing; the top bar shows when it last saved. The browser keeps a copy too, so a dropped connection or closed tab loses nothing: the page sends it the next time it opens. A different laptop sees the latest saved version.
- **Three diagrams per program and phase**, in tabs next to **Check the answers**, all drawn from the answers and redrawn whenever one changes:
  - **Journey map**: left to right, with lanes for what the person does, who at BiT runs or decides it, and what it leads to. For Intake & Review the columns are the review steps; for Participation, the activities (optional extras are grouped into one column when there are more than six); for Post-participation, what alumni get; for Tracking, each time numbers are collected.
  - **Flowchart**: every step and decision point top to bottom, with each branch (not selected, drops out, doesn't complete).
  - **Status journey**: what the status says at each point (Applied … Selected, Active … Completed, Alumni, Baseline … Tracking ends), what happens in it, and every way out.
  Gaps show in amber, a No in red; click any part to jump to it in the form. Each has **Download PNG**, **Download SVG** and **Copy as Mermaid**. Links add the view: `/#we-build/map`, `/#we-build/participation/flow`, `/#we-build/tracking/status`.
- **Confirm** ends each phase with **Yes, confirm** or **No, not yet**, a name, a role and an optional comment (No asks for one first; press No again to record it without one). Either way a row goes to **Responses** with the answer, the comment, the changes from our draft, what's still open, every No and comment, and the full JSON. Yes also turns every item nobody answered into a Yes; items marked No stay No. Editing afterwards marks it "Changed since confirmed" (or "Changed since BiT said no") until someone answers again. The name and role carry over to the next phase.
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
