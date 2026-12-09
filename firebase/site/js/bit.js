/* bit.js: the Firebase side of the BiT Intake & Review site.
 *
 * Every page loads it. It signs people in with an email link and checks they are on the team's list (the `people`
 * collection). On the check-in and setup pages it also stands in for their old server: the pages still call
 * /api/programs, /api/submit and /api/setup exactly as they did on Vercel, and this script answers those calls from
 * Firestore instead of the Google Sheet. While it saves, it compares what was there with what is being saved and keeps
 * a change log (who, when, what, was and now, what else it affects), which the What changed page and the report read.
 *
 * Firestore, one document per:
 *   people/{email}            someone on the list: name, role (editor or admin), active
 *   drafts/{checkin|setup}    the drafts both pages start from (JSON text), written by the loadDrafts function
 *   checkin/{key}             one program and phase of the check-in (key: program ID, or program:phase)
 *   checkin_triage/latest     the quick checks on the portfolio page
 *   setup/{tab~id}            one row of a program setup tab: a data-model record, an option, an answer, a draft marker
 *   setup_status/{program}    a program's setup summary for the report: open items, BiT's Nos and comments, values
 *   finals/{auto}             a final Yes or No, from either page
 *   changes/{auto}            the change log
 *   config/export             which Google Sheet the report goes to, and when it last went
 */
(function () {
  'use strict';
  const SDK_VERSION = '12.11.0';
  const BIT = window.BIT = window.BIT || {};
  const realFetch = window.fetch.bind(window);
  const now = () => new Date().toISOString();
  const parse = s => { try { return typeof s === 'string' ? JSON.parse(s) : s; } catch (e) { return null; } };
  const arr = v => Array.isArray(v) ? v.map(x => String(x == null ? '' : x)) : [];
  const clean = o => JSON.parse(JSON.stringify(o));                       // Firestore refuses undefined
  const PAGE = location.pathname.replace(/index\.html$/, '');
  const IS_HOME = PAGE === '/' || PAGE === '';

  // A stand-in for Firebase, for trying the site on this computer (firebase/test/server.js). Never on a real address.
  const FAKE = (() => {
    try {
      if (!/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) return false;
      if (/[?&]fake\b/.test(location.search)) sessionStorage.setItem('bit:fake', '1');
      return sessionStorage.getItem('bit:fake') === '1';
    } catch (e) { return false; }
  })();
  BIT.fake = FAKE;

  let F = null, app = null, auth = null, db = null, fns = null;
  BIT.me = null;

  async function loadSDK() {
    if (FAKE) return (await import('/__test__/fake-sdk.js')).default;
    const base = `https://www.gstatic.com/firebasejs/${SDK_VERSION}/`;
    const mods = await Promise.all(['firebase-app.js', 'firebase-auth.js', 'firebase-firestore.js', 'firebase-functions.js'].map(f => import(base + f)));
    return Object.assign({}, ...mods);
  }
  // Firebase Hosting serves the project's web settings at this address, so nothing needs filling in by hand.
  async function firebaseConfig() {
    if (window.BIT_CONFIG) return window.BIT_CONFIG;
    try { const r = await realFetch('/__/firebase/init.json', {cache: 'no-store'}); if (r.ok) return await r.json(); } catch (e) {}
    return null;
  }

  let resolveReady, rejectReady;
  BIT.ready = new Promise((res, rej) => { resolveReady = res; rejectReady = rej; });
  BIT.ready.catch(() => {});
  BIT.state = 'starting';     // starting | no_config | signin | not_listed | ready | error

  async function start() {
    try {
      F = await loadSDK();
      const cfg = await firebaseConfig();
      if (!cfg) { fail('no_config'); return; }
      app = F.initializeApp(cfg);
      auth = F.getAuth(app); db = F.getFirestore(app); fns = F.getFunctions(app);
      BIT.F = F; BIT.db = db;
      if (IS_HOME) await finishLinkIfAny();
      let first = true;
      F.onAuthStateChanged(auth, async user => {
        if (!first) { if (!user && !IS_HOME) location.replace('/'); return; }
        first = false;
        if (!user) { fail('signin'); return; }
        const email = String(user.email || '').toLowerCase();
        let person = null;
        try { const d = await F.getDoc(F.doc(db, 'people', email)); person = d.exists() ? d.data() : null; } catch (e) { person = null; }
        if (!person || person.active === false) { BIT.me = {email, name: '', role: ''}; fail('not_listed'); return; }
        BIT.me = {email, name: person.name || email.split('@')[0], role: person.role || 'editor', uid: user.uid};
        BIT.state = 'ready';
        resolveReady(BIT.me);
        watchRemote();
        document.dispatchEvent(new CustomEvent('bit:ready', {detail: BIT.me}));
      });
    } catch (e) {
      console.error(e); fail('error', e);
    }
  }
  function fail(state, err) {
    BIT.state = state; BIT.error = err || null;
    rejectReady(Object.assign(new Error(state), {code: state}));
    document.dispatchEvent(new CustomEvent('bit:state', {detail: state}));
    // The working pages need someone signed in: send them to the front door, which brings them back afterwards
    if (!IS_HOME && (state === 'signin' || state === 'not_listed')) location.replace('/?next=' + encodeURIComponent(location.pathname + location.search + location.hash));
  }

  /* ============================================================ signing in with an email link */
  const MAIL_KEY = 'bit:signin-email';
  BIT.sendLink = async (email, next) => {
    email = String(email || '').trim().toLowerCase();
    const url = location.origin + '/?finish=1' + (next ? '&next=' + encodeURIComponent(next) : '');
    await F.sendSignInLinkToEmail(auth, email, {url, handleCodeInApp: true});
    try { localStorage.setItem(MAIL_KEY, email); } catch (e) {}
  };
  BIT.needsEmailToFinish = false;
  async function finishLinkIfAny() {
    if (!F.isSignInWithEmailLink(auth, location.href)) return;
    let email = '';
    try { email = localStorage.getItem(MAIL_KEY) || ''; } catch (e) {}
    if (!email) { BIT.needsEmailToFinish = true; return; }      // opened on another device: the home page asks for it
    try { await BIT.finishLink(email); }
    catch (e) {                                                   // expired or already used: the home page says so
      BIT.linkError = e;
      const next = new URLSearchParams(location.search).get('next');
      history.replaceState(null, '', '/' + (next ? '?next=' + encodeURIComponent(next) : ''));
    }
  }
  BIT.finishLink = async email => {
    await F.signInWithEmailLink(auth, String(email).trim().toLowerCase(), location.href);
    try { localStorage.removeItem(MAIL_KEY); } catch (e) {}
    BIT.needsEmailToFinish = false;
    const next = new URLSearchParams(location.search).get('next');
    history.replaceState(null, '', '/' + (next ? '?next=' + encodeURIComponent(next) : ''));
  };
  BIT.signOut = async () => { await F.signOut(auth); location.replace('/'); };
  BIT.call = async (name, data) => (await F.httpsCallable(fns, name)(data || {})).data;

  /* ============================================================ small Firestore helpers */
  const col = name => F.collection(db, name);
  const ref = (name, id) => F.doc(db, name, id);
  async function all(name) { const s = await F.getDocs(col(name)); const out = []; s.forEach(d => out.push(Object.assign({_id: d.id}, d.data()))); return out; }
  async function one(name, id) { const d = await F.getDoc(ref(name, id)); return d.exists() ? d.data() : null; }
  async function commit(ops) {                       // [{set: [ref, data]} | {del: ref}], in batches Firestore accepts
    for (let i = 0; i < ops.length; i += 400) {
      const b = F.writeBatch(db);
      ops.slice(i, i + 400).forEach(o => { if (o.set) b.set(o.set[0], clean(o.set[1])); else if (o.del) b.delete(o.del); });
      await b.commit();
    }
  }
  const stamp = o => Object.assign(o, {by: BIT.me.name, byEmail: BIT.me.email, savedAt: now()});
  BIT.all = all; BIT.one = one; BIT.ref = ref; BIT.commit = commit; BIT.col = col;

  const DRAFTS = {};
  async function draft(name) {
    if (DRAFTS[name]) return DRAFTS[name];
    const d = await one('drafts', name);
    if (!d || !d.json) return null;
    return (DRAFTS[name] = parse(d.json));
  }
  BIT.draft = draft;

  /* ============================================================ the change log */
  // Edits arrive as the page autosaves, about a second after each keystroke. They are held here and written as one
  // entry per field once that field has been left alone for a while, so typing "Reviewers" is one change, not nine.
  const HOLD_MS = 12000;
  const pending = new Map();
  let holdTimer = null;
  function note(c) {
    // c: {app, programId, programName, where, key, what, from, to, kind, affects}
    const k = [c.app, c.programId, c.key].join('|'), was = pending.get(k);
    if (was) { was.to = c.to; was.at = now(); was.what = c.what || was.what; if (c.kind === 'remove' && was.kind === 'add') pending.delete(k); }
    else pending.set(k, Object.assign({at: now()}, c));
    clearTimeout(holdTimer); holdTimer = setTimeout(flushChanges, HOLD_MS);
  }
  BIT.flushChanges = flushChanges;
  async function flushChanges() {
    clearTimeout(holdTimer);
    if (!pending.size || !BIT.me) return;
    const items = [...pending.values()].filter(c => c.kind === 'add' || c.kind === 'remove' || c.kind === 'final' || c.kind === 'draft' || c.kind === 'import' || String(c.from) !== String(c.to));
    pending.clear();
    const ops = items.map(c => ({set: [F.doc(col('changes')), stamp({at: c.at, app: c.app, programId: c.programId || '', programName: c.programName || '', where: c.where || '',
      key: c.key || '', phase: c.phase || '', what: c.what || '', from: String(c.from == null ? '' : c.from).slice(0, 4000), to: String(c.to == null ? '' : c.to).slice(0, 4000),
      kind: c.kind || 'edit', affects: arr(c.affects)})]}));
    try { await commit(ops); } catch (e) { console.warn('change log not saved', e); items.forEach(c => pending.set([c.app, c.programId, c.key].join('|'), c)); }
  }
  addEventListener('pagehide', () => { flushChanges(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushChanges(); });

  /* ============================================================ the pages' /api calls, answered from Firestore */
  const reply = (status, body) => new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json'}});
  window.fetch = function (input, init) {
    let u;
    try { u = new URL(typeof input === 'string' ? input : input.url, location.href); } catch (e) { return realFetch(input, init); }
    if (u.origin !== location.origin || u.pathname.indexOf('/api/') !== 0) return realFetch(input, init);
    return api(u, init || {});
  };
  async function api(u, init) {
    try { await BIT.ready; } catch (e) { return reply(401, {error: 'signin'}); }
    const method = String(init.method || 'GET').toUpperCase();
    let body = null;
    try { body = init.body ? JSON.parse(init.body) : null; } catch (e) { return reply(400, {error: 'bad_json'}); }
    try {
      if (u.pathname === '/api/auth') return reply(200, {ok: true});
      if (u.pathname === '/api/programs' && method === 'GET') return reply(...await programsGet());
      if (u.pathname === '/api/submit' && method === 'POST') return reply(...await submit(body));
      if (u.pathname === '/api/setup' && method === 'GET') return reply(...await setupGet());
      if (u.pathname === '/api/setup' && method === 'POST') return reply(...await setupPost(body));
      return reply(404, {error: 'not_found'});
    } catch (e) {
      console.error(e);
      const code = e && e.code ? String(e.code).replace(/^firestore\//, '') : 'failed';
      return reply(code === 'permission-denied' ? 403 : 503, {error: code === 'permission-denied' ? 'forbidden' : 'unreachable'});
    }
  }

  /* ----- the check-in form */
  const PHASE_NAMES = {intake: 'Intake & Review', participation: 'Program participation', post: 'Post-participation', tracking: 'Tracking'};
  const keyOf = p => (!p.phase || p.phase === 'intake') ? String(p.programId) : p.programId + ':' + p.phase;
  const CI = {};          // the last saved document per key, to compare the next save with
  let TRI_PREV = null;
  async function programsGet() {
    const data = await draft('checkin');
    if (!data) return [503, {error: 'no_drafts'}];
    const latest = {};
    (await all('checkin')).forEach(v => {
      CI[v._id] = v;
      latest[v._id] = {kind: v.kind || 'autosave', phase: v.phase || 'intake', at: v.at || '', confirmedBy: v.confirmedBy || '', role: v.role || '', profile: parse(v.profile), meta: parse(v.meta)};
    });
    TRI_PREV = await one('checkin_triage', 'latest');
    const triage = TRI_PREV ? {at: TRI_PREV.at, signups: TRI_PREV.signups || [], dormant: TRI_PREV.dormant || []} : null;
    BIT.ciLoaded = true;
    return [200, {data, latest, triage, sheet: 'ok'}];
  }
  async function submit(p) {
    if (!p || !p.kind) return [400, {error: 'bad_kind'}];
    if (p.kind === 'triage') return triage(p);
    if (!p.programId) return [400, {error: 'bad_program'}];
    const key = keyOf(p), prev = CI[key] || null, phase = p.phase || 'intake';
    const ctx = {app: 'checkin', programId: p.programId, programName: p.programName || '', where: p.phaseName || PHASE_NAMES[phase] || phase, phase};
    const final = p.kind === 'confirmed' || p.kind === 'declined';
    const doc = stamp({kind: final ? p.kind : 'autosave', programId: p.programId, programName: p.programName || '', phase, phaseName: ctx.where, at: p.at || now(),
      profile: JSON.stringify(p.profile || null), meta: JSON.stringify(p.meta || null), flat: JSON.stringify(p.flat || null),
      summary: String(p.summary || ''), changes: arr(p.changes), open: arr(p.open), comments: arr(p.comments),
      confirmedBy: final ? (p.confirmedBy || '') : (prev && prev.confirmedBy) || '', role: final ? (p.role || '') : (prev && prev.role) || '', note: final ? (p.note || '') : (prev && prev.note) || ''});
    const ops = [{set: [ref('checkin', key), doc]}];
    if (final) ops.push({set: [F.doc(col('finals')), stamp({app: 'checkin', programId: p.programId, programName: p.programName || '', phase, where: ctx.where, at: p.at || now(),
      answer: p.kind === 'confirmed' ? 'yes' : 'no', confirmedBy: p.confirmedBy || '', role: p.role || '', note: p.note || '', summary: String(p.summary || ''),
      changes: arr(p.changes), open: arr(p.open), comments: arr(p.comments), payload: JSON.stringify(p).slice(0, 600000)})]});
    await commit(ops);
    // what changed since the last save (or since the draft, the first time)
    const before = (prev && parse(prev.flat)) || p.flatPrev || p.flatBase || null;
    if (p.flat && before) logFlat(before, p.flat, ctx);
    if (final) { note(Object.assign({}, ctx, {key: 'final:' + phase + ':' + now(), kind: 'final', what: `Final answer for ${ctx.where}`, from: '', to: (p.kind === 'confirmed' ? 'Yes, confirmed' : 'Not yet') + (p.confirmedBy ? ` (${p.confirmedBy})` : '') + (p.note ? `: ${p.note}` : '')})); await flushChanges(); }
    CI[key] = doc;
    return [200, {ok: true}];
  }
  // The page sends its form flattened: {path: {l: label, v: value, t: kind}}. Items (a step, a rule) also have an entry
  // of their own (t: 'item'), so adding or removing one is one change rather than one per field.
  function logFlat(a, b, ctx) {
    const keys = new Set(Object.keys(a).concat(Object.keys(b)));
    const items = new Set([...keys].filter(k => (a[k] || b[k]).t === 'item' && (!a[k] || !b[k])));
    const inItem = k => [...items].some(i => k !== i && k.indexOf(i + '.') === 0);
    keys.forEach(k => {
      if (inItem(k)) return;
      const x = a[k], y = b[k], e = x || y;
      if (e.t === 'item') { if (!x) note(Object.assign({}, ctx, {key: k, kind: 'add', what: 'Added ' + y.l, from: '', to: y.v || ''})); else if (!y) note(Object.assign({}, ctx, {key: k, kind: 'remove', what: 'Removed ' + x.l, from: x.v || '', to: ''})); return; }
      const from = x ? x.v : '', to = y ? y.v : '';
      if (String(from) === String(to)) return;
      note(Object.assign({}, ctx, {key: k, kind: e.t === 'answer' ? 'answer' : 'edit', what: (y || x).l, from, to}));
    });
  }
  async function triage(p) {
    const doc = stamp({at: p.at || now(), signups: (p.signups || []).map(x => ({id: String(x.id), name: String(x.name || ''), answer: String(x.answer || '')})),
      dormant: (p.dormant || []).map(x => ({id: String(x.id), name: String(x.name || ''), answer: String(x.answer || '')}))});
    await commit([{set: [ref('checkin_triage', 'latest'), doc]}]);
    const was = {};
    ['signups', 'dormant'].forEach(g => ((TRI_PREV && TRI_PREV[g]) || []).forEach(x => { was[g + ':' + x.id] = x.answer; }));
    ['signups', 'dormant'].forEach(g => doc[g].forEach(x => {
      const k = g + ':' + x.id;
      if ((was[k] || '') !== x.answer) note({app: 'checkin', programId: '_portfolio', programName: 'Other forms and programs', where: 'Quick checks', key: k, kind: 'answer', what: `Quick check · ${x.name}`, from: was[k] || '', to: x.answer});
    }));
    TRI_PREV = doc;
    return [200, {ok: true}];
  }

  /* ----- program setup: one Firestore document per tab row, saved the way the Apps Script saved the sheet */
  const SROWS = new Map();                    // document ID -> {tab, id, h, v, n, ...}
  let setupWatched = false;
  const slug = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const rowId = (tab, id) => slug(tab) + '~' + encodeURIComponent(String(id));
  const cellOf = v => v == null ? '' : String(v);
  const rowObj = r => { const o = {}; (r.h || []).forEach((h, i) => { o[h] = cellOf((r.v || [])[i]); }); return o; };
  function tabsFromRows() {
    const tabs = {};
    [...SROWS.values()].sort((a, b) => (a.n || 0) - (b.n || 0)).forEach(r => {
      const t = tabs[r.tab] = tabs[r.tab] || {headers: [], rows: [], objs: []};
      (r.h || []).forEach(h => { if (t.headers.indexOf(h) < 0) t.headers.push(h); });
      t.objs.push(rowObj(r));
    });
    Object.values(tabs).forEach(t => { t.rows = t.objs.map(o => t.headers.map(h => o[h] == null ? '' : o[h])); delete t.objs; });
    return tabs;
  }
  async function loadSetup() {
    SROWS.clear();
    (await all('setup')).forEach(r => SROWS.set(r._id, r));
  }
  async function setupGet() {
    const seed = await draft('setup');
    if (!seed) return [503, {error: 'no_drafts'}];
    await loadSetup();
    const log = {};
    (await all('finals')).filter(f => f.app === 'setup').sort((a, b) => String(a.at).localeCompare(String(b.at))).forEach(f => {
      log[f.programId] = {at: f.at, answer: f.answer === 'no' ? 'Not yet (BiT said no)' : 'Confirmed', by: f.confirmedBy || '', role: f.role || '', note: f.note || ''};
    });
    if (!setupWatched) { setupWatched = true; watchSetup(); }
    BIT.setupLoaded = true;
    return [200, {seed, tabs: tabsFromRows(), log, sheet: 'ok'}];
  }
  // Keep the copy current, so a save compares with what others saved meanwhile
  function watchSetup() {
    F.onSnapshot(col('setup'), snap => {
      snap.docChanges().forEach(ch => { if (ch.type === 'removed') SROWS.delete(ch.doc.id); else SROWS.set(ch.doc.id, Object.assign({_id: ch.doc.id}, ch.doc.data())); });
    }, () => {});
  }
  async function setupPost(p) {
    if (!p || !p.kind) return [400, {error: 'bad_kind'}];
    const ops = [];
    if (p.kind === 'setup-status') {
      Object.entries(p.statuses || {}).forEach(([pid, st]) => statusOp(ops, pid, st));
      if (ops.length) await commit(ops);
      return [200, {ok: true}];
    }
    const ctx = {app: 'setup', programId: p.programId || '', programName: p.programName || '', where: 'Program setup'};
    (p.tabs || []).forEach(t => tabOps(ops, t, p, ctx));
    if (p.status && p.programId) statusOp(ops, p.programId, p.status);
    if (p.kind === 'setup-confirm') {
      ops.push({set: [F.doc(col('finals')), stamp({app: 'setup', programId: p.programId, programName: p.programName || '', phase: 'intake', where: 'Program setup', at: p.at || now(),
        answer: p.answer === 'no' ? 'no' : 'yes', confirmedBy: p.confirmedBy || '', role: p.role || '', note: p.note || '', summary: String(p.summary || ''),
        changes: arr(p.changes), open: arr(p.open), comments: arr(p.comments), payload: JSON.stringify(p.export || {}).slice(0, 600000)})]});
      note(Object.assign({}, ctx, {key: 'final:' + now(), kind: 'final', what: 'Final answer for the setup', from: '', to: (p.answer === 'no' ? 'Not yet' : 'Yes, confirmed') + (p.confirmedBy ? ` (${p.confirmedBy})` : '') + (p.note ? `: ${p.note}` : '')}));
    }
    if (ops.length) await commit(ops);
    if (p.kind === 'setup-confirm' || p.kind === 'setup-seed') await flushChanges();
    return [200, {ok: true}];
  }
  const STATUS = {};
  function statusOp(ops, pid, st) {
    const j = JSON.stringify(st || {});
    if (STATUS[pid] === j) return;
    STATUS[pid] = j;
    ops.push({set: [ref('setup_status', pid), stamp({programId: pid, programName: (st && st.name) || pid, json: j, at: now()})]});
  }
  // The Apps Script's rules for one tab: rows matched on the first column and replaced; new ones at the bottom.
  // scope {column, values}: rows in scope that weren't sent were removed on the page, so they go here too.
  // onlyIfEmpty: write only into an empty tab. addOnly: add new IDs, leave existing rows alone.
  function tabOps(ops, t, p, ctx) {
    if (!t || !t.name || !Array.isArray(t.headers) || !t.headers.length) return;
    const existing = [...SROWS.values()].filter(r => r.tab === t.name).sort((a, b) => (a.n || 0) - (b.n || 0));
    if (t.onlyIfEmpty && existing.length) return;
    const key = t.headers[0];
    const incoming = new Map();
    (t.rows || []).forEach(r => { const o = {}; t.headers.forEach((h, i) => { o[h] = cellOf(r[i]); }); incoming.set(String(o[key]), o); });
    const scope = t.scope && t.scope.column ? {column: t.scope.column, values: (t.scope.values || []).map(String)} : null;
    const out = [], removed = [];
    existing.forEach(r => {
      const o = rowObj(r), id = String(r.id);
      if (incoming.has(id)) { out.push({id, o: t.addOnly ? o : Object.assign({}, o, incoming.get(id)), was: o}); incoming.delete(id); return; }
      if (scope && scope.values.indexOf(String(o[scope.column])) >= 0) { removed.push(r); return; }
      out.push({id, o, was: o, untouched: true});
    });
    incoming.forEach((o, id) => out.push({id, o, was: null}));
    const describe = (p.describe || {})[t.name] || {}, cols = ((p.describe || {})._cols || {})[t.name] || {}, skip = new Set(((p.describe || {})._skip || {})[t.name] || []);
    out.forEach((r, n) => {
      const headers = t.headers.concat(Object.keys(r.o).filter(h => t.headers.indexOf(h) < 0));
      const cur = SROWS.get(rowId(t.name, r.id));
      const same = cur && cur.n === n && JSON.stringify(cur.h) === JSON.stringify(headers) && JSON.stringify(cur.v) === JSON.stringify(headers.map(h => cellOf(r.o[h])));
      if (same || r.untouched && cur && cur.n === n) return;
      const doc = stamp({tab: t.name, id: r.id, h: headers, v: headers.map(h => cellOf(r.o[h])), n, programId: ctx.programId});
      ops.push({set: [ref('setup', rowId(t.name, r.id)), doc]});
      SROWS.set(rowId(t.name, r.id), Object.assign({_id: rowId(t.name, r.id)}, doc));
      if (!r.untouched && p.kind !== 'setup-seed') logRow(t, r.id, r.was, r.o, describe[r.id], cols, skip, ctx);
    });
    removed.forEach(r => {
      ops.push({del: ref('setup', r._id)}); SROWS.delete(r._id);
      if (p.kind !== 'setup-seed') logRow(t, r.id, rowObj(r), null, describe[r.id], cols, skip, ctx);
    });
  }
  function logRow(t, id, was, now_, d, cols, skip, ctx) {
    d = d || {};
    const c = Object.assign({}, ctx, {affects: d.affects || []});
    if (d.program) { c.programId = d.program; c.programName = d.programName || c.programName; }
    if (t.name === 'BiT Answers') {
      const o = now_ || was, what = `${o.Record || o['Record Key'] || id}${o.Field && o.Field !== '(whole record)' ? ' › ' + o.Field : ''}`;
      const a = was || {}, b = now_ || {};
      if ((a['BiT Said'] || '') !== (b['BiT Said'] || '')) note(Object.assign({}, c, {key: 'ans:' + id, kind: 'answer', what: what + ' · BiT said', from: a['BiT Said'] || '', to: b['BiT Said'] || ''}));
      if ((a.Comment || '') !== (b.Comment || '')) note(Object.assign({}, c, {key: 'cmt:' + id, kind: 'answer', what: what + ' · comment', from: a.Comment || '', to: b.Comment || ''}));
      return;
    }
    if (t.name === 'Setup Meta') {
      if (now_ && (!was || was.Value !== now_.Value)) note(Object.assign({}, c, {programId: id, programName: d.programName || c.programName, key: 'draft:' + id, kind: 'draft', what: 'Loaded a newer draft', from: was ? was.Value : '', to: now_.Value}));
      return;
    }
    const name = d.what || nameIn(now_ || was) || id;
    if (!was) { note(Object.assign({}, c, {key: t.name + ':' + id, kind: 'add', what: `Added ${d.level || t.name}: ${name}`, from: '', to: ''})); return; }
    if (!now_) { note(Object.assign({}, c, {key: t.name + ':' + id, kind: 'remove', what: `Removed ${d.level || t.name}: ${name}`, from: '', to: ''})); return; }
    Object.keys(Object.assign({}, was, now_)).forEach(h => {
      if (skip.has(h) || h === t.headers[0]) return;
      const x = cellOf(was[h]), y = cellOf(now_[h]);
      if (x === y) return;
      note(Object.assign({}, c, {key: t.name + ':' + id + '|' + h, kind: 'edit', what: `${name} › ${cols[h] || h}`, from: (d.show && d.show[h] && d.show[h][x]) || x, to: (d.show && d.show[h] && d.show[h][y]) || y}));
    });
  }
  const nameIn = o => { if (!o) return ''; const k = Object.keys(o).find(h => / Name$/.test(h)); return k ? o[k] : ''; };

  /* ============================================================ someone else saved: say so */
  const loadedAt = now();
  function watchRemote() {
    const app_ = /^\/checkin\//.test(PAGE) ? 'checkin' : /^\/setup\//.test(PAGE) ? 'setup' : '';
    if (!app_) return;
    const seen = new Set();
    F.onSnapshot(F.query(col('changes'), F.orderBy('at', 'desc'), F.limit(25)), snap => {
      const mine = [];
      snap.forEach(d => { const c = d.data(); if (seen.has(d.id)) return; seen.add(d.id); if (c.app === app_ && c.byEmail !== BIT.me.email && String(c.savedAt || c.at) > loadedAt) mine.push(c); });
      if (mine.length) showNotice(mine);
    }, () => {});
  }
  let noticeEl = null;
  function showNotice(list) {
    const who = [...new Set(list.map(c => c.by || c.byEmail))].join(', '), progs = [...new Set(list.map(c => c.programName).filter(Boolean))].join(', ');
    if (!noticeEl) {
      noticeEl = document.createElement('div');
      noticeEl.setAttribute('role', 'status');
      noticeEl.style.cssText = 'position:fixed;z-index:60;left:50%;transform:translateX(-50%);bottom:max(16px,env(safe-area-inset-bottom,0px));max-width:min(640px,calc(100vw - 32px));display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:10px 14px;border-radius:12px;background:var(--sh-ink,#141d27);color:var(--sh-sheet,#fff);font:14px/1.4 var(--sh-f-body,system-ui);box-shadow:0 6px 24px rgba(0,0,0,.25)';
      document.body.appendChild(noticeEl);
    }
    noticeEl.innerHTML = '';
    const span = document.createElement('span'); span.style.flex = '1 1 240px';
    span.textContent = `${who} saved changes${progs ? ' to ' + progs : ''}. Reload to see them.`;
    const btn = (label, fn) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.style.cssText = 'border:1px solid currentColor;background:none;color:inherit;border-radius:8px;padding:5px 10px;font:inherit;font-weight:650;cursor:pointer'; b.onclick = fn; return b; };
    noticeEl.append(span, btn('Reload', async () => { await flushChanges(); location.reload(); }), btn('Not now', () => { noticeEl.remove(); noticeEl = null; }));
  }

  /* ============================================================ the report */
  async function reportData() {
    const [checkin, triage, setupRows, statuses, finals, people] = await Promise.all([all('checkin'), one('checkin_triage', 'latest'), all('setup'), all('setup_status'), all('finals'), all('people').catch(() => [])]);
    const cs = await F.getDocs(F.query(col('changes'), F.orderBy('at', 'desc'), F.limit(5000)));
    const changes = []; cs.forEach(d => changes.push(d.data()));
    SROWS.clear(); setupRows.forEach(r => SROWS.set(r._id, r));
    const ci = await draft('checkin'), su = await draft('setup');
    return {checkin, triage, setupTabs: tabsFromRows(), setupStatus: statuses.map(s => Object.assign({programId: s.programId}, parse(s.json) || {})), finals, changes, people,
      programs: ((ci && ci.programs) || []).map(p => ({id: p.id, name: p.name})), setupSchema: su ? su.schema : null};
  }
  BIT.reportData = reportData;
  BIT.downloadReport = async () => {
    const d = await reportData();
    const tabs = window.BITReport.build(d, {download: true});
    const blob = window.BITXlsx.build(tabs);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `BiT Intake & Review report ${new Intl.DateTimeFormat('en-CA', {timeZone: 'America/Chicago'}).format(new Date())}.xlsx`;      // Tulsa's date
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    return tabs;
  };

  BIT.note = note;
  start();
})();
