"""Checks that the check-in form and program setup say the same thing about every program's Intake & Review.

The check-in drafts (data/programs.json) and program setup's seed (data/setup-seed.json) are built separately:
W.E. Build's setup comes from the handbook, the rest from the check-in drafts. This compares, for every program:
its name and type; each step and stage in order (name, stage type, rubric, reviewers); each rubric's criteria;
the questions each stage type asks; and the program's open questions.

Run after either build:  python3 tools/check_versions.py      (exits 1 and lists every difference if they disagree)
"""
import json, os, sys

ROOT = os.path.join(os.path.dirname(__file__), '..')
ci = json.load(open(os.path.join(ROOT, 'data', 'programs.json')))
se = json.load(open(os.path.join(ROOT, 'data', 'setup-seed.json')))
R = se['records']
STYPE = {'check': 'Knock-out', 'screen': 'Screening', 'interview': 'Interview', 'committee': 'Committee', 'pitch': 'Judging',
         'reference': 'Reference Check', 'background': 'Background Check', 'other': ''}
rub = {r['id']: r for r in R['rubrics']}
diffs = []


def same(what, a, b):
    if a != b:
        diffs.append(f'{what}\n    check-in: {a!r}\n    setup:    {b!r}')


for p in ci['programs']:
    pid, name = p['id'], p['name']
    sp = next((x for x in R['programs'] if x['id'] == pid), None)
    if not sp:
        diffs.append(f'{name}: not in program setup')
        continue
    same(f'{name}: name', name, sp['name'])
    same(f'{name}: program type', p['kind'], sp['type'])
    pw = next((x for x in R['pws'] if x['program'] == pid and not x['cohort']), None)
    stages = [s for s in R['stages'] if pw and s['workflow'] == pw['workflow']]
    same(f'{name}: number of steps', len(p['steps']), len(stages))
    for i, (s, st) in enumerate(zip(p['steps'], stages)):
        at = f'{name}, step {i + 1}'
        same(f'{at}: name', s['name'], st['name'])
        same(f'{at}: stage type', STYPE.get(s['kind'], ''), st['type'])
        r = rub.get(st['rubric'])
        same(f'{at}: rubric', s.get('rubric', '') if s.get('judge') == 'scored' else '', r['name'] if r else '')
        same(f'{at}: reviewers', str(s.get('count') or ''), st['reviewers'])
        if r and s.get('judge') == 'scored':
            items = list(s.get('criteria') or []) + [f'{g["label"]}: {x}' for g in s.get('groups') or [] for x in g['items']]
            same(f'{at}: criteria', items, [c['name'] for c in R['crit'] if c['rubric'] == r['id']])
            same(f'{at}: score scale', str(s.get('scale') or ''), r['max'])
    setup_qs = [q['q'] for q in se.get('questions', {}).get(pid, [])]
    missing = [q for q in setup_qs if q not in [x['q'] for x in p['questions']]]
    if missing:
        diffs.append(f'{name}: open questions only program setup asks\n    ' + '\n    '.join(missing))

stage_rows = {r[0]: r for r in se['lookups']['Stage Type']['rows']}
qcol = se['lookups']['Stage Type']['headers'].index('Questions to ask')
for kind, qs in ci.get('stageQuestions', {}).items():
    row = stage_rows.get(STYPE[kind])
    same(f'Questions for every {STYPE[kind]} stage', qs, row[qcol].split('\n') if row and row[qcol] else [])

if diffs:
    print(f'The two versions disagree in {len(diffs)} places:\n')
    print('\n'.join(diffs))
    sys.exit(1)
print(f'The check-in form and program setup agree: {len(ci["programs"])} programs, '
      f'{sum(len(p["steps"]) for p in ci["programs"])} steps, {len(R["crit"])} criteria, stage questions and open questions.')
