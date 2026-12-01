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

Run: python3 tools/build_setup_seed.py
"""
import json, os, re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DRAFTS = json.load(open(os.path.join(ROOT, 'data', 'programs.json')))
VERSION = '2026-11-30'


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
               'note': 'Which workflow a program, or one cohort, uses. Cohort blank is the program default.',
               'fields': [F('cohort', 'Cohort', 'ref', 'Blank means the program default, used by every cohort without its own row.', ref='cohort'),
                          F('workflow', 'Workflow', 'ref', 'The process this program or cohort follows.', ref='workflow'),
                          F('applies', 'Applies To', 'calc', 'Worked out from Cohort.'),
                          F('active', 'Active', 'pick', 'At most one active default per program, and one active row per cohort.', options=['Yes', 'No']),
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
                   'fields': [F('name', 'Rubric Name'), F('max', 'Score Scale Maximum', help='Each criterion is scored from 1 to this.', num=True),
                              F('status', 'Status', 'pick', lookup='Rubric Status'), F('version', 'Version', num=True), F('prev', 'Previous Version'),
                              F('count', 'Criteria Count', 'calc', 'Counted from its criteria.')]},
        'crit': {'label': 'Rubric Criterion', 'tab': 'Rubric Criterion', 'list': 'crit', 'idCol': 'Criterion ID', 'parent': {'key': 'rubric', 'col': 'Rubric'},
                 'note': 'One row per criterion, in order.',
                 'fields': [F('name', 'Criterion Name'), F('means', 'What Each Score Means'), F('order', 'Order', 'calc'), F('weight', 'Weight')]},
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
    'Stage Type': {'headers': ['Value', 'Application Status while here', 'In use', 'Note'], 'rows': [
        ['Screening', 'Screening', 'Yes', ''],
        ['Interview', 'Interview', 'Yes', 'Every interview round rolls up to Interview'],
        ['Committee', 'Committee Review', 'Yes', ''],
        ['Knock-out', 'Submitted', 'Drafts only', 'To confirm: since Nov 19 a failed knock-out creates a review, not a stage'],
        ['Judging', 'Judging', 'Proposed', 'Pitch nights'],
        ['Check', 'Selected, for now', 'Later', 'Reference and background checks']]},
    'Workflow Status': {'headers': ['Value', 'Meaning', 'Status', 'Note'], 'rows': [
        ['Draft', 'Being set up', 'Active', ''], ['Active', 'In use', 'Active', ''], ['Retired', 'Kept for history', 'Active', '']]},
    'Application Status': {'headers': ['Value', 'Set by', 'Note'], 'rows': [
        ['Incomplete', 'Automation', ''], ['Submitted', 'Automation', ''],
        ['Screening', 'Rolls up from Stage Type', 'The published list says Under Review'],
        ['Interview', 'Rolls up from Stage Type', ''],
        ['Committee Review', 'Rolls up from Stage Type', 'Not in the published eight'],
        ['Selected', 'Automation', ''], ['Confirmed', 'Automation', ''],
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
for n, y in [(3, 2025), (2, 2024)]:
    add('cohort', 'cohorts', {'id': f'we-build-c{n}', 'program': 'we-build', 'name': f'W.E. Build C{n} ({y})', 'number': str(n), 'year': str(y),
                              'status': '', 'open': '', 'deadline': '', 'start': '', 'capacity': '', 'form': ''}, 'handbook')
add('workflow', 'workflows', {'id': 'wf-accelerator-4-stage', 'name': 'Accelerator · 4-stage', 'status': 'Active', 'version': '1', 'prev': '',
                              'desc': 'Application screening, two interview rounds and a committee review.'}, 'handbook')
for n, y in [(3, 2025), (2, 2024)]:
    add('workflow', 'workflows', {'id': f'wf-we-build-c{n}-rounds', 'name': f'W.E. Build C{n} rounds', 'status': 'Retired', 'version': '1', 'prev': '',
                                  'desc': 'Kept for history.'}, 'handbook')
add('pw', 'pws', {'id': 'pw-we-build', 'program': 'we-build', 'cohort': '', 'workflow': 'wf-accelerator-4-stage', 'active': 'Yes', 'from': '', 'notes': ''}, 'handbook')
for n in (3, 2):
    add('pw', 'pws', {'id': f'pw-we-build-c{n}', 'program': 'we-build', 'cohort': f'we-build-c{n}', 'workflow': f'wf-we-build-c{n}-rounds',
                      'active': 'Yes', 'from': '', 'notes': 'Kept for history'}, 'handbook')
add('rubric', 'rubrics', {'id': 'rub-we-build-screening', 'name': 'W.E. Build Screening', 'max': '4', 'status': 'Active', 'version': '1', 'prev': ''}, 'handbook')
add('rubric', 'rubrics', {'id': 'rub-accelerator-interview', 'name': 'Accelerator Interview', 'max': '4', 'status': 'Active', 'version': '1', 'prev': ''}, 'handbook')
for i, t in enumerate(HB_SCREEN):
    add('crit', 'crit', {'id': f'rc-webs-{i + 1:02d}', 'rubric': 'rub-we-build-screening', 'name': t, 'means': '', 'weight': '1.00'}, 'handbook')
for i, t in enumerate(HB_INTERVIEW):
    add('crit', 'crit', {'id': f'rc-acci-{i + 1:02d}', 'rubric': 'rub-accelerator-interview', 'name': t, 'means': '', 'weight': '1.00'}, 'handbook')
for i, (name, typ, rub, rv) in enumerate([('Application Screening', 'Screening', 'rub-we-build-screening', '3'),
                                          ('First Round Interview', 'Interview', 'rub-accelerator-interview', '3'),
                                          ('Second Round Interview', 'Interview', 'rub-accelerator-interview', '4'),
                                          ('Committee Review', 'Committee', '', '3')]):
    add('stage', 'stages', {'id': f'ws-acc4-{i + 1}', 'workflow': 'wf-accelerator-4-stage', 'name': name, 'type': typ, 'rubric': rub,
                            'reviewers': rv, 'active': 'Yes', 'starts': 'After the previous stage'}, 'handbook')

notes.update({
    'cohort:we-build-c5|start': ['tbc', 'The day isn’t set yet.'],
    'cohort:we-build-c5|form': ['tbc', 'A placeholder until the C5 form exists.'],
    'stage:ws-acc4-3|reviewers': ['pend', 'The journey pages show a committee of 4 internal and 3–5 community reviewers here.'],
    'stage:ws-acc4-4|rubric': ['tbc', 'The worked example scores this stage on Accelerator Interview. The data model page says no rubric yet.'],
    'stage:ws-acc4-4|reviewers': ['pend', 'Three community committee members in the worked example.'],
    'crit:rc-webs-02|name': ['tbc', 'Kept word for word. Rewording it for C5 is open (#36).'],
    'crit:rc-webs-07|name': ['tbc', 'Not scored in C4. Whether to score it is open (#35).'],
    'crit:rc-webs-09|name': ['tbc', 'Not scored in C4. Whether to score it is open (#35).'],
})
rec_notes['workflow:wf-accelerator-4-stage'] = ('Knock-out questions aren’t a stage: when the answers are checked, the system creates a knock-out '
                                                'review (decided Nov 19). Three stages or four is still open (#32).')

# ------------------------------------------------------------------ the other 11 programs, from the check-in drafts
STYPE = {'check': 'Knock-out', 'screen': 'Screening', 'interview': 'Interview', 'committee': 'Committee', 'pitch': 'Judging',
         'reference': 'Check', 'background': 'Check', 'other': ''}
slug = lambda s: re.sub(r'[^a-z0-9]+', '-', s.lower()).strip('-')[:40]
rub_by_name = {'W.E. Build Screening': 'rub-we-build-screening', 'Accelerator Interview': 'rub-accelerator-interview'}
HB_SIG = (('Screening', 'rub-we-build-screening'), ('Interview', 'rub-accelerator-interview'), ('Interview', 'rub-accelerator-interview'), ('Committee', ''))


def rubric_for(prog, step):
    name = (step.get('rubric') or '').strip()
    if step.get('judge') != 'scored' or not name:
        return ''
    if name in rub_by_name:
        return rub_by_name[name]
    rid = 'rub-' + slug(name)
    rub_by_name[name] = rid
    add('rubric', 'rubrics', {'id': rid, 'name': name, 'max': str(step.get('scale') or ''), 'status': 'Draft', 'version': '1', 'prev': ''}, 'draft')
    items = list(step.get('criteria') or [])
    for g in step.get('groups') or []:
        items += [f'{g["label"]}: {x}' for x in g['items']]
    for i, t in enumerate(items):
        add('crit', 'crit', {'id': f'{rid.replace("rub-", "rc-")}-{i + 1:02d}', 'rubric': rid, 'name': t, 'means': '', 'weight': '1.00'}, 'draft')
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
    sig = tuple((STYPE.get(s['kind'], ''), rubric_for(p, s)) for s in p['steps'])
    groups.setdefault(sig, {'programs': [], 'steps': p['steps']})['programs'].append(p)

pattern_names = {}
for sig in groups:
    pattern_names.setdefault(' · '.join(t or 'Other' for t, _ in sig), []).append(sig)
for sig, g in groups.items():
    names = ', '.join(x['name'] for x in g['programs'])
    if sig == HB_SIG:
        wid = 'wf-accelerator-4-stage'
    else:
        pat = ' · '.join(t or 'Other' for t, _ in sig)
        name = pat if len(pattern_names[pat]) == 1 else f'{pat} ({names})'
        wid = 'wf-' + slug(name)
        add('workflow', 'workflows', {'id': wid, 'name': name, 'status': 'Draft', 'version': '1', 'prev': '',
                                      'desc': f'Drafted from the check-in for {names}. Not reviewed yet.'}, 'draft')
        for i, (step, (typ, rub)) in enumerate(zip(g['steps'], sig)):
            sid = f'ws-{wid[3:]}-{i + 1}'[:60]
            add('stage', 'stages', {'id': sid, 'workflow': wid, 'name': step['name'], 'type': typ, 'rubric': rub,
                                    'reviewers': str(step.get('count') or ''), 'active': 'Yes', 'starts': 'After the previous stage'}, 'draft')
            if typ == 'Knock-out':
                notes[f'stage:{sid}|type'] = ['tbc', 'Since Nov 19 a failed knock-out creates a review on the application. This may not stay a stage.']
    for p in g['programs']:
        add('pw', 'pws', {'id': 'pw-' + p['id'], 'program': p['id'], 'cohort': '', 'workflow': wid, 'active': 'Yes', 'from': '', 'notes': ''}, 'draft')

seed = {'version': VERSION, 'showcase': 'we-build', 'phase': 'Intake & Review', 'schema': SCHEMA, 'lookups': LOOKUPS,
        'records': records, 'source': source, 'notes': notes, 'recNotes': rec_notes}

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
