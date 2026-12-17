/* model.js: the one record the check-in form and program setup share.
 *
 * Program setup keeps BiT's Intake & Review as a data model, one Firestore document per row (the `setup` collection):
 * Program, Program Workflow, Workflow, Workflow Stage, Rubric, Rubric Criterion, and BiT's answers. That is the record.
 * The check-in shows part of the same thing in plain words, and this file translates between the two:
 *
 *   a step                        a Workflow Stage of the program's workflow, in order
 *     name, kind, reviewers         Stage Name, Stage Type, Reviewers per Application
 *     scored: rubric, scale         the stage's Rubric: Rubric Name, Score Scale Maximum
 *     the questions they score      the rubric's criteria, in order ("Group: item" for a grouped one)
 *     BiT's Yes or No, comment      BiT's answer on the stage as a whole
 *     answers to stage questions    BiT's answers to the stage's questions (the same slugs on both)
 *   an open question's answer     BiT's answer to the program's open question with the same words
 *   the program's name and kind   Program Name, Program Type (shown; the check-in edits them only on programs it added)
 *   questions for a kind of step  the Stage Type option list's "Questions to ask"
 *
 * Everything else on the check-in (who does a step, how they decide when it isn't scored, what happens next, the rules,
 * the other phases) is the check-in's own and stays in its `checkin` document. Steps are tied to stages by `links`
 * ({step id: stage id}), kept in that document; without them, steps pair with stages by name, then in order.
 *
 * Used by js/bit.js in the browser (window.BITModel) and by node in tests (module.exports).
 */
(function (G) {
  'use strict';
  const clone = o => o == null ? o : JSON.parse(JSON.stringify(o));
  const str = v => v == null ? '' : String(v);
  const uid = p => p + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  // the check-in's kinds of step and the data model's Stage Types
  const STYPE = {check: 'Knock-out', screen: 'Screening', interview: 'Interview', committee: 'Committee', pitch: 'Judging', reference: 'Reference Check', background: 'Background Check', other: ''};
  const KIND_OF = Object.fromEntries(Object.entries(STYPE).filter(([, v]) => v).map(([k, v]) => [v, k]));
  const ANS_TAB = 'BiT Answers', ANS_HEADERS = ['Answer ID', 'Program', 'Record Type', 'Record Key', 'Record', 'Field', 'BiT Said', 'Comment', 'Answered At'];
  const rowObj = r => { const o = {}; (r.h || []).forEach((h, i) => { o[h] = str((r.v || [])[i]); }); return o; };
  const slugTab = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const rowId = (tab, id) => slugTab(tab) + '~' + encodeURIComponent(String(id));

  /* ------------------------------------------------------------------ the record, from setup's rows */
  // rows: the `setup` documents ({_id, tab, id, h, v, n}). Before program setup was ever saved there are none: the seed.
  function recordOf(seed, rows) {
    const E = seed.schema.entities, byTab = {};
    (rows || []).forEach(r => { (byTab[r.tab] = byTab[r.tab] || []).push(r); });
    Object.values(byTab).forEach(l => l.sort((a, b) => (a.n || 0) - (b.n || 0)));
    const saved = !!(byTab.Program && byTab.Program.length);
    let cfg;
    if (!saved) cfg = clone(seed.records);
    else {
      cfg = {};
      seed.schema.order.forEach(t => {
        const e = E[t]; cfg[e.list] = [];
        (byTab[e.tab] || []).forEach(r => {
          const o = rowObj(r), id = str(o[e.idCol] || r.id);
          if (!id) return;
          const x = {id};
          if (e.parent) x[e.parent.key] = str(o[e.parent.col]);
          e.fields.forEach(f => {
            if (f.type === 'calc') { if (f.col) x['_' + f.key] = Number(o[f.col]) || 0; return; }
            if (!f.col) { x[f.key] = ''; return; }
            if (!(f.col in o)) { const sr = (seed.records[e.list] || []).find(s => s.id === id); x[f.key] = sr && sr[f.key] != null ? sr[f.key] : (f.default || ''); return; }
            x[f.key] = o[f.col];
          });
          cfg[e.list].push(x);
        });
      });
      cfg.stages.sort((a, b) => (a._seq || 0) - (b._seq || 0));
      cfg.crit.sort((a, b) => (a._order || 0) - (b._order || 0));
    }
    const ans = {};
    (byTab[ANS_TAB] || []).forEach(r => {
      const o = rowObj(r), k = o['Answer ID']; if (!k) return;
      ans[k] = {v: o['BiT Said'] === 'Yes' ? 'yes' : o['BiT Said'] === 'No' ? 'no' : '', c: o.Comment || '', at: o['Answered At'] || '', program: o.Program || ''};
    });
    const typeRows = byTab['Stage Type'] && byTab['Stage Type'].length ? byTab['Stage Type'].map(rowObj) : null;
    const seedTypes = (seed.lookups['Stage Type'] || {headers: [], rows: []});
    const stageQs = type => {
      if (!type) return [];
      let txt = '';
      if (typeRows) { const r = typeRows.find(x => x.Value === type); txt = r ? r['Questions to ask'] || '' : ''; }
      if (!txt) { const qi = seedTypes.headers.indexOf('Questions to ask'), r = seedTypes.rows.find(x => String(x[0]) === type); txt = qi < 0 || !r ? '' : str(r[qi]); }
      return txt.split('\n').map(x => x.trim()).filter(Boolean);
    };
    return {seed, E, cfg, ans, saved, stageQs, rows: rows || []};
  }

  /* ------------------------------------------------------------------ one program, as the check-in shows it */
  const workflowOf = (cfg, pid) => {
    const pws = cfg.pws.filter(x => x.program === pid && !x.cohort);
    const pw = pws.find(x => x.active !== 'No') || pws[0];
    return pw ? pw.workflow : '';
  };
  const qslug = q => String(q).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
  function viewOf(M, pid) {
    const cfg = M.cfg, prog = cfg.programs.find(x => x.id === pid), wf = workflowOf(cfg, pid);
    if (!prog || !wf) return null;
    const steps = cfg.stages.filter(s => s.workflow === wf).map(s => {
      const rub = s.rubric ? cfg.rubrics.find(r => r.id === s.rubric) : null, a = M.ans['stage:' + s.id] || {};
      const asks = {};
      Object.keys(M.ans).forEach(k => { const p = 'stage:' + s.id + '|ask:'; if (k.indexOf(p) === 0 && M.ans[k].c) asks[k.slice(p.length)] = M.ans[k].c; });
      return {stage: s.id, name: str(s.name), kind: KIND_OF[s.type] || 'other', type: str(s.type), count: s.reviewers ? Number(s.reviewers) || null : null,
        scored: !!rub, rubricId: rub ? rub.id : '', rubric: rub ? str(rub.name) : '', scale: rub && rub.max ? Number(rub.max) || null : null,
        crit: rub ? cfg.crit.filter(c => c.rubric === rub.id).map(c => str(c.name)) : [],
        verdict: a.v || '', comment: a.c || '', asks,
        sharedWith: cfg.pws.filter(x => x.workflow === wf && x.program !== pid).map(x => x.program)};
    });
    const qs = ((M.seed.questions || {})[pid] || []).map(q => ({id: q.id, q: q.q, answer: (M.ans['program:' + pid + '|q:' + q.id] || {}).c || ''}));
    return {pid, name: str(prog.name), type: str(prog.type), workflow: wf, steps, qs};
  }
  // Which step is which stage: the links kept, then the same name, then in order
  function pair(steps, view, links) {
    const out = {}, used = new Set(), have = new Set(view.steps.map(v => v.stage));
    Object.entries(links || {}).forEach(([sid, st]) => { if (have.has(st) && !used.has(st) && steps.some(s => s.id === sid)) { out[sid] = st; used.add(st); } });
    steps.forEach(s => { if (out[s.id]) return; const v = view.steps.find(v => !used.has(v.stage) && v.name.trim().toLowerCase() === str(s.name).trim().toLowerCase()); if (v) { out[s.id] = v.stage; used.add(v.stage); } });
    const freeSteps = steps.filter(s => !out[s.id]), freeStages = view.steps.filter(v => !used.has(v.stage));
    // in order, but only while neither side has run out: a step left over is the check-in's own, a stage left over is setup's
    freeSteps.forEach((s, i) => { if (freeStages[i]) { out[s.id] = freeStages[i].stage; used.add(freeStages[i].stage); } });
    return out;
  }
  // A step's scored questions as one list, and back ("Group: item" for grouped ones)
  const critOf = s => (s.criteria || []).concat(...(s.groups || []).map(g => (g.items || []).map(x => `${g.label}: ${x}`)));
  function setCrit(s, list) {
    const labels = (s.groups || []).map(g => g.label), inG = (t, l) => t.indexOf(l + ': ') === 0;
    s.groups = (s.groups || []).map(g => Object.assign({}, g, {items: list.filter(t => inG(t, g.label)).map(t => t.slice(g.label.length + 2))}));
    s.criteria = list.filter(t => !labels.some(l => inG(t, l)));
  }

  /* ------------------------------------------------------------------ the record into a check-in profile */
  // profile: the check-in's saved profile (or its draft). Returns {profile, links}: the profile with everything the record
  // holds taken from the record, in the record's order; a stage with no step becomes one; a step with no stage is left out.
  function overlay(profile, view, links) {
    const p = clone(profile), lk = pair(p.steps || [], view, links), back = {};
    Object.entries(lk).forEach(([sid, st]) => { back[st] = sid; });
    p.name = view.name || p.name;
    if (view.type) p.kind = view.type;
    p.steps = view.steps.map(v => {
      const sid = back[v.stage];
      const s = sid ? clone((profile.steps || []).find(x => x.id === sid)) : {id: 'st-' + v.stage, who: [], outcomes: ['advance', 'decline'], conf: 'doc', src: []};
      if (!sid) lk[s.id] = v.stage;
      s.name = v.name; s.kind = v.kind; s.count = v.count;
      if (v.scored) { s.judge = 'scored'; s.rubric = v.rubric; s.scale = v.scale; setCrit(s, v.crit); }
      else if (s.judge === 'scored') { s.judge = 'unknown'; s.rubric = ''; s.scale = null; s.criteria = []; s.groups = []; }
      s.verdict = v.verdict; s.ok = v.verdict === 'yes'; s.comment = v.comment;
      s.asks = clone(v.asks);
      return s;
    });
    (p.questions || []).forEach(q => { const m = view.qs.find(x => x.q === q.q); if (m) q.answer = m.answer; });
    Object.keys(lk).forEach(k => { if (!p.steps.some(s => s.id === k)) delete lk[k]; });
    return {profile: p, links: lk};
  }

  /* ------------------------------------------------------------------ a check-in save into the record */
  // base: the profile the page was given (already overlaid), next: what it sends. Only what changed between the two is
  // written, so a page that's behind doesn't undo someone else's edit. Returns {edits, links}; edits are record-level:
  //   {set: [t, id, key, value]}  {add: [t, object]}  {del: [t, id]}  {ans: [key, {v?, c?}, label]}
  function editsFrom(M, view, base, next, links, now) {
    const cfg = M.cfg, edits = [], lk = Object.assign({}, links || {}), t0 = now || new Date().toISOString();
    const bStep = id => (base.steps || []).find(s => s.id === id);
    const set = (t, id, key, v, was) => { if (str(v) !== str(was)) edits.push({set: [t, id, key, str(v)]}); };
    const order = [];
    const critIds = rid => cfg.crit.filter(c => c.rubric === rid);
    const rubricByName = name => cfg.rubrics.find(r => str(r.name).trim().toLowerCase() === str(name).trim().toLowerCase());
    const rubricUse = rid => cfg.stages.filter(s => s.rubric === rid).length;
    function writeCrit(rid, list, was) {
      if (JSON.stringify(list) === JSON.stringify(was)) return;
      const rows = critIds(rid);
      if (rows.length === list.length) { rows.forEach((c, i) => set('crit', c.id, 'name', list[i], c.name)); return; }
      const keep = [], pool = rows.slice();
      list.forEach(name => { const i = pool.findIndex(c => c.name === name); keep.push(i >= 0 ? pool.splice(i, 1)[0] : null); });
      pool.forEach(c => edits.push({del: ['crit', c.id]}));
      keep.forEach((c, i) => {
        if (c) { if ((c._order || 0) !== i + 1) edits.push({set: ['crit', c.id, '_order', String(i + 1)]}); return; }
        const tmpl = rows[0] || {};
        edits.push({add: ['crit', {id: uid('rc'), rubric: rid, name: list[i], means: '', kind: tmpl.kind || 'Scale (1 to max)', weight: '1.00', _order: i + 1}]});
      });
    }
    (next.steps || []).forEach(s => {
      const b = bStep(s.id), stId = lk[s.id], st = stId && cfg.stages.find(x => x.id === stId);
      const scored = s.judge === 'scored', crit = critOf(s);
      if (!st) {                                       // a step the record doesn't have yet: a new stage
        const id = uid('ws');
        let rid = '';
        if (scored) {
          const r = s.rubric && rubricByName(s.rubric);
          if (r) rid = r.id;
          else {
            rid = uid('rub');
            edits.push({add: ['rubric', {id: rid, name: s.rubric || (s.name + ' rubric'), max: s.scale ? String(s.scale) : '', combine: '', status: 'Draft', version: '1', prev: ''}]});
            crit.forEach((name, i) => edits.push({add: ['crit', {id: uid('rc'), rubric: rid, name, means: '', kind: 'Scale (1 to max)', weight: '1.00', _order: i + 1}]}));
          }
        }
        edits.push({add: ['stage', {id, workflow: view.workflow, name: str(s.name), type: STYPE[s.kind] || '', rubric: rid, reviewers: s.count ? String(s.count) : '', active: 'Yes', starts: 'After the previous stage'}]});
        lk[s.id] = id; order.push(id);
        if (s.verdict || s.comment) edits.push({ans: ['stage:' + id, {v: s.verdict || '', c: s.comment || ''}, {type: 'Workflow Stage', rec: s.name, field: '(whole record)'}]});
        return;
      }
      order.push(st.id);
      if (!b) return;                                  // nothing to compare with: leave the record as it is
      set('stage', st.id, 'name', s.name, b.name);
      if (s.kind !== b.kind) set('stage', st.id, 'type', STYPE[s.kind] || '', st.type);
      if (str(s.count) !== str(b.count)) set('stage', st.id, 'reviewers', s.count ? String(s.count) : '', st.reviewers);
      const wasScored = b.judge === 'scored';
      if (!scored && wasScored) set('stage', st.id, 'rubric', '', st.rubric);
      if (scored) {
        let rid = st.rubric;
        const named = str(s.rubric) !== str(b.rubric) || !wasScored;
        if (named) {
          const r = s.rubric && rubricByName(s.rubric);
          if (r) rid = r.id;                                              // another rubric by that name: use it
          else if (rid && wasScored && rubricUse(rid) <= 1) set('rubric', rid, 'name', s.rubric, b.rubric);   // only this stage uses it: rename
          else {                                                          // shared, or none yet: a new one, with these questions
            rid = uid('rub');
            edits.push({add: ['rubric', {id: rid, name: s.rubric || (s.name + ' rubric'), max: s.scale ? String(s.scale) : '', combine: '', status: 'Draft', version: '1', prev: ''}]});
            crit.forEach((name, i) => edits.push({add: ['crit', {id: uid('rc'), rubric: rid, name, means: '', kind: 'Scale (1 to max)', weight: '1.00', _order: i + 1}]}));
          }
          if (rid !== st.rubric) set('stage', st.id, 'rubric', rid, st.rubric);
        }
        const fresh = edits.some(e => e.add && e.add[0] === 'rubric' && e.add[1].id === rid);
        if (!fresh && rid) {
          const r = cfg.rubrics.find(x => x.id === rid);
          if (str(s.scale) !== str(b.scale) && r) set('rubric', rid, 'max', s.scale ? String(s.scale) : '', r.max);
          writeCrit(rid, crit, rid === st.rubric && wasScored ? critOf(b) : critIds(rid).map(c => c.name));
        }
      }
      if ((s.verdict || '') !== (b.verdict || '') || (s.comment || '') !== (b.comment || '')) {
        const a = M.ans['stage:' + st.id] || {};
        edits.push({ans: ['stage:' + st.id, {v: (s.verdict || '') !== (b.verdict || '') ? s.verdict || '' : a.v || '', c: (s.comment || '') !== (b.comment || '') ? s.comment || '' : a.c || ''}, {type: 'Workflow Stage', rec: st.name, field: '(whole record)'}]});
      }
      const ak = Object.keys(Object.assign({}, s.asks || {}, b.asks || {}));
      ak.forEach(k => { const x = str((s.asks || {})[k]), y = str((b.asks || {})[k]); if (x !== y) edits.push({ans: ['stage:' + st.id + '|ask:' + k, {c: x}, {type: 'Workflow Stage', rec: st.name, field: 'Question: ' + k}]}); });
    });
    // stages whose step was removed
    (base.steps || []).forEach(b => { const st = lk[b.id] || (links || {})[b.id]; if (st && !(next.steps || []).some(s => s.id === b.id) && cfg.stages.some(x => x.id === st)) { edits.push({del: ['stage', st]}); delete lk[b.id]; } });
    // the order: the record follows the check-in's order of steps
    const was = cfg.stages.filter(s => s.workflow === view.workflow).map(s => s.id).filter(id => order.includes(id));
    if (JSON.stringify(was) !== JSON.stringify(order.filter(id => was.includes(id))) || order.some(id => !was.includes(id)))
      order.forEach((id, i) => edits.push({set: ['stage', id, '_seq', String(i + 1)]}));
    // open questions' answers
    (next.questions || []).forEach(q => {
      const m = view.qs.find(x => x.q === q.q), b = (base.questions || []).find(x => x.id === q.id);
      if (m && b && str(q.answer) !== str(b.answer)) edits.push({ans: ['program:' + view.pid + '|q:' + m.id, {c: str(q.answer)}, {type: 'Program', rec: view.name, field: 'Open question: ' + m.q}]});
    });
    Object.keys(lk).forEach(k => { if (!(next.steps || []).some(s => s.id === k)) delete lk[k]; });
    return {edits, links: lk, at: t0};
  }

  /* ------------------------------------------------------------------ record edits into setup rows */
  // rows: Map(doc id -> row doc) as saved. Returns [{set: [docId, row]} | {del: docId}] in setup's own row format.
  function rowOps(M, edits, rows, pid, at) {
    const E = M.E, out = new Map(), del = new Set();
    const tOf = t => E[t];
    const findRow = (t, id) => { const k = rowId(tOf(t).tab, id); return {k, row: out.get(k) || rows.get(k) || null}; };
    const colOf = (t, key) => {
      const e = tOf(t);
      if (key === '_seq') return 'Sequence';
      if (key === '_order') return 'Order';
      if (e.parent && e.parent.key === key) return e.parent.col;
      const f = e.fields.find(x => x.key === key); return f && f.col;
    };
    const maxN = tab => Math.max(0, ...[...rows.values()].concat([...out.values()]).filter(r => r.tab === tab).map(r => r.n || 0));
    edits.forEach(e => {
      if (e.set) {
        const [t, id, key, v] = e.set, {k, row} = findRow(t, id), col = colOf(t, key);
        if (!col) return;
        if (!row) { const o = (M.cfg[tOf(t).list] || []).find(x => x.id === id); if (!o) return; e = {add: [t, Object.assign({}, o, {[key]: v})]}; }
        else {
          const r = {tab: row.tab, id: row.id, h: (row.h || []).slice(), v: (row.v || []).slice(), n: row.n || 0, programId: pid};
          let i = r.h.indexOf(col); if (i < 0) { r.h.push(col); r.v.push(''); i = r.h.length - 1; }
          r.v[i] = v; out.set(k, r); return;
        }
      }
      if (e.add) {
        const [t, o] = e.add, en = tOf(t), cols = [en.idCol].concat(en.parent ? [en.parent.col] : [], en.fields.filter(f => f.col).map(f => f.col));
        const val = c => c === en.idCol ? o.id : en.parent && c === en.parent.col ? str(o[en.parent.key])
          : c === 'Sequence' ? str(o._seq || '') : c === 'Order' ? str(o._order || '') : str(o[(en.fields.find(f => f.col === c) || {}).key]);
        const k = rowId(en.tab, o.id);
        out.set(k, {tab: en.tab, id: o.id, h: cols, v: cols.map(val), n: maxN(en.tab) + 1, programId: pid});
        del.delete(k);
        return;
      }
      if (e.del) { const [t, id] = e.del, k = rowId(tOf(t).tab, id); out.delete(k); if (rows.has(k)) del.add(k); return; }
      if (e.ans) {
        const [key, a, l] = e.ans, k = rowId(ANS_TAB, key), cur = rows.get(k), was = cur ? rowObj(cur) : {};
        const said = a.v === undefined ? was['BiT Said'] || '' : a.v === 'yes' ? 'Yes' : a.v === 'no' ? 'No' : '';
        const cmt = a.c === undefined ? was.Comment || '' : a.c;
        const i = key.indexOf('|'), rk = i < 0 ? key : key.slice(0, i);
        out.set(k, {tab: ANS_TAB, id: key, h: ANS_HEADERS.slice(), v: [key, was.Program || pid, was['Record Type'] || l.type, rk, was.Record || l.rec, was.Field || l.field, said, cmt, at],
          n: cur ? cur.n || 0 : maxN(ANS_TAB) + 1, programId: pid});
      }
    });
    return [...out.entries()].map(([k, r]) => ({set: [k, r]})).concat([...del].map(k => ({del: k})));
  }

  /* ------------------------------------------------------------------ where the two disagree (before they share) */
  // ci: the check-in's own profile for the program (saved, or its draft). Returns a list of differences, each
  // {id, what, field, ci, setup, ciKey, setupKey, use: {ci: edits}} with the edits that would make the record take the check-in's value.
  function differences(M, pid, ci, links) {
    const view = viewOf(M, pid); if (!view || !ci) return [];
    const {profile: setupSide, links: lk} = overlay(ci, view, links);
    const out = [];
    const fmt = v => Array.isArray(v) ? v.join('; ') : v == null ? '' : String(v);
    const add = (id, what, ciV, suV, ciKey, setupKey, apply) => { if (fmt(ciV) !== fmt(suV)) out.push({id, what, ci: fmt(ciV), setup: fmt(suV), ciKey, setupKey, apply}); };
    const stLabel = (v, i) => `Step ${i + 1} · ${v.name || '(no name)'}`;
    // steps paired with stages
    const back = {}; Object.entries(lk).forEach(([sid, st]) => { back[st] = sid; });
    view.steps.forEach((v, i) => {
      const sid = back[v.stage], s = sid && (ci.steps || []).find(x => x.id === sid);
      const T = 'Workflow Stage:' + v.stage + '|';
      if (!s) { out.push({id: 'stage:' + v.stage, what: `${stLabel(v, i)}`, ci: '(not in the check-in)', setup: 'In program setup', ciKey: '', setupKey: 'Workflow Stage:' + v.stage, only: 'setup', stage: v.stage}); return; }
      const L = stLabel(v, i), shared = v.sharedWith;
      const mk = f => p => { const ss = p.steps.find(x => x.id === sid); f(ss); };
      add(sid + '.name', L + ' › Name', s.name, v.name, `s.${sid}.name`, T + 'Stage Name', mk(ss => { ss.name = s.name; }));
      add(sid + '.kind', L + ' › Kind of step', STYPE[s.kind] || s.kind, v.type, `s.${sid}.kind`, T + 'Stage Type', mk(ss => { ss.kind = s.kind; }));
      add(sid + '.count', L + ' › Reviewers', s.count == null ? '' : s.count, v.count == null ? '' : v.count, `s.${sid}.count`, T + 'Reviewers per Application', mk(ss => { ss.count = s.count; }));
      const sScored = s.judge === 'scored';
      add(sid + '.scored', L + ' › Scored with a rubric', sScored ? 'Yes' : 'No', v.scored ? 'Yes' : 'No', `s.${sid}.judge`, T + 'Rubric', mk(ss => { ss.judge = s.judge; if (sScored) { ss.rubric = s.rubric; ss.scale = s.scale; setCrit(ss, critOf(s)); } }));
      if (sScored && v.scored) {
        add(sid + '.rubric', L + ' › Rubric', s.rubric, v.rubric, `s.${sid}.rubric`, 'Rubric:' + v.rubricId + '|Rubric Name', mk(ss => { ss.rubric = s.rubric; }));
        add(sid + '.scale', L + ' › Score scale', s.scale == null ? '' : s.scale, v.scale == null ? '' : v.scale, `s.${sid}.scale`, 'Rubric:' + v.rubricId + '|Score Scale Maximum', mk(ss => { ss.scale = s.scale; }));
        add(sid + '.crit', L + ' › Questions they score', critOf(s), v.crit, `s.${sid}.criteria`, 'Rubric Criterion:' + v.rubricId, mk(ss => { setCrit(ss, critOf(s)); }));
      }
      add(sid + '.said', L + ' › BiT said', s.verdict || (s.ok ? 'yes' : ''), v.verdict, `s.${sid}.said`, 'ans:stage:' + v.stage, mk(ss => { ss.verdict = s.verdict || (s.ok ? 'yes' : ''); ss.ok = ss.verdict === 'yes'; }));
      add(sid + '.comment', L + ' › Comment', s.comment || '', v.comment, `s.${sid}.comment`, 'cmt:stage:' + v.stage, mk(ss => { ss.comment = s.comment || ''; }));
      Object.keys(Object.assign({}, s.asks || {}, v.asks)).forEach(k => add(sid + '.ask.' + k, L + ' › Question: ' + k.replace(/-/g, ' '), (s.asks || {})[k] || '', v.asks[k] || '', `s.${sid}.ask.${k}`, 'cmt:stage:' + v.stage + '|ask:' + k, mk(ss => { (ss.asks = ss.asks || {})[k] = (s.asks || {})[k] || ''; })));
      if (shared.length) out.filter(d => d.id.indexOf(sid + '.') === 0).forEach(d => { d.sharedWith = shared; });
    });
    // steps the record doesn't have
    (ci.steps || []).forEach((s, i) => { if (!lk[s.id]) out.push({id: 'step:' + s.id, what: `Step ${i + 1} · ${s.name || '(no name)'}`, ci: 'In the check-in', setup: '(not in program setup)', ciKey: 's.' + s.id, setupKey: '', only: 'ci', step: s.id}); });
    // open questions
    (ci.questions || []).forEach(q => { const m = view.qs.find(x => x.q === q.q); if (m) add('q.' + q.id, 'Open question · ' + q.q, q.answer || '', m.answer, 'q.' + q.id, 'cmt:program:' + pid + '|q:' + m.id, p => { const qq = p.questions.find(x => x.id === q.id); if (qq) qq.answer = q.answer || ''; }); });
    return out;
  }
  // The record taking the check-in's side of the chosen differences: the edits to write.
  function settle(M, pid, ci, links, chosenIds, now) {
    const view = viewOf(M, pid), {profile: base, links: lk} = overlay(ci, view, links), next = clone(base);
    const diffs = differences(M, pid, ci, links).filter(d => chosenIds.includes(d.id));
    diffs.forEach(d => {
      if (d.only === 'ci') { const s = (ci.steps || []).find(x => x.id === d.step), i = (ci.steps || []).indexOf(s); next.steps.splice(Math.min(i, next.steps.length), 0, clone(s)); }
      else if (d.only === 'setup') { const sid = Object.keys(lk).find(k => lk[k] === d.stage); next.steps = next.steps.filter(s => s.id !== sid); }
      else if (d.apply) d.apply(next);
    });
    return editsFrom(M, view, base, next, lk, now);
  }

  const API = {STYPE, KIND_OF, ANS_TAB, ANS_HEADERS, rowId, rowObj, recordOf, viewOf, pair, overlay, editsFrom, rowOps, differences, settle, critOf, setCrit, qslug};
  if (G && G.document) G.BITModel = API;
  if (typeof module === 'object' && module.exports) module.exports = API;
})(typeof window !== 'undefined' ? window : globalThis);
