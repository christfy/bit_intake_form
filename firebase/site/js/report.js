/* report.js: the BiT Intake & Review report, as tabs of rows. The same code builds the live Google Sheet (the
 * exportSheet function) and the Excel download, so the two always match.
 *
 * The sheet keeps to five tabs, each readable at a glance:
 *   Summary            one row per program: where each phase stands, setup's final answer, counts, the last change
 *   What changed       the change log, newest first: who, when, what, was and now, what else it affects
 *   Nos and comments   everything BiT said no to or commented on
 *   Still open         everything waiting on an answer
 *   Setup values       every field of every program's setup, with what the draft said and what BiT said
 * The download adds the data-model tabs (Program, Cohort, Workflow Stage...) for loading into Salesforce.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BITReport = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const PHASES = [['intake', 'Intake & Review'], ['participation', 'Program participation'], ['post', 'Post-participation'], ['tracking', 'Tracking']];
  const KIND = {edit: 'Edited', add: 'Added', remove: 'Removed', answer: 'BiT’s answer', final: 'Final answer', draft: 'New draft', import: 'Imported', comment: 'Comment'};
  const parse = s => { try { return typeof s === 'string' ? JSON.parse(s) : s; } catch (e) { return null; } };
  const str = v => v == null ? '' : String(v);
  // Times in Tulsa's time zone, as a person would write them
  function when(iso, withTime) {
    if (!iso) return '';
    const d = new Date(iso); if (isNaN(d)) return str(iso);
    try {
      return new Intl.DateTimeFormat('en-US', Object.assign({timeZone: 'America/Chicago', month: 'short', day: 'numeric', year: 'numeric'}, withTime ? {hour: 'numeric', minute: '2-digit'} : {})).format(d);
    } catch (e) { return d.toISOString().slice(0, withTime ? 16 : 10).replace('T', ' '); }
  }

  function build(data, opts) {
    opts = opts || {};
    const checkin = data.checkin || [], statuses = data.setupStatus || [], finals = data.finals || [];
    const changes = (data.changes || []).slice().sort((a, b) => str(b.at).localeCompare(str(a.at)));
    // Every program either page knows: the drafts first, in their order, then any added on the pages
    const progs = [], seen = new Set();
    const add = (id, name) => { if (!id || id.charAt(0) === '_' || seen.has(id)) return; seen.add(id); progs.push({id, name: name || id}); };
    (data.programs || []).forEach(p => add(p.id, p.name));
    checkin.forEach(d => add(d.programId, d.programName));
    statuses.forEach(s => add(s.programId, s.name));
    const nameOf = id => (progs.find(p => p.id === id) || {name: id}).name;
    // Comment threads (Firebase): one per item, with "resolved" / "reopened" markers among the comments
    const threads = new Map();
    (data.comments || []).slice().sort((a, b) => str(a.at).localeCompare(str(b.at))).forEach(c => {
      if (!threads.has(c.thread)) threads.set(c.thread, {id: c.thread, app: c.app, where: c.where, what: c.what, comments: [], resolved: false, programs: new Set()});
      const t = threads.get(c.thread);
      if (c.kind === 'resolved') t.resolved = true; else if (c.kind === 'reopened') t.resolved = false;
      else if (c.kind === 'comment' && !c.deleted) { t.comments.push(c); if (c.programId) t.programs.add(c.programId); t.what = c.what || t.what; }
    });
    const live = [...threads.values()].filter(t => t.comments.length);
    const threadWhere = t => t.app === 'setup' ? 'Program setup' : `${t.where || 'Check-in'} (check-in)`;
    const threadsOf = pid => live.filter(t => t.programs.has(pid));
    const ciDoc = (pid, ph) => checkin.find(d => d.programId === pid && (d.phase || 'intake') === ph);
    const statusOf = pid => statuses.find(s => s.programId === pid) || null;
    // BiT's Nos and comments in program setup, read from the answers as saved (setup's own summary is only as new as its
    // last save). Once the two versions share one record, a step's Yes, No and comment live there, so the check-in's lines
    // for its steps aren't listed again.
    const shared = !!(data.shared && data.shared.on), stabs = data.setupTabs || {};
    const T = name => { const t = stabs[name]; return !t ? [] : (t.rows || []).map(r => Object.fromEntries((t.headers || []).map((h, i) => [h, str(r[i])]))); };
    function recordRemarks(pid) {
      if (!stabs['BiT Answers']) return null;
      const pws = T('Program Workflow').filter(o => o.Program === pid), wfs = new Set(pws.map(o => o.Workflow).filter(Boolean));
      const stages = T('Workflow Stage').filter(o => wfs.has(o.Workflow)), rubs = new Set(stages.map(o => o.Rubric).filter(Boolean));
      const keys = new Set(['program:' + pid].concat(T('Cohort').filter(o => o.Program === pid).map(o => 'cohort:' + o['Cohort ID']), pws.map(o => 'pw:' + o['Program Workflow ID']),
        [...wfs].map(w => 'workflow:' + w), stages.map(o => 'stage:' + o['Workflow Stage ID']), [...rubs].map(r => 'rubric:' + r),
        T('Rubric Criterion').filter(o => rubs.has(o.Rubric)).map(o => 'crit:' + o['Criterion ID'])));
      return T('BiT Answers').filter(a => keys.has(a['Record Key']) && (a['BiT Said'] === 'No' || a.Comment)).map(a => ({no: a['BiT Said'] === 'No',
        text: `${a['Record Type']} · ${a.Record}${a.Field && a.Field !== '(whole record)' ? ' · ' + a.Field : ''}${a.Comment ? ': “' + a.Comment + '”' : ''}`}));
    }
    const setupWhere = shared ? 'Intake & Review (both versions)' : 'Program setup';
    const setupRemarks = pid => { const r = recordRemarks(pid); if (r) return r; const st = statusOf(pid); return st ? st.remarks || [] : []; };
    const ciRemarks = d => (d.comments || []).filter(t => !(shared && (d.phase || 'intake') === 'intake' && /^Step \d+: /.test(t)));
    const lastFinal = (app, pid, ph) => finals.filter(f => f.app === app && f.programId === pid && (!ph || (f.phase || 'intake') === ph))
      .sort((a, b) => str(b.at).localeCompare(str(a.at)))[0] || null;

    function phaseCell(pid, ph) {
      const d = ciDoc(pid, ph);
      if (!d) return 'Not started';
      const meta = parse(d.meta) || {}, st = meta.status || (d.kind === 'confirmed' ? 'confirmed' : d.kind === 'declined' ? 'declined' : 'progress');
      if (st === 'confirmed') return `Confirmed${meta.confirmedBy ? ' by ' + meta.confirmedBy : ''}, ${when(meta.at || d.at)}`;
      if (st === 'declined') return `Not yet${meta.confirmedBy ? ' (' + meta.confirmedBy + ')' : ''}, ${when(meta.at || d.at)}`;
      if (st === 'draft') return 'Not started';
      return `In progress, saved ${when(d.savedAt || d.at)}`;
    }

    const summary = {name: 'Summary', headers: ['Program'].concat(PHASES.map(p => p[1] + ' (check-in)'),
      ['Setup: final answer', 'Setup: records BiT said yes to', 'BiT said no or commented', 'Still open', 'Last change', 'Changed by']),
      widths: [26, 26, 26, 26, 26, 26, 16, 14, 12, 40, 18], rows: progs.map(p => {
        const st = statusOf(p.id), f = lastFinal('setup', p.id);
        const nos = setupRemarks(p.id).length + checkin.filter(d => d.programId === p.id).reduce((n, d) => n + ciRemarks(d).length, 0) + threadsOf(p.id).length;
        const open = (st ? (st.open || []).length : 0) + checkin.filter(d => d.programId === p.id).reduce((n, d) => n + (d.open || []).length, 0) + threadsOf(p.id).filter(t => !t.resolved).length;
        const last = changes.find(c => c.programId === p.id);
        return [p.name].concat(PHASES.map(ph => phaseCell(p.id, ph[0])),
          [f ? `${f.answer === 'no' ? 'Not yet' : 'Yes'}${f.confirmedBy ? ', ' + f.confirmedBy : ''}, ${when(f.at)}` : '—',
            st && st.total ? `${st.yes || 0} of ${st.total}` : '—', String(nos), String(open),
            last ? `${when(last.at, true)}: ${last.what}` : '—', last ? str(last.by || last.byEmail) : '']);
      })};

    const changed = {name: 'What changed', headers: ['When', 'Who', 'Program', 'Where', 'What', 'Was', 'Now', 'Also affects', 'Kind'],
      widths: [20, 16, 22, 18, 46, 28, 28, 26, 12], rows: changes.map(c => [when(c.at, true), str(c.by || c.byEmail), str(c.programName || nameOf(c.programId)), str(c.where),
        str(c.what), str(c.from), str(c.to), (c.affects || []).join(', '), KIND[c.kind] || str(c.kind)])};

    const nos = {name: 'Nos and comments', headers: ['Program', 'Where', 'BiT said', 'What and why'], widths: [24, 22, 10, 90], rows: []};
    const open = {name: 'Still open', headers: ['Program', 'Where', 'Waiting on'], widths: [24, 22, 100], rows: []};
    progs.forEach(p => {
      const st = statusOf(p.id);
      setupRemarks(p.id).forEach(r => nos.rows.push([p.name, setupWhere, r.no ? 'No' : 'Comment', str(r.text)]));
      if (st) (st.open || []).forEach(o => open.rows.push([p.name, 'Program setup', str(o)]));
      PHASES.forEach(([ph, label]) => {
        const d = ciDoc(p.id, ph); if (!d) return;
        ciRemarks(d).forEach(t => nos.rows.push([p.name, label + ' (check-in)', / — No\b/.test(t) ? 'No' : / — Yes\b/.test(t) ? 'Yes' : 'Comment', str(t)]));
        (d.open || []).forEach(o => open.rows.push([p.name, label + ' (check-in)', str(o)]));
      });
      threadsOf(p.id).forEach(t => {
        nos.rows.push([p.name, threadWhere(t), t.resolved ? 'Comment, resolved' : 'Comment',
          `${str(t.what)}: ` + t.comments.map(c => `${str(c.by || c.byEmail)} (${when(c.at, true)}): ${str(c.text)}`).join(' / ')]);
        if (!t.resolved) { const l = t.comments[t.comments.length - 1]; open.rows.push([p.name, threadWhere(t), `Comments on ${str(t.what)}, last from ${str(l.by || l.byEmail)}: ${str(l.text)}`]); }
      });
    });

    const values = {name: 'Setup values', headers: ['Program', 'Level', 'Record', 'Field', 'Value', 'The draft said', 'BiT said', 'Comment', 'Shared with'],
      widths: [22, 16, 30, 28, 36, 28, 10, 36, 26], rows: []};
    progs.forEach(p => { const st = statusOf(p.id); if (st) (st.values || []).forEach(r => values.rows.push([p.name].concat(r.map(str)))); });

    const tabs = [summary, changed, nos, open, values];
    if (opts.download && data.setupTabs && data.setupSchema) {
      const ents = data.setupSchema.entities;
      (data.setupSchema.order || Object.keys(ents)).forEach(t => {
        const e = ents[t], tab = data.setupTabs[e.tab];
        if (tab) tabs.push({name: e.tab, headers: tab.headers.slice(), rows: tab.rows.map(r => r.map(str)), model: true});
      });
    }
    tabs.forEach(t => { t.updated = new Date().toISOString(); });
    return tabs;
  }

  return {build, when};
});
