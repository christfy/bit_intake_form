#!/usr/bin/env python3
"""Builds data/setup-seed.json for the /setup page (the data-model version of the check-in).

The seed holds:
  schema   : every model object the form covers, its sheet tab and its fields, in the model's own names.
             The page builds the form, the sheet columns and the exports from this one schema.
  lookups  : the shared lists (Stage Type, Workflow Status, Application Status, Stage Decision).
  records  : W.E. Build's Intake & Review setup from the Intake & Review Handbook (Nov 19, 2026),
             plus the other 11 programs converted from the check-in drafts (data/programs.json).
             Drafts that follow the same stages with the same rubrics share one workflow, as the model intends.
  notes    : where the handbook's pages disagree or a value is still open, by record and field.
  questions: open questions for BiT at the end of a program's setup, by program.
  revisions: the date each program's draft last changed. A sheet that holds an older draft of that program
             picks up the new one once (by itself if nobody has answered anything yet, otherwise from a button).

Run: python3 tools/build_setup_seed.py
"""
import json, os, re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DRAFTS = json.load(open(os.path.join(ROOT, 'data', 'programs.json')))
VERSION = '2026-12-02'


def F(key, label, type='text', help='', tag='', col='', **kw):
    f = {'key': key, 'label': label, 'type': type, 'help': help}
    if tag: f['tag'] = tag
    f['col'] = label if col == '' else col          # the sheet column; None means the form shows it but the sheet has no such column
    f.update(kw)
    return f


SCHEMA = {
    'order': ['program', 'cohort', 'pw', 'workflow', 'stage', 'rubric', 'crit'],
    'entities': {
        'program': {'label': 'Program', 'tab': 'Program', 'list': 'programs', 'idCol': 'Program ID',
                    'note': 'A standard Salesforce object. Its fields here come from the handbook’s worked example.',
                    'fields': [F('name', 'Program Name'), F('type', 'Program Type', 'pick', lookup='Program Type'),
                               F('cadence', 'Cadence', 'pick', 'How often a new cohort starts.', lookup='Cadence'),
                               F('status', 'Status', 'pick', lookup='Program Status')]},
        'cohort': {'label': 'Cohort', 'tab': 'Cohort', 'list': 'cohorts', 'idCol': 'Cohort ID', 'parent': {'key': 'program', 'col': 'Program'},
                   'note': 'ProgramCohort in Salesforce. One row per cohort.',
                   'fields': [F('name', 'Cohort Name', help='One run of the program.'), F('number', 'Cohort Number', num=True), F('year', 'Year', num=True),
                              F('status', 'Status', 'pick', lookup='Cohort Status'), F('open', 'Application Open Date'), F('deadline', 'Application Deadline'),
                              F('start', 'Program Start Date'), F('capacity', 'Capacity', help='How many people the cohort takes.', num=True),
                              F('form', 'Application Form', help='The form this cohort’s applications come from.')]},
        'pw': {'label': 'Program Workflow', 'tab': 'Program Workflow', 'list': 'pws', 'idCol': 'Program Workflow ID', 'parent': {'key': 'program', 'col': 'Program'},
               'note': 'Which workflow a program follows. Cohort blank means every cohort (the model calls this the program default); a cohort that runs differently gets its own row.',
               'fields': [F('cohort', 'Cohort', 'ref', 'Every cohort, unless one runs differently. (The data model calls the every-cohort row the program default.)', ref='cohort'),
                          F('workflow', 'Workflow', 'ref', 'The process this program or cohort follows.', ref='workflow'),
                          F('applies', 'Applies To', 'calc', 'Worked out from Cohort, in the data model’s words: Program default is every cohort, Cohort override is only that one.'),
                          F('active', 'Active', 'pick', 'At most one active every-cohort row per program, and one active row per cohort.', options=['Yes', 'No']),
                          F('from', 'Effective From'), F('notes', 'Notes')]},
        'workflow': {'label': 'Workflow', 'tab': 'Workflow', 'list': 'workflows', 'idCol': 'Workflow ID',
                     'note': 'The library. One workflow can serve several programs.',
                     'fields': [F('name', 'Workflow Name', help='Named by its pattern, not by a program, so other programs can reuse it.'),
                                F('desc', 'Description'),
                                F('status', 'Status', 'pick', 'Setup only.', lookup='Workflow Status'),
                                F('version', 'Version', help='Adding, removing or reordering stages makes a new version.', num=True),
                                F('prev', 'Previous Version'),
                                F('count', 'Stage Count', 'calc', 'Counted from its stages.')]},
        'stage': {'label': 'Workflow Stage', 'tab': 'Workflow Stage', 'list': 'stages', 'idCol': 'Workflow Stage ID', 'parent': {'key': 'workflow', 'col': 'Workflow'},
                  'note': 'Sequence comes from the order the stages are dragged into.',
                  'fields': [F('name', 'Stage Name', help='BiT’s own name for the stage.'),
                             F('seq', 'Sequence', 'calc', 'Drag the stage, or use its arrows, to change it.'),
                             F('type', 'Stage Type', 'pick', 'The kind of stage. It sets the application status.', lookup='Stage Type'),
                             F('rollup', 'Application Status while here', 'calc', 'Not set by hand: it rolls up from Stage Type.', col=None),
                             F('rubric', 'Rubric', 'ref', 'What reviewers score. Stages can share one.', ref='rubric'),
                             F('reviewers', 'Reviewers per Application', help='A target, not a cap.', tag='pend', num=True),
                             F('active', 'Active', 'pick', options=['Yes', 'No']),
                             F('starts', 'Starts', 'pick', 'Proposed in the Nov 30 review. Not in the data model yet.', tag='prop',
                               col='Starts (proposed field)', options=['After the previous stage', 'Alongside the previous stage'], notFirst=True)]},
        'rubric': {'label': 'Rubric', 'tab': 'Rubric', 'list': 'rubrics', 'idCol': 'Rubric ID',
                   'note': 'A stage points at a rubric. Two stages can share one.',
                   'fields': [F('name', 'Rubric Name'), F('max', 'Score Scale Maximum', help='Criteria scored on a scale go from 1 to this.', num=True),
                              F('combine', 'How Scores Combine', 'pick', 'How the criteria scores become one score. Proposed in the Dec 1 review.', tag='prop',
                                col='How Scores Combine (proposed field)', lookup='Score Rollup'),
                              F('status', 'Status', 'pick', lookup='Rubric Status'), F('version', 'Version', num=True), F('prev', 'Previous Version'),
                              F('count', 'Criteria Count', 'calc', 'Counted from its criteria.')]},
        'crit': {'label': 'Rubric Criterion', 'tab': 'Rubric Criterion', 'list': 'crit', 'idCol': 'Criterion ID', 'parent': {'key': 'rubric', 'col': 'Rubric'},
                 'note': 'One row per criterion, in order.',
                 'fields': [F('name', 'Criterion Name'), F('means', 'What Each Score Means'), F('order', 'Order', 'calc'),
                            F('kind', 'Scoring Type', 'pick', 'How this criterion is scored. Proposed in the Dec 1 review.', tag='prop',
                              col='Scoring Type (proposed field)', lookup='Scoring Type', default='Scale (1 to max)'),
                            F('weight', 'Weight', num=True)]},
    },
}

# Option lists. The page's search dropdowns read these; "Add as a new option" appends a row marked Proposed.
# In the sheet, set Status (In use, for Stage Type) to Retired to hide an option, or Active once it's agreed.
LOOKUPS = {
    'Program Type': {'headers': ['Value', 'Status', 'Note'], 'rows': [[k, 'Active', 'From the check-in drafts'] for k in sorted({p['kind'] for p in DRAFTS['programs']})]},
    'Cadence': {'headers': ['Value', 'Status', 'Note'], 'rows': [['Annual', 'Active', ''], ['Monthly', 'Active', ''], ['Rolling', 'Active', 'Applications any time']]},
    'Program Status': {'headers': ['Value', 'Status', 'Note'], 'rows': [['Active', 'Active', 'From the handbook']]},
    'Cohort Status': {'headers': ['Value', 'Status', 'Note'], 'rows': [['Applications Open', 'Active', 'From the handbook']]},
    'Rubric Status': {'headers': ['Value', 'Status', 'Note'], 'rows': [['Draft', 'Active', 'Being set up'], ['Active', 'Active', 'In use'], ['Retired', 'Active', 'Kept for history']]},
    # 'Questions to ask' belong to the stage type, so every stage of that type asks them (one per line). Edit them in the sheet.
    'Stage Type': {'headers': ['Value', 'Application Status while here', 'In use', 'Note', 'Questions to ask'], 'rows': [
        ['Screening', 'Screening', 'Yes', '', '\n'.join(DRAFTS['stageQuestions']['screen'])],
        ['Interview', 'Interview', 'Yes', 'Every interview round rolls up to Interview', ''],
        ['Committee', 'Committee Review', 'Yes', '', ''],
        ['Knock-out', 'Submitted', 'Drafts only', 'To confirm: since Nov 19 a failed knock-out creates a review, not a stage', ''],
        ['Judging', 'Judging', 'Proposed', 'Pitch nights', ''],
        ['Reference Check', 'Selected', 'Proposed', 'Added Dec 2. A conditional offer is out while checks run; the status is to confirm.',
         '\n'.join(DRAFTS['stageQuestions']['reference'])],
        ['Background Check', 'Selected', 'Proposed', 'Added Dec 2. A conditional offer is out while checks run; the status is to confirm.',
         '\n'.join(DRAFTS['stageQuestions']['background'])]]},
    'Scoring Type': {'headers': ['Value', 'Status', 'Note'], 'rows': [
        ['Scale (1 to max)', 'Active', 'Scored from 1 to the rubric’s Score Scale Maximum'],
        ['Yes / No', 'Proposed', 'Dec 1 review: for example, Tulsa location']]},
    'Score Rollup': {'headers': ['Value', 'Status', 'Note'], 'rows': [
        ['Weighted average', 'Active', 'Each score times its weight, divided by the total weight'],
        ['Average', 'Active', ''], ['Total', 'Active', 'Scores added up'],
        ['Every criterion must pass', 'Proposed', 'For Yes / No criteria']]},
    'Workflow Status': {'headers': ['Value', 'Meaning', 'Status', 'Note'], 'rows': [
        ['Draft', 'Being set up', 'Active', ''], ['Active', 'In use', 'Active', ''], ['Retired', 'Kept for history', 'Active', '']]},
    'Application Status': {'headers': ['Value', 'Set by', 'Note'], 'rows': [
        ['Incomplete', 'Automation', ''], ['Submitted', 'Automation', ''],
        ['Screening', 'Rolls up from Stage Type', 'The published list says Under Review'],
        ['Interview', 'Rolls up from Stage Type', ''],
        ['Committee Review', 'Rolls up from Stage Type', 'Not in the published eight'],
        ['Selected', 'Automation', 'A conditional offer: reference and background checks run while Selected'], ['Confirmed', 'Automation', 'To confirm: fully accepted, after the checks'],
        ['Waitlisted', 'Stage Decision', ''], ['Not Selected', 'Stage Decision', 'Records the status it ended from'],
        ['Withdrawn', 'Applicant, or automation', '']]},
    'Stage Decision': {'headers': ['Value', 'What it does', 'Note'], 'rows': [
        ['Advance', 'Opens the next stage. After the last one, Selected.', ''],
        ['Hold', 'Turns on On Hold. Today’s screening “Maybe”.', 'The data model page reads Hold as “keep for a future cohort”'],
        ['Waitlist', 'Committee Review only. Waitlisted.', ''],
        ['Decline', 'Not Selected, with the status it ended from.', 'The data model page calls it Do Not Advance']]},
}

# ------------------------------------------------------------------ W.E. Build, from the handbook
HB_SCREEN = ['Tulsa Location / Relocation Readiness', 'Company Age (founded < 5 years from 2026)', 'Incorporated Status',
             '# of Paying Clients / Users / Contracts', 'KPI Tracking Readiness', 'Accelerator Saturation (≤ 1 prior accelerator)',
             'Revenue Generated (recent)', 'Stage & PMF (in-market, Emerging / Strong PMF)', 'Recurring Revenue / Early Revenue Quality',
             'Customer Acquisition Strategy Clarity', 'Commitment to 25% Growth', 'Revenue']
HB_INTERVIEW = ['Founder / Solution Fit', 'Market & GTM Strategy', 'Tulsa Commitment', 'ICP Clarity', 'Traction Proof',
                'Sales Process & Pipeline', 'Business Acumen', '25% Growth Potential']

records = {k: [] for k in ['programs', 'cohorts', 'pws', 'workflows', 'stages', 'rubrics', 'crit']}
source = {}                 # record key -> 'handbook' | 'draft'
notes = {}                  # 'type:id|field' -> [tag, text]
rec_notes = {}              # 'type:id' -> text


def add(kind, lst, rec, src):
    records[lst].append(rec)
    source[f'{kind}:{rec["id"]}'] = src


add('program', 'programs', {'id': 'we-build', 'name': 'W.E. Build', 'type': 'Accelerator', 'cadence': 'Annual', 'status': 'Active'}, 'handbook')
add('cohort', 'cohorts', {'id': 'we-build-c5', 'program': 'we-build', 'name': 'W.E. Build C5 (2027)', 'number': '5', 'year': '2027',
                          'status': 'Applications Open', 'open': 'Jan 12, 2027', 'deadline': 'Mar 26, 2027',
                          'start': 'August 2027', 'capacity': '10', 'form': '‹C5 form ID›'}, 'handbook')
# The workflow keeps its ID from before the checks were added, so sheets that already hold it are updated in place.
add('workflow', 'workflows', {'id': 'wf-accelerator-4-stage', 'name': 'Accelerator · 6-stage', 'status': 'Active', 'version': '1', 'prev': '',
                              'desc': 'Application screening, two interview rounds and a committee review, then reference and background checks.'}, 'handbook')
add('pw', 'pws', {'id': 'pw-we-build', 'program': 'we-build', 'cohort': '', 'workflow': 'wf-accelerator-4-stage', 'active': 'Yes', 'from': '', 'notes': ''}, 'handbook')
add('rubric', 'rubrics', {'id': 'rub-we-build-screening', 'name': 'W.E. Build Screening', 'max': '4', 'combine': 'Weighted average', 'status': 'Active', 'version': '1', 'prev': ''}, 'handbook')
add('rubric', 'rubrics', {'id': 'rub-accelerator-interview', 'name': 'Accelerator Interview', 'max': '4', 'combine': 'Weighted average', 'status': 'Active', 'version': '1', 'prev': ''}, 'handbook')
SCALE = 'Scale (1 to max)'
for i, t in enumerate(HB_SCREEN):
    add('crit', 'crit', {'id': f'rc-webs-{i + 1:02d}', 'rubric': 'rub-we-build-screening', 'name': t, 'means': '', 'kind': SCALE, 'weight': '1.00'}, 'handbook')
for i, t in enumerate(HB_INTERVIEW):
    add('crit', 'crit', {'id': f'rc-acci-{i + 1:02d}', 'rubric': 'rub-accelerator-interview', 'name': t, 'means': '', 'kind': SCALE, 'weight': '1.00'}, 'handbook')
for i, (name, typ, rub, rv) in enumerate([('Application Screening', 'Screening', 'rub-we-build-screening', '1'),
                                          ('First Round Interview', 'Interview', 'rub-accelerator-interview', '1'),
                                          ('Second Round Interview', 'Interview', 'rub-accelerator-interview', '1'),
                                          ('Committee Review', 'Committee', '', '1'),
                                          ('Reference Check', 'Reference Check', '', ''),
                                          ('Background Check', 'Background Check', '', '')]):
    add('stage', 'stages', {'id': f'ws-acc4-{i + 1}', 'workflow': 'wf-accelerator-4-stage', 'name': name, 'type': typ, 'rubric': rub,
                            'reviewers': rv, 'active': 'Yes', 'starts': 'After the previous stage'}, 'handbook')

notes.update({
    'cohort:we-build-c5|start': ['tbc', 'The day isn’t set yet.'],
    'cohort:we-build-c5|open': ['tbc', 'From the handbook’s worked example for C5. Confirm the real dates.'],
    'cohort:we-build-c5|deadline': ['tbc', 'From the handbook’s worked example for C5. Confirm the real dates. C4 closed April 10, 2026.'],
    'cohort:we-build-c5|form': ['tbc', 'A placeholder until the C5 form exists.'],
    'stage:ws-acc4-1|reviewers': ['tbc', 'Nov 19: one person files the review for a stage. More can be added later. The data model page showed 3 as a target.'],
    'stage:ws-acc4-2|reviewers': ['tbc', 'Nov 19: one person files the review for a stage. The data model page showed 3 as a target.'],
    'stage:ws-acc4-3|reviewers': ['tbc', 'Nov 19: one person files the review for a stage. The panel is 4 internal and 3–5 community members; the data model page showed 4.'],
    'stage:ws-acc4-4|rubric': ['tbc', 'The worked example scores this stage on Accelerator Interview. The data model page says no rubric yet.'],
    'stage:ws-acc4-4|reviewers': ['tbc', 'Nov 19: one person files the review, even when the committee talks it through. The worked example had 3 community committee members.'],
    'crit:rc-webs-02|name': ['tbc', 'Kept word for word. Rewording it for C5 is open (#36).'],
    'crit:rc-webs-07|name': ['tbc', 'Not scored in C4. Whether to score it is open (#35).'],
    'crit:rc-webs-09|name': ['tbc', 'Not scored in C4. Whether to score it is open (#35).'],
    'crit:rc-webs-01|kind': ['tbc', 'Dec 1 review: likely a Yes / No (in Tulsa, or relocating) rather than 1 to 4. Ask BiT.'],
    'rubric:rub-we-build-screening|combine': ['tbc', 'Today: each criterion 1 to 4, then the weighted average (Dec 1 review). Confirm with BiT.'],
    'rubric:rub-accelerator-interview|combine': ['tbc', 'Assumed the same as screening. Confirm with BiT.'],
    'stage:ws-acc4-5|name': ['tbc', 'Added Dec 2, pending BiT’s answers below. The handbook lists, after the offer: reference check, background check, then agreements.'],
    'stage:ws-acc4-6|name': ['tbc', 'Added Dec 2, pending BiT’s answers below. Does anything wait on it (check-in question q4)?'],
    'stage:ws-acc4-5|reviewers': ['tbc', 'Not a review by a panel. Who runs it is one of the questions below.'],
    'stage:ws-acc4-6|reviewers': ['tbc', 'Not a review by a panel. Who runs it is one of the questions below.'],
})
rec_notes['workflow:wf-accelerator-4-stage'] = ('Knock-out questions aren’t a stage: when the answers are checked, the system creates a knock-out '
                                                'review (decided Nov 19). Whether the second interview and the committee are one stage is still open (#32). '
                                                'Reference and background checks were added Dec 2: Intake & Review runs until someone is fully accepted. '
                                                'ARCH Accelerator shares this workflow, so confirm the checks apply there too, or make W.E. Build its own copy.')

# Open questions at the end of a program's setup: where Intake & Review ends, and what Participation needs next (Dec 1 review).
questions = {'we-build': [
    {'id': 'scope', 'q': 'Does BiT’s review run until someone is fully accepted, reference and background checks included, or does it end at the committee?',
     'why': 'Intake & Review here runs from Application Submitted until someone is accepted.'},
    {'id': 'accepted', 'q': 'Once both checks pass, is the applicant fully accepted? That is when we would create their participation record, marked pending until they confirm.',
     'why': 'The participation record starts the Participation phase.'},
    {'id': 'agreement', 'q': 'Do the program agreement and anything else after the offer belong to joining the program (Participation), rather than to the review?',
     'why': 'If so, we track who signed in Participation, not here.'},
    {'id': 'next', 'q': 'Between being accepted and the first day, what happens? Orientation, onboarding, anything else?',
     'why': 'This starts the Participation setup.'},
]}
# A program's draft changed on this date. A sheet holding an older draft of it picks up this one once.
# `v` is what the sheet's Setup Meta tab records; a sheet holding an older one picks this draft up once.
OWN_WF = 'its own workflow, so its step keeps the name it has in the check-in form'
revisions = {'we-build': {'date': '2026-12-02', 'v': '2026-12-02b', 'what': 'reference and background checks after the committee, scoring types on the rubrics, C5 as the only cohort, and one reviewer per stage (Nov 19)'},
             'first-friday': {'date': '2026-12-02', 'v': '2026-12-02b', 'what': OWN_WF},
             'afrotech': {'date': '2026-12-02', 'v': '2026-12-02b', 'what': OWN_WF},
             'business-coaching': {'date': '2026-12-02', 'v': '2026-12-02b', 'what': OWN_WF},
             'bookkeeping': {'date': '2026-12-02', 'v': '2026-12-02b', 'what': OWN_WF}}

# ------------------------------------------------------------------ the other 11 programs, from the check-in drafts
STYPE = {'check': 'Knock-out', 'screen': 'Screening', 'interview': 'Interview', 'committee': 'Committee', 'pitch': 'Judging',
         'reference': 'Reference Check', 'background': 'Background Check', 'other': ''}
slug = lambda s: re.sub(r'[^a-z0-9]+', '-', s.lower()).strip('-')[:40]
rub_by_name = {'W.E. Build Screening': 'rub-we-build-screening', 'Accelerator Interview': 'rub-accelerator-interview'}
_we = next(x for x in DRAFTS['programs'] if x['id'] == 'we-build')
assert _we['steps'][0]['criteria'] == HB_SCREEN and _we['steps'][1]['criteria'] == HB_INTERVIEW, 'W.E. Build criteria differ between the two versions'
assert [x['name'] for x in records['stages'] if x['workflow'] == 'wf-accelerator-4-stage'] == [x['name'] for x in _we['steps']], 'W.E. Build stage names differ'
# A program shares a workflow only when its steps match exactly: kind, rubric and name. W.E. Build's is the handbook's.
HB_SIG = tuple((x['name'].lower(), x['type'], x['rubric']) for x in records['stages'] if x['workflow'] == 'wf-accelerator-4-stage')


def rubric_for(prog, step):
    name = (step.get('rubric') or '').strip()
    if step.get('judge') != 'scored' or not name:
        return ''
    if name in rub_by_name:
        return rub_by_name[name]
    rid = 'rub-' + slug(name)
    rub_by_name[name] = rid
    add('rubric', 'rubrics', {'id': rid, 'name': name, 'max': str(step.get('scale') or ''), 'combine': '', 'status': 'Draft', 'version': '1', 'prev': ''}, 'draft')
    items = list(step.get('criteria') or [])
    for g in step.get('groups') or []:
        items += [f'{g["label"]}: {x}' for x in g['items']]
    for i, t in enumerate(items):
        add('crit', 'crit', {'id': f'{rid.replace("rub-", "rc-")}-{i + 1:02d}', 'rubric': rid, 'name': t, 'means': '', 'kind': 'Scale (1 to max)', 'weight': '1.00'}, 'draft')
    return rid


groups = {}                 # signature -> {'programs': [...], 'steps': [...]}
for p in DRAFTS['programs']:
    if p['id'] == 'we-build':
        continue
    b = p.get('basics', {})
    rhythm = (b.get('rhythm') or {}).get('v', '')
    cad = 'Annual' if rhythm.startswith('once a year') else 'Monthly' if rhythm.startswith('monthly') else 'Rolling' if 'rolling' in rhythm else ''
    if rhythm and rhythm not in ('once a year',):
        notes[f'program:{p["id"]}|cadence'] = ['tbc', f'The check-in draft says: {rhythm}.']
    add('program', 'programs', {'id': p['id'], 'name': p['name'], 'type': p['kind'], 'cadence': cad, 'status': ''}, 'draft')
    sig = tuple((s['name'].strip().lower(), STYPE.get(s['kind'], ''), rubric_for(p, s)) for s in p['steps'])
    groups.setdefault(sig, {'programs': [], 'steps': p['steps']})['programs'].append(p)

# Names stay as they were before stage names counted, so workflows already in a sheet keep their IDs: a group that only
# differs by its stage names gets the first group's name plus its own programs'.
by_kind = {}                # (kind, rubric) per step -> the groups with those steps, in draft order
for sig in groups:
    by_kind.setdefault(tuple((t, r) for _, t, r in sig), []).append(sig)
pattern_names = {}
for kr in by_kind:
    pattern_names.setdefault(' · '.join(t or 'Other' for t, _ in kr), []).append(kr)
for sig, g in groups.items():
    names = ', '.join(x['name'] for x in g['programs'])
    if sig == HB_SIG:
        wid = 'wf-accelerator-4-stage'
    else:
        kr = tuple((t, r) for _, t, r in sig)
        pat = ' · '.join(t or 'Other' for t, _ in kr)
        kin = by_kind[kr]
        base = pat if len(pattern_names[pat]) == 1 else f'{pat} ({", ".join(x["name"] for s2 in kin for x in groups[s2]["programs"])})'
        name = base if kin[0] == sig else f'{pat} ({names})'
        wid = 'wf-' + slug(name)
        add('workflow', 'workflows', {'id': wid, 'name': name, 'status': 'Draft', 'version': '1', 'prev': '',
                                      'desc': f'Drafted from the check-in for {names}. Not reviewed yet.'}, 'draft')
        for i, (step, (_, typ, rub)) in enumerate(zip(g['steps'], sig)):
            sid = f'ws-{wid[3:]}-{i + 1}'[:60]
            add('stage', 'stages', {'id': sid, 'workflow': wid, 'name': step['name'], 'type': typ, 'rubric': rub,
                                    'reviewers': str(step.get('count') or ''), 'active': 'Yes', 'starts': 'After the previous stage'}, 'draft')
            if typ == 'Knock-out':
                notes[f'stage:{sid}|type'] = ['tbc', 'Since Nov 19 a failed knock-out creates a review on the application. This may not stay a stage.']
    for p in g['programs']:
        add('pw', 'pws', {'id': 'pw-' + p['id'], 'program': p['id'], 'cohort': '', 'workflow': wid, 'active': 'Yes', 'from': '', 'notes': ''}, 'draft')

seed = {'version': VERSION, 'showcase': 'we-build', 'phase': 'Intake & Review', 'schema': SCHEMA, 'lookups': LOOKUPS,
        'records': records, 'source': source, 'notes': notes, 'recNotes': rec_notes, 'questions': questions, 'revisions': revisions}

# sanity: every reference points at a record that exists
ids = {k: {r['id'] for r in v} for k, v in records.items()}
for r in records['cohorts'] + records['pws']: assert r['program'] in ids['programs'], r
for r in records['pws']: assert r['workflow'] in ids['workflows'] and (not r['cohort'] or r['cohort'] in ids['cohorts']), r
for r in records['stages']: assert r['workflow'] in ids['workflows'] and (not r['rubric'] or r['rubric'] in ids['rubrics']), r
for r in records['crit']: assert r['rubric'] in ids['rubrics'], r
for k, v in ids.items(): assert len(v) == len(records[k]), ('duplicate id', k)

out = os.path.join(ROOT, 'data', 'setup-seed.json')
json.dump(seed, open(out, 'w'), ensure_ascii=False, indent=1)
print('wrote', out, {k: len(v) for k, v in records.items()})
for w in records['workflows']:
    users = [r['program'] for r in records['pws'] if r['workflow'] == w['id']]
    print(f'  {w["name"]:<60} {w["status"]:<8} used by {", ".join(users)}')
