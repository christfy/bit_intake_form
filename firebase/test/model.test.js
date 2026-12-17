// js/model.js, the shared record's translator, against the real drafts. The check-in drafts and program setup's seed
// agree (tools/check_versions.py), so laying the record over each draft changes nothing; edits on the check-in come out
// as the right setup rows; differences and settling them work. No browser, no server:   node firebase/test/model.test.js
const M_ = require(require('path').join(__dirname, '..', 'site', 'js', 'model.js'));
const seed = require(require('path').join(__dirname, '..', '..', 'data', 'setup-seed.json')), ci = require(require('path').join(__dirname, '..', '..', 'data', 'programs.json'));
let fails = 0; const ok = (c, m, x) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (c ? '' : ' ' + JSON.stringify(x === undefined ? '' : x).slice(0, 400))); if (!c) fails++; };
const clone = o => JSON.parse(JSON.stringify(o));
// setup's rows, the way the setup page first writes them
function rowsFrom(cfg) {
  const E = seed.schema.entities, rows = new Map();
  seed.schema.order.forEach(t => {
    const e = E[t], cols = [e.idCol].concat(e.parent ? [e.parent.col] : [], e.fields.filter(f => f.col).map(f => f.col));
    const list = cfg[e.list];
    list.forEach((o, n) => {
      const v = cols.map(c => c === e.idCol ? o.id : e.parent && c === e.parent.col ? o[e.parent.key] : c === 'Sequence' ? String(list.filter(x => x.workflow === o.workflow).indexOf(o) + 1)
        : c === 'Order' ? String(list.filter(x => x.rubric === o.rubric).indexOf(o) + 1) : String(o[(e.fields.find(f => f.col === c) || {}).key] == null ? '' : o[(e.fields.find(f => f.col === c) || {}).key]));
      rows.set(M_.rowId(e.tab, o.id), {_id: M_.rowId(e.tab, o.id), tab: e.tab, id: o.id, h: cols, v, n});
    });
  });
  return rows;
}
const apply = (rows, ops) => { ops.forEach(o => { if (o.set) rows.set(o.set[0], Object.assign({_id: o.set[0]}, o.set[1])); else rows.delete(o.del); }); return rows; };
const fromSeed = M_.recordOf(seed, []);
let rows = rowsFrom(seed.records);
let M = M_.recordOf(seed, [...rows.values()]);
ok(!fromSeed.saved && M.saved && M.cfg.stages.length === seed.records.stages.length && M.cfg.crit.length === seed.records.crit.length, 'the record reads the same from the seed and from saved rows');
ok(seed.records.workflows.every(w => JSON.stringify(M.cfg.stages.filter(s => s.workflow === w.id).map(s => s.id)) === JSON.stringify(seed.records.stages.filter(s => s.workflow === w.id).map(s => s.id))), 'each workflow keeps its stages in order');
// every program: overlay is a no-op on the overlapping fields, and comparing the two finds nothing
ci.programs.forEach(d => {
  const v = M_.viewOf(M, d.id); if (!v) { ok(false, d.id + ': no view'); return; }
  const {profile: p, links} = M_.overlay(d, v, {});
  const same = p.steps.length === d.steps.length && p.steps.every((s, i) => { const x = d.steps[i]; return s.id === x.id && s.name === x.name && s.kind === x.kind && String(s.count || '') === String(x.count || '')
    && (x.judge !== 'scored' || (s.rubric === x.rubric && String(s.scale) === String(x.scale) && JSON.stringify(M_.critOf(s)) === JSON.stringify(M_.critOf(x)))); });
  ok(same, d.id + ': the record shows the check-in draft unchanged', p.steps.map(s => [s.id, s.name, s.kind, s.count, s.rubric]).slice(0, 3));
  const e = M_.editsFrom(M, v, p, clone(p), links);
  ok(!e.edits.length, d.id + ': saving it unchanged writes nothing', e.edits.slice(0, 3));
  ok(!M_.differences(M, d.id, d, {}).length, d.id + ': no differences', M_.differences(M, d.id, d, {}).slice(0, 3).map(x => [x.what, x.ci, x.setup]));
});
// edits from the check-in, W.E. Build
const d = ci.programs.find(x => x.id === 'we-build'), v = M_.viewOf(M, 'we-build');
const {profile: base, links} = M_.overlay(d, v, {});
let next = clone(base);
next.steps[0].name = 'Application Review'; next.steps[0].count = 2;
next.steps[1].criteria = next.steps[1].criteria.concat(['Coachability']);
next.steps[0].verdict = 'no'; next.steps[0].comment = 'Two reviewers now';
next.steps.splice(2, 0, {id: 'snew', kind: 'interview', name: 'Founder chat', who: ['staff'], count: 1, judge: 'discussion', outcomes: ['advance']});
let r = M_.editsFrom(M, v, base, next, links, '2026-12-17T20:00:00Z');
const has = f => r.edits.some(f);
ok(has(e => e.set && e.set[0] === 'stage' && e.set[2] === 'name' && e.set[3] === 'Application Review') && has(e => e.set && e.set[2] === 'reviewers' && e.set[3] === '2'), 'a renamed step and its reviewers become stage edits');
ok(has(e => e.add && e.add[0] === 'stage' && e.add[1].name === 'Founder chat' && e.add[1].type === 'Interview') && r.links.snew, 'a new step becomes a new stage, and is linked', r.links);
ok(has(e => e.add && e.add[0] === 'crit' && e.add[1].name === 'Coachability'), 'a new scored question becomes a criterion');
ok(has(e => e.ans && e.ans[0] === 'stage:' + v.steps[0].stage && e.ans[1].v === 'no' && e.ans[1].c === 'Two reviewers now'), 'BiT’s No and the comment become the stage’s answer');
ok(has(e => e.set && e.set[2] === '_seq'), 'the order is written');
// the interview rubric is shared by two stages: adding a question changes it for both (the data model's rule)
const ops = M_.rowOps(M, r.edits, rows, 'we-build', r.at);
apply(rows, ops);
M = M_.recordOf(seed, [...rows.values()]);
const v2 = M_.viewOf(M, 'we-build');
ok(v2.steps.map(s => s.name).join('|') === 'Application Review|First Round Interview|Founder chat|Second Round Interview|Committee Review'.split('|').slice(0, v2.steps.length).join('|') || v2.steps[2].name === 'Founder chat', 'the record now has the new step in place', v2.steps.map(s => s.name));
ok(v2.steps[0].count === 2 && v2.steps[0].verdict === 'no' && v2.steps[0].comment === 'Two reviewers now', 'and the reviewers, the No and the comment', v2.steps[0]);
ok(v2.steps[1].crit.includes('Coachability'), 'and the new question');
const {profile: back} = M_.overlay(next, v2, r.links);
ok(back.steps.length === next.steps.length && back.steps[2].id === 'snew' && back.steps[2].judge === 'discussion' && back.steps[0].name === 'Application Review', 'read back into the check-in, it’s what was saved', back.steps.map(s => [s.id, s.name]));
// the other program on the same workflow sees the renamed step too
const share = seed.records.pws.find(x => x.workflow === seed.records.pws.find(y => y.program === 'we-build').workflow && x.program !== 'we-build');
if (share) { const ov = M_.viewOf(M, share.program); ok(ov.steps[0].name === 'Application Review', share.program + ' shares the workflow, and shows the change'); }
// removing a step removes the stage; nothing else
let n2 = clone(back); n2.steps = n2.steps.filter(s => s.id !== 'snew');
r = M_.editsFrom(M, v2, back, n2, M_.overlay(next, v2, r.links).links);
ok(r.edits.filter(e => e.del).length === 1 && r.edits.find(e => e.del).del[0] === 'stage', 'removing the step removes its stage', r.edits.filter(e => e.del));
// a page that's behind doesn't undo someone else's edit: only what it changed is written
const behind = clone(base); behind.steps[0].note = 'just a note';             // the check-in's own field
r = M_.editsFrom(M, v, base, behind, links);
ok(!r.edits.length, 'a save that only touched the check-in’s own fields writes nothing to the record', r.edits);
// differences: a check-in that disagrees
const ciEdited = clone(d); ciEdited.steps[0].count = 3; ciEdited.steps[3].name = 'Final decision'; ciEdited.questions[0].answer = 'Yes, one step';
rows = rowsFrom(seed.records); M = M_.recordOf(seed, [...rows.values()]);
const diffs = M_.differences(M, 'we-build', ciEdited, {});
ok(diffs.length === 2 && diffs.some(x => /Reviewers/.test(x.what) && x.ci === '3' && x.setup === '1') && diffs.some(x => /Name/.test(x.what) && x.ci === 'Final decision'), 'differences: each field where the check-in disagrees', diffs.map(x => [x.what, x.ci, x.setup]));
const st = M_.settle(M, 'we-build', ciEdited, {}, diffs.filter(x => /Reviewers/.test(x.what)).map(x => x.id));
apply(rows, M_.rowOps(M, st.edits, rows, 'we-build', 'now'));
M = M_.recordOf(seed, [...rows.values()]);
const left = M_.differences(M, 'we-build', ciEdited, {});
ok(left.length === 1 && /Name/.test(left[0].what), 'settling one in the check-in’s favour writes it; the other is left', left.map(x => x.what));
console.log(fails ? fails + ' failed' : 'all passed'); process.exit(fails ? 1 : 0);
