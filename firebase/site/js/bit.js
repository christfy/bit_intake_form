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
 *   config/shared             whether the two versions share one record yet (on, when, by whom, and which step is which stage)
 *
 * The shared record: once an admin turns it on (on the Differences page), the check-in no longer keeps its own copy of
 * what it shares with program setup. It reads steps, rubrics, questions and BiT's answers on them from setup's rows,
 * and writes its edits there (js/model.js translates). Its own fields stay in its document. Program setup reads its
 * rows as before. Both write only what they changed since they loaded, so a page that's behind doesn't undo anyone.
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
  // The IS hub's home page (/) signs people in. The BiT app lives under its own path, /bit (tools/build-firebase.js sets
  // it). PAGE is the path inside the app ("/" for BiT's home, "/checkin/" …), or the whole path for pages outside it.
  const BASE = String(window.BIT_BASE || '/bit').replace(/\/+$/, '');
  const PATH = location.pathname.replace(/index\.html$/, '');
  const IN_APP = PATH === BASE || PATH.indexOf(BASE + '/') === 0;
  const PAGE = IN_APP ? PATH.slice(BASE.length) || '/' : PATH;
  const IS_SIGNIN = PATH === '/';
  BIT.base = BASE;
  BIT.url = p => BASE + p;                   // a BiT app path ("/changes/") as a link on this domain
  BIT.page = PAGE;
  BIT.inApp = IN_APP;
  // Back to the hub to sign in, keeping where the person was going
  BIT.toSignIn = () => location.replace('/?next=' + encodeURIComponent(location.pathname + location.search + location.hash));
  BIT.safeNext = n => /^\/(?![\/\\])/.test(String(n || '')) ? String(n) : '';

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
    // A sign-in link that lands anywhere but the hub's home page (links sent before the hub had one) finishes there
    if (!IS_SIGNIN && /[?&]oobCode=/.test(location.search)) { location.replace('/' + location.search + location.hash); return; }
    try {
      F = await loadSDK();
      const cfg = await firebaseConfig();
      if (!cfg) { fail('no_config'); return; }
      app = F.initializeApp(cfg);
      auth = F.getAuth(app); db = F.getFirestore(app); fns = F.getFunctions(app);
      BIT.F = F; BIT.db = db;
      if (IS_SIGNIN) await finishLinkIfAny();
      let first = true;
      F.onAuthStateChanged(auth, async user => {
        if (!first) { if (!user && !IS_SIGNIN) location.replace('/'); return; }
        first = false;
        if (!user) { fail('signin'); return; }
        const email = String(user.email || '').toLowerCase();
        let person = null;
        try { const d = await F.getDoc(F.doc(db, 'people', email)); person = d.exists() ? d.data() : null; } catch (e) { person = null; }
        if (!person || person.active === false) { BIT.me = {email, name: '', role: ''}; fail('not_listed'); return; }
        BIT.me = {email, name: person.name || email.split('@')[0], role: LEVEL[person.role] ? person.role : 'viewer', uid: user.uid, suggest: person.suggest === true};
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
    if (!IS_SIGNIN && (state === 'signin' || state === 'not_listed')) BIT.toSignIn();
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
  /* ============================================================ roles */
  // View only < Commenter < Reviewer < Editor < Admin. firestore.rules and the functions enforce the same ladder.
  const LEVEL = {viewer: 1, commenter: 2, reviewer: 3, editor: 4, admin: 5};
  BIT.ROLES = [['viewer', 'View only', 'Sees everything, changes nothing'], ['commenter', 'Commenter', 'Sees everything, adds comments'],
    ['reviewer', 'Reviewer', 'Comments, presses Yes or No, and gives the final answer'], ['editor', 'Editor', 'Changes anything in both versions'],
    ['admin', 'Admin', 'Everything, plus who can sign in and the settings']];
  BIT.roleName = r => (BIT.ROLES.find(x => x[0] === r) || [r, r])[1];
  BIT.can = what => {
    const l = LEVEL[BIT.me && BIT.me.role] || 0;
    return {read: l >= 1, comment: l >= 2, answer: l >= 3, edit: l >= 4, admin: l >= 5}[what] || false;
  };
  // What the save label says for people who can't change values
  BIT.roleNote = () => !BIT.me ? '' : BIT.me.suggest && BIT.can('answer') ? 'Suggesting: an editor accepts your edits' : BIT.can('edit') ? '' : BIT.can('answer') ? '' : BIT.can('comment') ? 'Comments only: values are locked' : 'View only';
  BIT.suggesting = () => !!(BIT.me && BIT.me.suggest && BIT.can('answer'));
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
  const cloneJ = o => o == null ? o : JSON.parse(JSON.stringify(o));
  const escH = s => String(s == null ? '' : s).replace(/[&<>"']/g, m => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[m]));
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
    const pb = BIT.putBack.pending;                       // the change a Put back is undoing, if this is it
    if (pb && pb.app === c.app && pb.key === c.key) { c = Object.assign({}, c, {putBackOf: pb.id}); BIT.putBack.pending = null; }
    if (was) { if (c.putBackOf) was.putBackOf = c.putBackOf; was.to = c.to; was.at = now(); was.what = c.what || was.what; if (c.kind === 'remove' && was.kind === 'add') pending.delete(k); }
    else pending.set(k, Object.assign({at: now()}, c));
    clearTimeout(holdTimer); holdTimer = setTimeout(flushChanges, HOLD_MS);
  }
  BIT.flushChanges = flushChanges;
  async function flushChanges() {
    clearTimeout(holdTimer);
    if (!pending.size || !BIT.me) return;
    const items = [...pending.values()].filter(c => ['add', 'remove', 'final', 'draft', 'import', 'comment'].includes(c.kind) || String(c.from) !== String(c.to));
    pending.clear();
    const ops = items.map(c => ({set: [F.doc(col('changes')), stamp({at: c.at, app: c.app, programId: c.programId || '', programName: c.programName || '', where: c.where || '',
      key: c.key || '', phase: c.phase || '', what: c.what || '', from: String(c.from == null ? '' : c.from).slice(0, 4000), to: String(c.to == null ? '' : c.to).slice(0, 4000),
      kind: c.kind || 'edit', affects: arr(c.affects),
      ...(c.item ? {item: String(c.item).slice(0, 200000), index: Number(c.index) || 0} : {}), ...(c.putBackOf ? {putBackOf: String(c.putBackOf)} : {}), ...(c.suggestionOf ? {suggestionOf: String(c.suggestionOf)} : {}), ...(c.restoreOf ? {restoreOf: String(c.restoreOf)} : {})})]}));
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
    if (u.pathname === '/api/moved') return reply(200, {movedTo: ''});           // this is the new site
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
  let CI_DRAFT = null;
  const draftProfile = (pid, phase) => {
    const d = CI_DRAFT && (CI_DRAFT.programs || []).find(x => x.id === pid);
    return !d ? null : !phase || phase === 'intake' ? d : (d.phases || {})[phase] || null;
  };
  async function programsGet() {
    CI_DRAFT = await draft('checkin');
    const data = cloneJ(CI_DRAFT);
    if (!data) return [503, {error: 'no_drafts'}];
    const latest = {};
    (await all('checkin')).forEach(v => {
      CI[v._id] = v;
      latest[v._id] = {kind: v.kind || 'autosave', phase: v.phase || 'intake', at: v.at || '', confirmedBy: v.confirmedBy || '', role: v.role || '', profile: parse(v.profile), meta: parse(v.meta)};
    });
    await sharedRead(data, latest);
    if (BIT.suggesting()) {
      await loadMine();
      [...MYSG.values()].filter(s => s.app === 'checkin').forEach(s => {
        const k = keyOf({programId: s.programId, phase: s.phase}), base = draftProfile(s.programId, s.phase || 'intake');
        const l = latest[k] = latest[k] || (base ? {kind: 'autosave', phase: s.phase || 'intake', at: '', profile: cloneJ(base), meta: {status: 'progress'}} : null);
        if (l && l.profile) applyCheckinSuggestion(l.profile, s);
      });
    }
    TRI_PREV = await one('checkin_triage', 'latest');
    const triage = TRI_PREV ? {at: TRI_PREV.at, signups: TRI_PREV.signups || [], dormant: TRI_PREV.dormant || []} : null;
    BIT.ciLoaded = true;
    return [200, {data, latest, triage, sheet: 'ok'}];
  }
  async function submit(p) {
    if (!p || !p.kind) return [400, {error: 'bad_kind'}];
    if (!BIT.can('edit') && (p.kind === 'triage' || !BIT.can('answer'))) return [200, {ok: true, skipped: true}];      // nothing of theirs to save
    if (BIT.suggesting()) {                        // their edits become suggestions; a final answer or the quick checks, nothing
      if (p.kind === 'triage' || p.kind === 'confirmed' || p.kind === 'declined' || !p.programId) return [200, {ok: true, skipped: true}];
      try { await suggestCheckin(p, !BIT.can('edit')); } catch (e) { console.error(e); return [503, {error: 'unreachable'}]; }
      return [200, {ok: true}];
    }
    if (p.kind === 'triage') return triage(p);
    if (!p.programId) return [400, {error: 'bad_program'}];
    if (!BIT.can('edit')) return reviewerSubmit(p);
    const key = keyOf(p), prev = CI[key] || null, phase = p.phase || 'intake';
    const ctx = {app: 'checkin', programId: p.programId, programName: p.programName || '', where: p.phaseName || PHASE_NAMES[phase] || phase, phase};
    const final = p.kind === 'confirmed' || p.kind === 'declined';
    const doc = stamp({kind: final ? p.kind : 'autosave', programId: p.programId, programName: p.programName || '', phase, phaseName: ctx.where, at: p.at || now(),
      profile: JSON.stringify(p.profile || null), meta: JSON.stringify(p.meta || null), flat: JSON.stringify(p.flat || null),
      summary: String(p.summary || ''), changes: arr(p.changes), open: arr(p.open), comments: arr(p.comments),
      confirmedBy: final ? (p.confirmedBy || '') : (prev && prev.confirmedBy) || '', role: final ? (p.role || '') : (prev && prev.role) || '', note: final ? (p.note || '') : (prev && prev.note) || ''});
    const ops = [{set: [ref('checkin', key), doc]}];
    const rec = phase === 'intake' ? await sharedWrite(p, false) : null;
    if (rec) { doc.links = JSON.stringify(rec.links); ops.push(...rec.ops); }
    if (final) ops.push({set: [F.doc(col('finals')), stamp({app: 'checkin', programId: p.programId, programName: p.programName || '', phase, where: ctx.where, at: p.at || now(),
      answer: p.kind === 'confirmed' ? 'yes' : 'no', confirmedBy: p.confirmedBy || '', role: p.role || '', note: p.note || '', summary: String(p.summary || ''),
      changes: arr(p.changes), open: arr(p.open), comments: arr(p.comments), payload: JSON.stringify(p).slice(0, 600000)})]});
    await commit(ops);
    if (rec) rec.done();
    // what changed since the last save (or since the draft, the first time). With the shared record the page's own last
    // copy is the one to compare with: the saved document holds the check-in's old copy of what the record now holds.
    const before = (rec && p.flatPrev) || (prev && parse(prev.flat)) || p.flatPrev || p.flatBase || null;
    if (p.flat && before) logFlat(before, p.flat, ctx, false, {prev: prev ? parse(prev.profile) : draftProfile(p.programId, phase)});
    if (final) { note(Object.assign({}, ctx, {key: 'final:' + phase + ':' + now(), kind: 'final', what: `Final answer for ${ctx.where}`, from: '', to: (p.kind === 'confirmed' ? 'Yes, confirmed' : 'Not yet') + (p.confirmedBy ? ` (${p.confirmedBy})` : '') + (p.note ? `: ${p.note}` : '')})); await flushChanges(); }
    CI[key] = doc;
    return [200, {ok: true}];
  }
  // A reviewer's save: only BiT's Yes and No and the final answer count. The reviewSave function applies those to the saved
  // version (or the draft) and ignores anything else in the page's copy, so values can't change this way.
  async function reviewerSubmit(p) {
    const key = keyOf(p), prev = CI[key] || null, phase = p.phase || 'intake', final = p.kind === 'confirmed' || p.kind === 'declined';
    const ctx = {app: 'checkin', programId: p.programId, programName: p.programName || '', where: p.phaseName || PHASE_NAMES[phase] || phase, phase};
    let r;
    try {
      r = await BIT.call('reviewSave', {key, kind: final ? p.kind : 'autosave', programId: p.programId, programName: p.programName || '', phase, phaseName: ctx.where, at: p.at || now(),
        profile: p.profile || null, meta: p.meta || null, summary: String(p.summary || ''), changes: arr(p.changes), open: arr(p.open), comments: arr(p.comments),
        confirmedBy: p.confirmedBy || '', role: p.role || '', note: p.note || ''});
    } catch (e) { console.error(e); return [/permission/.test(e.code || '') ? 403 : 503, {error: /permission/.test(e.code || '') ? 'forbidden' : 'unreachable'}]; }
    if (final) await commit([{set: [F.doc(col('finals')), stamp({app: 'checkin', programId: p.programId, programName: p.programName || '', phase, where: ctx.where, at: p.at || now(),
      answer: p.kind === 'confirmed' ? 'yes' : 'no', confirmedBy: p.confirmedBy || '', role: p.role || '', note: p.note || '', summary: String(p.summary || ''),
      changes: arr(p.changes), open: arr(p.open), comments: arr(p.comments), payload: JSON.stringify(p).slice(0, 600000)})]}]);
    const rec = phase === 'intake' ? await sharedWrite(p, true) : null;            // BiT's answers on what the record holds go there
    if (rec && rec.ops.length) { await commit(rec.ops); rec.done(); }
    const before = (rec && p.flatPrev) || (prev && parse(prev.flat)) || p.flatPrev || p.flatBase || null;
    if (p.flat && before) logFlat(before, p.flat, ctx, true);
    if (final) { note(Object.assign({}, ctx, {key: 'final:' + phase + ':' + now(), kind: 'final', what: `Final answer for ${ctx.where}`, from: '', to: (p.kind === 'confirmed' ? 'Yes, confirmed' : 'Not yet') + (p.confirmedBy ? ` (${p.confirmedBy})` : '')})); await flushChanges(); }
    CI[key] = Object.assign({}, prev || {}, r && r.doc ? r.doc : {}, {flat: 'null'});
    return [200, {ok: true}];
  }
  // The page sends its form flattened: {path: {l: label, v: value, t: kind}}. Items (a step, a rule) also have an entry
  // of their own (t: 'item'), so adding or removing one is one change rather than one per field.
  // A removed step, rule or list entry is kept whole in its change, so Put back can bring it back. k: 's.<id>', 'c.<id>',
  // 'a.<id>' on Intake & Review, '<list>.<id>' on the other phases.
  const itemAt = (prof, k) => {
    if (!prof) return null;
    const [l, id] = String(k).split('.'), list = l === 'c' ? prof.checks : l === 's' ? prof.steps : l === 'a' ? prof.after : (prof.items || {})[l];
    const i = Array.isArray(list) ? list.findIndex(x => x && x.id === id) : -1;
    return i < 0 ? null : {item: list[i], index: i};
  };
  function logFlat(a, b, ctx, answersOnly, prof) {
    const keys = new Set(Object.keys(a).concat(Object.keys(b)).filter(k => !answersOnly || (a[k] || b[k]).t === 'answer'));
    const items = new Set([...keys].filter(k => (a[k] || b[k]).t === 'item' && (!a[k] || !b[k])));
    const inItem = k => [...items].some(i => k !== i && k.indexOf(i + '.') === 0);
    keys.forEach(k => {
      if (inItem(k)) return;
      const x = a[k], y = b[k], e = x || y;
      if (e.t === 'item') { if (!x) note(Object.assign({}, ctx, {key: k, kind: 'add', what: 'Added ' + y.l, from: '', to: y.v || ''})); else if (!y) { const r = prof && itemAt(prof.prev, k); note(Object.assign({}, ctx, {key: k, kind: 'remove', what: 'Removed ' + x.l, from: x.v || '', to: ''}, r ? {item: JSON.stringify(r.item), index: r.index} : {})); } return; }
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

  /* ----- suggestions (suggestions/{id})
     Someone an admin set to suggest edits the forms as usual, but what they change isn't saved as the record: each edit,
     Yes, No or comment becomes a suggestion, one per field, keeping what was there before they started. Their own forms
     show their open suggestions. An editor accepts or rejects them on the Suggestions page; accepting saves it like any
     edit, under the editor's name, and What changed says it was a suggestion. */
  const MYSG = new Map();                      // my open suggestions, by app|program|phase|key
  const sgKey = (app, pid, phase, key) => [app, pid || '', app === 'checkin' ? phase || 'intake' : '', key].join('|');
  async function loadMine() {
    MYSG.clear();
    const s = await F.getDocs(F.query(col('suggestions'), F.where('byEmail', '==', BIT.me.email)));
    s.forEach(d => { const x = Object.assign({_id: d.id}, d.data()); if (x.status === 'open') MYSG.set(sgKey(x.app, x.programId, x.phase, x.key), x); });
  }
  // A check-in field by its change-log key ('s.<id>.count', 'b.entry', 'q.<id>', 'c.<id>.said' …): read it (put
  // undefined) or set it, as the profile holds it.
  function ciList(p, l) { return l === 'c' ? (p.checks = p.checks || []) : l === 's' ? (p.steps = p.steps || []) : l === 'a' ? (p.after = p.after || []) : ((p.items = p.items || {})[l] = p.items[l] || []); }
  function ciField(p, k, put) {
    const a = String(k).split('.'), w = put !== undefined;
    if (a[0] === 'q') { const q = (p.questions || []).find(x => x.id === a[1]); if (!q) return undefined; if (!w) return q.answer || ''; q.answer = put; return; }
    if (a[0] === 'p') { if (!w) return p[a[1]]; p[a[1]] = put; return; }
    let x;
    if (a[0] === 'b') {
      p.basics = p.basics || {}; x = p.basics[a[1]] = p.basics[a[1]] || {v: '', conf: 'unknown', src: []};
      if (a.length === 2) { if (!w) return x.v || ''; x.v = put; x.changed = true; return; }
    } else { x = ciList(p, a[0]).find(i => i && i.id === a[1]); if (!x || a.length === 2) return w ? undefined : x; }
    const f = a[2];
    if (f === 'said') { if (!w) return x.verdict || (x.ok ? 'yes' : ''); x.verdict = put; x.ok = put === 'yes'; return; }
    if (f === 'comment') { if (!w) return x.comment || ''; x.comment = put; return; }
    if (f === 'ask') { const sl = a.slice(3).join('.'); if (!w) return (x.asks || {})[sl] || ''; (x.asks = x.asks || {})[sl] = put; return; }
    if (f === 'criteria') { if (!w) return {criteria: x.criteria || [], groups: x.groups || []}; x.criteria = (put && put.criteria) || []; x.groups = (put && put.groups) || []; x.changed = true; return; }
    if (!w) return x[f];
    x[f] = put; x.changed = true;
  }
  BIT.ciField = ciField; BIT.itemAt = (p, k) => itemAt(p, k);
  function applyCheckinSuggestion(prof, s) {
    const raw = parse(s.raw);
    if (s.kind === 'add') { const [l] = s.key.split('.'), list = ciList(prof, l); if (raw && raw.id && !list.some(x => x.id === raw.id)) list.splice(Math.min(Number(s.index) || 0, list.length), 0, cloneJ(raw)); return; }
    if (s.kind === 'remove') { const [l, id] = s.key.split('.'), list = ciList(prof, l), i = list.findIndex(x => x.id === id); if (i >= 0) list.splice(i, 1); return; }
    if (raw !== undefined && raw !== null || s.kind === 'answer') ciField(prof, s.key, raw == null ? '' : raw);
  }
  function applySetupSuggestion(rows, s) {
    const raw = parse(s.raw) || {};
    if (s.kind === 'add') { if (raw.tab && raw.id) rows.set(rowId(raw.tab, raw.id), Object.assign({_id: rowId(raw.tab, raw.id)}, raw)); return; }
    if (s.kind === 'remove') { if (raw.tab && raw.id) rows.delete(rowId(raw.tab, raw.id)); return; }
    const m = s.key.match(/^(ans|cmt):(.+)$/);
    if (m) {
      const id = rowId('BiT Answers', m[2]), cur = rows.get(id) || (raw.row ? Object.assign({_id: id}, raw.row) : null); if (!cur) return;
      const r = cloneJ(cur), i = (r.h || []).indexOf(m[1] === 'ans' ? 'BiT Said' : 'Comment');
      if (i >= 0) r.v[i] = m[1] === 'ans' ? (raw.v === 'yes' ? 'Yes' : raw.v === 'no' ? 'No' : '') : String(raw.c || '');
      rows.set(id, r); return;
    }
    const i = s.key.indexOf(':'), rest = s.key.slice(i + 1), j = rest.lastIndexOf('|'), tab = s.key.slice(0, i), id = rest.slice(0, j), h = rest.slice(j + 1);
    const cur = rows.get(rowId(tab, id)); if (!cur) return;
    const r = cloneJ(cur); let x = (r.h || []).indexOf(h); if (x < 0) { r.h.push(h); r.v.push(''); x = r.h.length - 1; }
    r.v[x] = String(raw.v == null ? '' : raw.v); rows.set(rowId(tab, id), r);
  }
  // One suggestion per person and field: a later edit updates it, keeping what was there first; going back cancels it
  async function suggest(c) {
    const k = sgKey(c.app, c.programId, c.phase, c.key), open = MYSG.get(k);
    const from = open ? open.from : String(c.from == null ? '' : c.from);
    const cancel = (open && ((open.kind === 'add' && c.kind === 'remove') || (open.kind === 'remove' && c.kind === 'add')))
      || ((c.kind === 'edit' || c.kind === 'answer') && String(c.to == null ? '' : c.to) === from);
    if (cancel) { if (open) { await F.deleteDoc(ref('suggestions', open._id)).catch(() => {}); MYSG.delete(k); } return; }
    const id = open ? open._id : 'sg-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    const doc = stamp({app: c.app, programId: c.programId || '', programName: c.programName || '', phase: c.app === 'checkin' ? c.phase || 'intake' : '', where: c.where || '',
      key: c.key, kind: open && open.kind === 'add' ? 'add' : c.kind, what: c.what || (open && open.what) || '', from, to: String(c.to == null ? '' : c.to).slice(0, 4000),
      raw: c.raw === undefined ? null : JSON.stringify(c.raw), fromRaw: open ? open.fromRaw : c.fromRaw == null ? null : String(c.fromRaw),
      index: c.index == null ? (open ? open.index : null) : Number(c.index), flat: c.flat ? JSON.stringify(c.flat) : open ? open.flat || null : null,
      status: 'open', at: open ? open.at : now(), updatedAt: now()});
    await F.setDoc(ref('suggestions', id), doc);
    MYSG.set(k, Object.assign({_id: id}, doc));
  }
  async function suggestCheckin(p, answersOnly) {
    const phase = p.phase || 'intake', pid = p.programId, prof = p.profile || {};
    const ctx = {app: 'checkin', programId: pid, programName: p.programName || '', phase, where: p.phaseName || PHASE_NAMES[phase] || phase};
    const a = p.flatPrev || p.flatBase || {}, b = p.flat || {};
    const keys = [...new Set(Object.keys(a).concat(Object.keys(b)))].filter(k => !answersOnly || (a[k] || b[k]).t === 'answer');
    const items = keys.filter(k => (a[k] || b[k]).t === 'item' && (!a[k] || !b[k]));
    const inItem = k => items.some(i => k !== i && k.indexOf(i + '.') === 0);
    const under = (f, k) => Object.fromEntries(Object.entries(f).filter(([x]) => x === k || x.indexOf(k + '.') === 0));
    const addOpen = k => [...MYSG.values()].find(s => s.app === 'checkin' && s.programId === pid && (s.phase || 'intake') === phase && s.kind === 'add' && k.indexOf(s.key + '.') === 0);
    for (const k of keys) {
      if (inItem(k)) continue;
      const x = a[k], y = b[k], e = x || y;
      if (e.t === 'item') {
        if (!x) { const r = itemAt(prof, k); await suggest(Object.assign({}, ctx, {key: k, kind: 'add', what: 'Add ' + y.l, from: '', to: y.v || '', raw: r ? r.item : null, index: r ? r.index : 0, flat: {set: under(b, k), del: []}})); }
        else if (!y) await suggest(Object.assign({}, ctx, {key: k, kind: 'remove', what: 'Remove ' + x.l, from: x.v || '', to: '', flat: {set: {}, del: Object.keys(under(a, k))}}));
        continue;
      }
      const from = x ? x.v : '', to = y ? y.v : '';
      if (String(from) === String(to)) continue;
      const ad = addOpen(k);                          // an edit inside a step they suggested adding: it goes with that step
      if (ad) { const r = itemAt(prof, ad.key); if (r) await suggest(Object.assign({}, ctx, {key: ad.key, kind: 'add', what: ad.what, from: '', to: ad.to, raw: r.item, index: r.index, flat: {set: under(b, ad.key), del: []}})); continue; }
      await suggest(Object.assign({}, ctx, {key: k, kind: e.t === 'answer' ? 'answer' : 'edit', what: (y || x).l, from, to, raw: ciField(cloneJ(prof), k), flat: {set: y ? {[k]: y} : {}, del: y ? [] : [k]}}));
    }
  }
  const DATA_TABS = ['Program', 'Cohort', 'Program Workflow', 'Workflow', 'Workflow Stage', 'Rubric', 'Rubric Criterion', 'BiT Answers'];
  async function suggestSetup(p) {
    const ctx = {app: 'setup', programId: p.programId || '', programName: p.programName || '', where: 'Program setup'};
    for (const t of p.tabs || []) {
      if (!t || !DATA_TABS.includes(t.name) || !Array.isArray(t.headers) || !t.headers.length) continue;
      const key0 = t.headers[0], incoming = new Map();
      (t.rows || []).forEach(r => { const o = {}; t.headers.forEach((h, i) => { o[h] = cellOf(r[i]); }); incoming.set(String(o[key0]), o); });
      const base = [...SBASE.values()].filter(r => r.tab === t.name);
      const scope = t.scope && t.scope.column ? {column: t.scope.column, values: (t.scope.values || []).map(String)} : null;
      const describe = (p.describe || {})[t.name] || {}, cols = ((p.describe || {})._cols || {})[t.name] || {}, skip = new Set(((p.describe || {})._skip || {})[t.name] || []);
      const shown = (d, h, v) => (d && d.show && d.show[h] && d.show[h][v]) || v;
      for (const [id, o] of incoming) {
        const br = SBASE.get(rowId(t.name, id)), b = br ? rowObj(br) : null, d = describe[id] || {}, pc = Object.assign({}, ctx, d.program ? {programId: d.program, programName: d.programName || ctx.programName} : {});
        if (!b) { await suggest(Object.assign({}, pc, {key: t.name + ':' + id, kind: 'add', what: `Add ${d.level || t.name}: ${d.what || nameIn(o) || id}`, from: '', to: '', raw: {tab: t.name, id, h: t.headers, v: t.headers.map(h => cellOf(o[h])), n: 0, programId: ctx.programId}})); continue; }
        if (t.name === 'BiT Answers') {
          const what = `${o.Record || o['Record Key'] || id}${o.Field && o.Field !== '(whole record)' ? ' › ' + o.Field : ''}`, row = {tab: t.name, id, h: br.h, v: br.v, n: br.n};
          if ((b['BiT Said'] || '') !== (o['BiT Said'] || '')) await suggest(Object.assign({}, pc, {key: 'ans:' + id, kind: 'answer', what: what + ' · BiT said', from: b['BiT Said'] || '', to: o['BiT Said'] || '', raw: {v: o['BiT Said'] === 'Yes' ? 'yes' : o['BiT Said'] === 'No' ? 'no' : '', row}}));
          if ((b.Comment || '') !== (o.Comment || '')) await suggest(Object.assign({}, pc, {key: 'cmt:' + id, kind: 'answer', what: what + ' · comment', from: b.Comment || '', to: o.Comment || '', raw: {c: o.Comment || '', row}}));
          continue;
        }
        for (const h of t.headers) {
          if (h === key0 || skip.has(h) || cellOf(o[h]) === cellOf(b[h])) continue;
          await suggest(Object.assign({}, pc, {key: `${t.name}:${id}|${h}`, kind: 'edit', what: `${d.what || nameIn(o) || id} › ${cols[h] || h}`, from: shown(d, h, cellOf(b[h])), to: shown(d, h, cellOf(o[h])), raw: {v: cellOf(o[h])}, fromRaw: cellOf(b[h])}));
        }
      }
      if (scope) for (const br of base) {
        const o = rowObj(br);
        if (incoming.has(String(br.id)) || scope.values.indexOf(String(o[scope.column])) < 0) continue;
        const d = describe[br.id] || {};
        await suggest(Object.assign({}, ctx, {key: t.name + ':' + br.id, kind: 'remove', what: `Remove ${d.level || t.name}: ${d.what || nameIn(o) || br.id}`, from: '', to: '', raw: {tab: t.name, id: br.id}}));
      }
    }
  }
  // Accepting: an editor's save of the suggested value (as it is now, if it changed since), logged under them
  BIT.suggestions = {
    async accept(list) {
      if (!BIT.can('edit') || BIT.suggesting()) throw Object.assign(new Error('Only an editor who edits directly can accept.'), {code: 'permission-denied'});
      CI_DRAFT = CI_DRAFT || await draft('checkin');
      const M0 = await recordNow(), done = now();
      const decided = s => ({set: [ref('suggestions', s._id), Object.assign({}, s, {_id: undefined, status: 'accepted', decidedBy: BIT.me.name, decidedByEmail: BIT.me.email, decidedAt: done})]});
      const groups = new Map();
      list.forEach(s => { const g = s.app === 'checkin' ? 'checkin|' + s.programId + '|' + (s.phase || 'intake') : 'setup'; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(s); });
      for (const [g, items] of groups) {
        const ops = [];
        if (g === 'setup') {
          const rows = new Map(SROWS), touched = new Set();
          items.forEach(s => {
            const before = new Map(rows); applySetupSuggestion(rows, s);
            rows.forEach((r, id) => { if (before.get(id) !== r) touched.add(id); }); before.forEach((r, id) => { if (!rows.has(id)) touched.add(id); });
            const cur = (() => { const m = s.key.match(/^(ans|cmt):(.+)$/); if (m) { const r = before.get(rowId('BiT Answers', m[2])); return r ? rowObj(r)[m[1] === 'ans' ? 'BiT Said' : 'Comment'] || '' : ''; }
              if (s.kind !== 'edit') return null; const i = s.key.indexOf(':'), rest = s.key.slice(i + 1), j = rest.lastIndexOf('|'), r = before.get(rowId(s.key.slice(0, i), rest.slice(0, j))); return r ? rowObj(r)[rest.slice(j + 1)] || '' : ''; })();
            note({app: 'setup', programId: s.programId, programName: s.programName, where: 'Program setup', key: s.key, kind: s.kind, what: s.what,
              from: cur == null ? s.from : cur === (s.fromRaw == null ? cur : s.fromRaw) ? s.from : cur, to: s.to, suggestionOf: s._id});
          });
          touched.forEach(id => { const r = rows.get(id); if (r) { const d = stamp(Object.assign({}, r, {_id: undefined})); delete d._id; ops.push({set: [ref('setup', id), d]}); } else ops.push({del: ref('setup', id)}); });
          items.forEach(s => ops.push(decided(s)));
          await commit(ops);
          touched.forEach(id => { const r = rows.get(id); if (r) SROWS.set(id, r); else SROWS.delete(id); });
          continue;
        }
        const [, pid, phase] = g.split('|'), key = keyOf({programId: pid, phase}), doc = await one('checkin', key);
        let prof = parse(doc && doc.profile) || cloneJ(draftProfile(pid, phase)) || {};
        const flat = parse(doc && doc.flat) || {};
        let view = null, links = null;
        if (phase === 'intake' && (await BIT.shared()).on && M0) {
          view = BITModel.viewOf(M0, pid);
          if (view) { const o = BITModel.overlay(prof, view, parse(doc && doc.links) || (SHARED.links || {})[pid] || {}); prof = o.profile; links = o.links; }
        }
        const base = cloneJ(prof), next = cloneJ(prof);
        items.forEach(s => {
          const was = flat[s.key];
          applyCheckinSuggestion(next, s);
          const fp = parse(s.flat) || {set: {}, del: []};
          Object.assign(flat, fp.set || {}); (fp.del || []).forEach(k => { delete flat[k]; });
          note({app: 'checkin', programId: pid, programName: s.programName, where: s.where, phase, key: s.key, kind: s.kind, what: s.what.replace(/^(Add|Remove) /, m => m === 'Add ' ? 'Added ' : 'Removed '),
            from: s.kind === 'edit' || s.kind === 'answer' ? (was ? was.v : s.from) : s.from, to: s.to, suggestionOf: s._id});
        });
        const nd = stamp(Object.assign({kind: 'autosave', programId: pid, programName: items[0].programName || pid, phase, phaseName: items[0].where || ''}, doc || {},
          {profile: JSON.stringify(next), flat: JSON.stringify(flat), at: done}));
        if (view) {
          const r = BITModel.editsFrom(M0, view, base, next, links, done);
          BITModel.rowOps(M0, r.edits, SROWS, pid, r.at).forEach(o => ops.push(o.del ? {del: ref('setup', o.del)} : {set: [ref('setup', o.set[0]), stamp(o.set[1])]}));
          nd.links = JSON.stringify(r.links);
        }
        ops.unshift({set: [ref('checkin', key), nd]});
        items.forEach(s => ops.push(decided(s)));
        await commit(ops);
        CI[key] = nd;
      }
      await flushChanges();
    },
    async reject(list) {
      if (!BIT.can('edit') || BIT.suggesting()) throw Object.assign(new Error('Only an editor who edits directly can reject.'), {code: 'permission-denied'});
      const t = now();
      await commit(list.map(s => ({set: [ref('suggestions', s._id), Object.assign({}, s, {_id: undefined, status: 'rejected', decidedBy: BIT.me.name, decidedByEmail: BIT.me.email, decidedAt: t})]})));
    }
  };

  /* ----- the shared record (js/model.js, config/shared) */
  let SHARED = null, SEED_SETUP = null;
  const CI_BASE = {};           // program -> {profile, links}: what the check-in page has, to tell its edits from other people's
  BIT.shared = async () => {
    if (SHARED) return SHARED;
    try { SHARED = (await one('config', 'shared')) || {on: false}; } catch (e) { SHARED = {on: false}; }
    return SHARED;
  };
  async function recordNow() {
    if (!window.BITModel) return null;
    if (!SEED_SETUP) SEED_SETUP = await draft('setup');
    if (!setupWatched) { await loadSetup(); setupWatched = true; watchSetup(); }
    return SEED_SETUP ? BITModel.recordOf(SEED_SETUP, [...SROWS.values()]) : null;
  }
  BIT.recordNow = recordNow;
  BIT.setupRows = () => SROWS;
  // The check-in's load: what the record holds replaces the check-in's own copy, program by program
  async function sharedRead(data, latest) {
    if (!(await BIT.shared()).on) return;
    const M = await recordNow(); if (!M) return;
    Object.entries(BITModel.STYPE).forEach(([kind, type]) => { if (type) (data.stageQuestions = data.stageQuestions || {})[kind] = M.stageQs(type); });
    (data.programs || []).forEach(d => {
      const v = BITModel.viewOf(M, d.id); if (!v) return;
      d.name = v.name || d.name; if (v.type) d.kind = v.type;
      const doc = CI[d.id], saved = latest[d.id], links = parse(doc && doc.links) || (SHARED.links || {})[d.id] || {};
      const o = BITModel.overlay(saved && saved.profile || d, v, links);
      CI_BASE[d.id] = {profile: cloneJ(o.profile), links: o.links};
      if (saved) saved.profile = o.profile;
      else if (BITModel.differences(M, d.id, d, links).length) latest[d.id] = {kind: 'autosave', phase: 'intake', at: '', confirmedBy: '', role: '', profile: o.profile, meta: {status: 'draft'}};
    });
  }
  // The check-in's save: its edits to what the record holds, as setup rows. answersOnly for a reviewer.
  async function sharedWrite(p, answersOnly) {
    const base = CI_BASE[p.programId];
    if (!base || !(await BIT.shared()).on) return null;
    const M = await recordNow(), v = M && BITModel.viewOf(M, p.programId);
    if (!v) return null;
    const r = BITModel.editsFrom(M, v, base.profile, p.profile || {}, base.links, now());
    const edits = answersOnly ? r.edits.filter(e => e.ans) : r.edits;
    const rows = BITModel.rowOps(M, edits, SROWS, p.programId, r.at);
    const ops = rows.map(o => o.del ? {del: ref('setup', o.del)} : {set: [ref('setup', o.set[0]), stamp(o.set[1])]});
    return {ops, links: r.links, done: () => {
      rows.forEach(o => { if (o.del) SROWS.delete(o.del); else SROWS.set(o.set[0], Object.assign({_id: o.set[0]}, o.set[1])); });
      CI_BASE[p.programId] = {profile: cloneJ(p.profile || {}), links: r.links};
    }};
  }

  /* ----- program setup: one Firestore document per tab row, saved the way the Apps Script saved the sheet */
  const SROWS = new Map();                    // document ID -> {tab, id, h, v, n, ...}
  const SBASE = new Map();                    // the rows as this setup page was given them (then as it saved them)
  let setupWatched = false;
  const slug = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const rowId = (tab, id) => slug(tab) + '~' + encodeURIComponent(String(id));
  const cellOf = v => v == null ? '' : String(v);
  const rowObj = r => { const o = {}; (r.h || []).forEach((h, i) => { o[h] = cellOf((r.v || [])[i]); }); return o; };
  function tabsFromRows(rows) {
    const tabs = {};
    [...(rows || SROWS).values()].sort((a, b) => (a.n || 0) - (b.n || 0)).forEach(r => {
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
    BIT.shared();                                  // so the notice also tells of check-in edits, once they share a record
    SBASE.clear(); SROWS.forEach((r, id) => SBASE.set(id, cloneJ(r)));
    if (BIT.suggesting()) { await loadMine(); [...MYSG.values()].filter(s => s.app === 'setup').forEach(s => applySetupSuggestion(SBASE, s)); }
    BIT.setupLoaded = true;
    return [200, {seed, tabs: tabsFromRows(BIT.suggesting() ? SBASE : SROWS), log, sheet: 'ok'}];
  }
  // Keep the copy current, so a save compares with what others saved meanwhile
  function watchSetup() {
    F.onSnapshot(col('setup'), snap => {
      snap.docChanges().forEach(ch => { if (ch.type === 'removed') SROWS.delete(ch.doc.id); else SROWS.set(ch.doc.id, Object.assign({_id: ch.doc.id}, ch.doc.data())); });
    }, () => {});
  }
  async function setupPost(p) {
    if (!p || !p.kind) return [400, {error: 'bad_kind'}];
    if (BIT.suggesting()) {
      if (p.kind !== 'setup-save') return [200, {ok: true, skipped: true}];
      try { await suggestSetup(p); } catch (e) { console.error(e); return [503, {error: 'unreachable'}]; }
      return [200, {ok: true}];
    }
    if (!BIT.can('edit')) {
      // Reviewers save BiT's answers, the final answer and the status; nobody below that saves anything
      if (!BIT.can('answer') || p.kind === 'setup-seed') return [200, {ok: true, skipped: true}];
      p = Object.assign({}, p, {tabs: (p.tabs || []).filter(t => t && t.name === 'BiT Answers')});
    }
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
    // Only what this page changed since it loaded is written; every other cell stays as saved, since someone else (or
    // the check-in, on the shared record) may have changed it. A row is removed only if this page had it.
    existing.forEach(r => {
      const o = rowObj(r), id = String(r.id), base = SBASE.get(r._id);
      if (incoming.has(id)) {
        const inc = incoming.get(id), b = base ? rowObj(base) : null;
        const mine = b ? Object.fromEntries(Object.entries(inc).filter(([h, v]) => cellOf(v) !== cellOf(b[h]))) : inc;
        out.push({id, o: t.addOnly ? o : Object.assign({}, o, mine), was: o}); incoming.delete(id); return;
      }
      if (scope && scope.values.indexOf(String(o[scope.column])) >= 0 && (base || !SBASE.size)) { removed.push(r); return; }
      out.push({id, o, was: o, untouched: true});
    });
    incoming.forEach((o, id) => {
      const b = SBASE.get(rowId(t.name, id));
      if (b && Object.entries(o).every(([h, v]) => cellOf(v) === cellOf(rowObj(b)[h]))) return;      // removed by someone else since, and not changed here
      out.push({id, o, was: null});
    });
    const describe = (p.describe || {})[t.name] || {}, cols = ((p.describe || {})._cols || {})[t.name] || {}, skip = new Set(((p.describe || {})._skip || {})[t.name] || []);
    out.forEach((r, n) => {
      const headers = t.headers.concat(Object.keys(r.o).filter(h => t.headers.indexOf(h) < 0));
      const cur = SROWS.get(rowId(t.name, r.id));
      const same = cur && cur.n === n && JSON.stringify(cur.h) === JSON.stringify(headers) && JSON.stringify(cur.v) === JSON.stringify(headers.map(h => cellOf(r.o[h])));
      if (same || r.untouched && cur && cur.n === n) return;
      const doc = stamp({tab: t.name, id: r.id, h: headers, v: headers.map(h => cellOf(r.o[h])), n, programId: ctx.programId});
      ops.push({set: [ref('setup', rowId(t.name, r.id)), doc]});
      SROWS.set(rowId(t.name, r.id), Object.assign({_id: rowId(t.name, r.id)}, doc));
      SBASE.set(rowId(t.name, r.id), cloneJ(Object.assign({_id: rowId(t.name, r.id)}, doc)));
      if (!r.untouched && p.kind !== 'setup-seed') logRow(t, r.id, r.was, r.o, describe[r.id], cols, skip, ctx);
    });
    removed.forEach(r => {
      ops.push({del: ref('setup', r._id)}); SROWS.delete(r._id); SBASE.delete(r._id);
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
      const both = SHARED && SHARED.on, ours = c => c.app === app_ || (both && (c.app === 'setup' || (c.app === 'checkin' && (c.phase || 'intake') === 'intake')));
      snap.forEach(d => { const c = d.data(); if (seen.has(d.id)) return; seen.add(d.id); if (ours(c) && c.kind !== 'comment' && c.byEmail !== BIT.me.email && String(c.savedAt || c.at) > loadedAt) mine.push(c); });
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

  /* ============================================================ Who's here
     While a form is open it says which program you're on (presence/{you}): every half minute, when you switch program,
     and when you come back to the tab. Everyone else on the same program, in either version, shows in the IS bar. */
  const HERE_TTL = 90e3, APP_NAME = {checkin: 'the check-in', setup: 'program setup'};
  const initials = n => String(n || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('') || '?';
  const hueOf = s => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
  BIT.here = {
    list: [], pid: '', on: false,
    start() {
      const app_ = /^\/checkin\//.test(PAGE) ? 'checkin' : /^\/setup\//.test(PAGE) ? 'setup' : '';
      if (!app_ || !BIT.me || BIT.here.on) return;
      BIT.here.on = true;
      const me = ref('presence', BIT.me.email);
      const cur = () => { const h = decodeURIComponent(location.hash.slice(1)).split('/'); return {pid: h[0] || '', phase: app_ === 'checkin' ? (h.find(x => /^(participation|post|tracking)$/.test(x)) || 'intake') : 'intake'}; };
      const beat = () => {
        const c = cur(); BIT.here.pid = c.pid;
        F.setDoc(me, stamp({name: BIT.me.name, app: app_, programId: c.pid, phase: c.phase, at: now()})).catch(() => {});
        BIT.here.paint();
      };
      beat(); setInterval(beat, 30e3);
      addEventListener('hashchange', beat);
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') beat(); });
      addEventListener('pagehide', () => { F.deleteDoc(me).catch(() => {}); });
      F.onSnapshot(col('presence'), snap => {
        const l = []; snap.forEach(d => { if (d.id !== BIT.me.email) l.push(Object.assign({_id: d.id}, d.data())); });
        BIT.here.list = l; BIT.here.paint();
      }, () => {});
      setInterval(() => BIT.here.paint(), 30e3);                       // so someone who closed the page without saying drops off
    },
    // Others with this program open now, either version
    now() { const t = Date.now(), pid = BIT.here.pid; return BIT.here.list.filter(p => pid && p.programId === pid && t - new Date(p.at).getTime() < HERE_TTL); },
    paint() {
      const bar = document.getElementById('isbar'); if (!bar) return;
      let el = bar.querySelector('.isb-here');
      const here = BIT.here.now();
      if (!here.length) { if (el) el.remove(); return; }
      if (!el) { el = document.createElement('div'); el.className = 'isb-here'; el.setAttribute('role', 'status'); const who = bar.querySelector('.isb-who'); bar.querySelector('.isb-in').insertBefore(el, who || null); }
      const words = here.map(p => `${p.name || p._id} (${APP_NAME[p.app] || p.app})`).join(', ');
      el.title = `Also open now: ${words}`;
      el.innerHTML = here.slice(0, 4).map(p => `<span class="isb-av" style="--h:${hueOf(p._id)}" aria-hidden="true">${escH(initials(p.name))}</span>`).join('')
        + `<span class="isb-here-t">${here.length === 1 ? escH(String(here[0].name || '').split(' ')[0]) + ' is here too' : here.length + ' others here'}</span><span class="isb-sr">Also open now: ${escH(words)}</span>`;
    }
  };

  /* ============================================================ History on the field
     Click into a field on either form and a small History button shows at its corner: every change to that field from
     What changed, newest first, with who and when, and Put back on each. Once the two versions share a record, a step's
     shared fields list the other version's changes too. */
  const ACCT = {checkin: 'Check-in', setup: 'Program setup'};
  function fieldKeys(el) {
    const b = el && el.dataset && el.dataset.bind; if (!b) return null;
    const h = decodeURIComponent(location.hash.slice(1)).split('/'), pid = h[0] || '';
    if (/^\/checkin\//.test(PAGE)) {
      const p = b.split(':'), phase = h.find(x => /^(participation|post|tracking)$/.test(x)) || 'intake';
      const k = ({basic: () => 'b.' + p[1], pbasic: () => 'b.' + p[1], step: () => 's.' + p[1] + '.' + p[2], stepgroup: () => 's.' + p[1] + '.criteria',
        check: () => 'c.' + p[1] + '.' + (p[2] || 'text'), after: () => 'a.' + p[1] + '.text', q: () => 'q.' + p[1], ask: () => 's.' + p[1] + '.ask.' + p[2],
        item: () => p[1] + '.' + p[2] + '.' + p[3], prog: () => 'p.' + p[1],
        cmt: () => { const base = {basic: 'b.', step: 's.', check: 'c.', after: 'a.'}[p[1]]; return base ? base + p[2] + '.comment' : p[1] === 'item' ? p[3] + '.' + p[2] + '.comment' : ''; }}[p[0]] || (() => ''))();
      if (!k || !pid) return null;
      const keys = [{app: 'checkin', key: k, pid, phase}];
      const m = k.match(/^s\.([^.]+)\.(name|count|comment|ask\.(.+))$/), st = m && phase === 'intake' && SHARED && SHARED.on && CI_BASE[pid] && CI_BASE[pid].links[m[1]];
      if (st) keys.push({app: 'setup', key: m[2] === 'name' ? `Workflow Stage:${st}|Stage Name` : m[2] === 'count' ? `Workflow Stage:${st}|Reviewers per Application` : m[2] === 'comment' ? `cmt:stage:${st}` : `cmt:stage:${st}|ask:${m[3]}`});
      return {keys, pid};
    }
    if (/^\/setup\//.test(PAGE)) {
      const i = b.indexOf('|'), type = b.slice(0, i), rest = b.slice(i + 1);
      if (type === 'c') return pid ? {keys: [{app: 'setup', key: 'cmt:' + rest}], pid} : null;
      if (type !== 'f' || !SEED_SETUP) return null;
      const j = rest.lastIndexOf('|'), rk = rest.slice(0, j), f = rest.slice(j + 1), t = rk.slice(0, rk.indexOf(':')), id = rk.slice(rk.indexOf(':') + 1);
      const e = SEED_SETUP.schema.entities[t], fd = e && e.fields.find(x => x.key === f);
      if (!fd || !fd.col) return null;
      const keys = [{app: 'setup', key: `${e.tab}:${id}|${fd.col}`}];
      const sid = t === 'stage' && SHARED && SHARED.on && Object.entries((SHARED.links || {})[pid] || {}).find(([, s]) => s === id);
      if (sid && (f === 'name' || f === 'reviewers')) keys.push({app: 'checkin', key: `s.${sid[0]}.${f === 'name' ? 'name' : 'count'}`, pid, phase: 'intake'});
      return {keys, pid};
    }
    return null;
  }
  BIT.history = {
    btn: null, box: null, target: null,
    start() {
      if (!/^\/(checkin|setup)\//.test(PAGE) || BIT.history.btn) return;
      if (!SEED_SETUP) draft('setup').then(s => { SEED_SETUP = SEED_SETUP || s; }, () => {});
      BIT.shared();
      const btn = BIT.history.btn = document.createElement('button');
      btn.type = 'button'; btn.id = 'histBtn'; btn.textContent = 'History'; btn.hidden = true;
      btn.style.cssText = 'position:absolute;z-index:80;padding:2px 9px;border-radius:999px;border:1px solid var(--sh-rule-2,#c1cad4);background:var(--sh-sheet,#fff);color:var(--sh-ink-2,#44515e);font:650 11.5px/1.5 var(--sh-f-body,system-ui,sans-serif);cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,.08)';
      btn.addEventListener('mousedown', e => e.preventDefault());              // keep the field focused
      btn.addEventListener('click', () => BIT.history.open());
      document.body.appendChild(btn);
      document.addEventListener('focusin', e => {
        if (e.target === btn || (BIT.history.box && BIT.history.box.contains(e.target))) return;
        const f = fieldKeys(e.target);
        if (!f) { BIT.history.hide(); return; }
        BIT.history.target = {el: e.target, f};
        const r = e.target.getBoundingClientRect();
        btn.hidden = false;
        btn.style.left = (scrollX + r.right - btn.offsetWidth) + 'px'; btn.style.top = (scrollY + r.top - btn.offsetHeight - 3) + 'px';
      });
      document.addEventListener('focusout', () => setTimeout(() => { const a = document.activeElement; if (!BIT.history.box && !(a && fieldKeys(a))) btn.hidden = true; }, 150));
      addEventListener('scroll', e => { if (!BIT.history.box || !BIT.history.box.contains(e.target)) { btn.hidden = true; } }, true);
      document.addEventListener('keydown', e => { if (e.key === 'Escape' && BIT.history.box) { BIT.history.close(); } });
      document.addEventListener('mousedown', e => { if (BIT.history.box && !BIT.history.box.contains(e.target) && e.target !== btn) BIT.history.close(); });
    },
    hide() { if (BIT.history.btn) BIT.history.btn.hidden = true; },
    close() { if (BIT.history.box) { BIT.history.box.remove(); BIT.history.box = null; } const t = BIT.history.target; if (t && t.el && document.contains(t.el)) t.el.focus({preventScroll: true}); },
    async load(f) {
      const out = [];
      for (const k of f.keys) {
        const s = await F.getDocs(F.query(col('changes'), F.where('key', '==', k.key)));
        s.forEach(d => { const c = Object.assign({_id: d.id}, d.data()); if (c.app === k.app && (k.app === 'setup' || (c.programId === k.pid && (c.phase || 'intake') === k.phase))) out.push(c); });
      }
      return out.sort((a, b) => String(b.at).localeCompare(String(a.at)));
    },
    async open() {
      const t = BIT.history.target; if (!t) return;
      BIT.history.close(); BIT.history.target = t;
      ['cb-list'].forEach(id => { const l = document.getElementById(id); if (l) l.hidden = true; });       // the field's own list of choices steps aside
      const box = BIT.history.box = document.createElement('div');
      box.id = 'histBox'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'History of this field');
      const r = t.el.getBoundingClientRect(), w = Math.min(420, innerWidth - 24);
      box.style.cssText = `position:absolute;z-index:90;left:${Math.max(12, Math.min(scrollX + r.right - w, scrollX + innerWidth - w - 12))}px;top:${scrollY + r.bottom + 6}px;width:${w}px;max-height:min(60vh,460px);overflow:auto;padding:14px;border-radius:14px;background:var(--sh-sheet,#fff);color:var(--sh-ink,#141d27);border:1px solid var(--sh-rule,#d7dde4);box-shadow:0 14px 40px rgba(0,0,0,.18);font:13.5px/1.45 var(--sh-f-body,system-ui,sans-serif)`;
      box.innerHTML = '<p style="margin:0;color:var(--sh-ink-3,#5c6875)">Loading…</p>';
      document.body.appendChild(box);
      let list = [];
      try { list = await BIT.history.load(t.f); } catch (e) { box.innerHTML = '<p style="margin:0">The history didn’t load. Try again in a minute.</p>'; return; }
      if (BIT.history.box !== box) return;
      const when = at => new Date(at).toLocaleString('en-US', {month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'});
      const v = (s, e) => String(s || '').trim() ? `<span style="white-space:pre-wrap;word-break:break-word">${escH(String(s).slice(0, 400))}</span>` : `<i style="color:var(--sh-ink-3,#5c6875)">${e}</i>`;
      const canPB = c => BIT.can('edit') && !BIT.suggesting() && c.key && !/^settle\|/.test(c.key) && (c.kind === 'edit' || c.kind === 'answer');
      const pbLink = c => BIT.url(c.app === 'setup' ? '/setup/' : '/checkin/') + '?putback=' + encodeURIComponent(c._id) + '#' + encodeURIComponent(c.programId || t.f.pid) + (c.app === 'checkin' && c.phase && c.phase !== 'intake' ? '/' + c.phase : '');
      box.innerHTML = `<div style="display:flex;justify-content:space-between;gap:8px;align-items:baseline;margin-bottom:8px"><b style="font-size:14px">${escH((list[0] && list[0].what) || 'This field')}</b><button type="button" data-hx style="border:0;background:none;color:var(--sh-ink-3,#5c6875);font:inherit;cursor:pointer;padding:2px 4px">Close</button></div>`
        + (list.length ? `<ol style="margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:10px">${list.map(c => `<li style="display:flex;flex-direction:column;gap:3px;padding-top:10px;border-top:1px solid var(--sh-rule,#d7dde4)">
            <span style="font-size:12px;color:var(--sh-ink-3,#5c6875)">${escH(when(c.at))} · <b style="color:var(--sh-ink-2,#44515e)">${escH(c.by || c.byEmail || 'Someone')}</b> · ${escH(ACCT[c.app] || c.app)}${c.putBackOf ? ' · put back' : ''}${c.suggestionOf ? ' · accepted suggestion' : ''}</span>
            <span>${v(c.from, c.kind === 'answer' ? '(no answer)' : '(blank)')} <span aria-label="changed to">→</span> ${v(c.to, c.kind === 'answer' ? '(no answer)' : '(blank)')}</span>
            ${canPB(c) ? `<a href="${escH(pbLink(c))}" style="align-self:flex-start;font-size:12px;font-weight:650;color:var(--sh-accent-ink,#2347a6)">Put back</a>` : ''}</li>`).join('')}</ol>`
          : '<p style="margin:0;color:var(--sh-ink-2,#44515e)">No changes yet: it’s as the draft had it.</p>');
      box.querySelector('[data-hx]').addEventListener('click', () => BIT.history.close());
      BIT.history.hide();
    }
  };

  /* ============================================================ What changed · 12, in the IS bar
     Other people's changes since you last looked at What changed (it remembers when, in this browser). Live. */
  const SEEN_KEY = 'bit:changes-seen';
  let NEWN = 0, newWatch = false;
  function badge(end, n, says) {
    const a = document.querySelector(`#isbar .isb-links a[href$="${end}"]`); if (!a) return;
    let b = a.querySelector('.isb-n');
    if (!n) { if (b) b.remove(); a.removeAttribute('aria-label'); a.removeAttribute('title'); return; }
    if (!b) { b = document.createElement('span'); b.className = 'isb-n'; a.appendChild(b); }
    b.textContent = n > 99 ? '99+' : String(n);
    a.setAttribute('aria-label', a.firstChild.textContent + ': ' + says); a.title = says;
  }
  let SGN = 0, sgWatch = false;
  function paintNew() {
    badge('/changes/', NEWN, `${NEWN} new since you last looked`);
    badge('/suggestions/', SGN, BIT.suggesting() ? `${SGN} of yours waiting for an editor` : `${SGN} waiting for an editor`);
  }
  // Open suggestions: all of them for an editor, your own if you suggest
  BIT.watchSuggestions = () => {
    if (sgWatch || !BIT.me || !BIT.can('answer')) return;
    sgWatch = true;
    F.onSnapshot(col('suggestions'), snap => {
      let n = 0; snap.forEach(d => { const s = d.data(); if (s.status === 'open' && (!BIT.suggesting() || s.byEmail === BIT.me.email)) n++; });
      SGN = n; paintNew();
    }, () => {});
  };
  BIT.paintNew = paintNew;
  BIT.watchNew = () => {
    BIT.watchSuggestions();
    if (newWatch || !BIT.me || PAGE === '/changes/') return;
    newWatch = true;
    let seen = ''; try { seen = localStorage.getItem(SEEN_KEY) || ''; } catch (e) {}
    if (!seen) return;                             // never opened What changed here: nothing to count from yet
    F.onSnapshot(F.query(col('changes'), F.orderBy('at', 'desc'), F.limit(100)), snap => {
      let n = 0; snap.forEach(d => { const c = d.data(); if (String(c.at) > seen && c.byEmail !== BIT.me.email) n++; });
      NEWN = n; paintNew();
    }, () => {});
  };

  /* ============================================================ the report */
  async function reportData() {
    const [checkin, triage, setupRows, statuses, finals, people, comments] = await Promise.all([all('checkin'), one('checkin_triage', 'latest'), all('setup'), all('setup_status'), all('finals'), all('people').catch(() => []), all('comments').catch(() => [])]);
    const cs = await F.getDocs(F.query(col('changes'), F.orderBy('at', 'desc'), F.limit(5000)));
    const changes = []; cs.forEach(d => changes.push(d.data()));
    SROWS.clear(); setupRows.forEach(r => SROWS.set(r._id, r));
    const ci = await draft('checkin'), su = await draft('setup');
    SHARED = null;
    return {checkin, triage, setupTabs: tabsFromRows(), shared: await BIT.shared(), setupStatus: statuses.map(s => Object.assign({programId: s.programId}, parse(s.json) || {})), finals, changes, people, comments,
      programs: ((ci && ci.programs) || []).map(p => ({id: p.id, name: p.name})), setupSchema: su ? su.schema : null};
  }
  BIT.reportData = reportData;
  BIT.setupRowId = rowId;                    // the option lists page writes setup rows directly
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

  /* ============================================================ locking the pages by role */
  // The pages were written for people who can change everything. For View only, Commenter and Reviewer, this stops the
  // actions they can't take before the page sees them, makes the fields read-only, and hides the add, remove and move
  // buttons. Each page says which of its actions are only looking around (nav) and which are answers (answer).
  const LOCK = {cfg: null, raf: 0};
  // A short message at the bottom of the page
  BIT.say = text => {
    let el = document.getElementById('bitSay');
    if (!el) { el = document.createElement('div'); el.id = 'bitSay'; el.setAttribute('role', 'status'); el.style.cssText = 'position:fixed;z-index:310;left:50%;transform:translateX(-50%);bottom:max(16px,env(safe-area-inset-bottom,0px));max-width:min(560px,calc(100vw - 32px));padding:10px 14px;border-radius:12px;background:var(--sh-ink,#141d27);color:var(--sh-sheet,#fff);font:14px/1.45 var(--sh-f-body,system-ui,sans-serif);box-shadow:0 8px 30px rgba(0,0,0,.25)'; document.body.appendChild(el); }
    el.textContent = text; el.hidden = false; clearTimeout(BIT.say.t); BIT.say.t = setTimeout(() => { el.hidden = true; }, 4200);
  };

  /* ============================================================ Put back
     What changed links to a form with ?putback=<change>. The form works out what that field holds now and what putting
     it back means (it knows its own values), then asks here. On Yes it sets the old value the way an edit would, so it
     saves and logs like one; the new change carries putBackOf, and What changed marks it. */
  BIT.putBack = {
    pending: null,
    async requested() {
      const id = new URLSearchParams(location.search).get('putback');
      if (!id || !BIT.can('edit')) return null;
      try { const c = await one('changes', id); return c ? Object.assign({_id: id}, c) : null; } catch (e) { return null; }
    },
    clear() { const u = new URL(location.href); u.searchParams.delete('putback'); history.replaceState(history.state, '', u.pathname + u.search + u.hash); },
    // plan: {what, now, back, why?, apply()}. Shows the question; resolves true once it's put back.
    ask(c, plan) {
      const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, m => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[m]));
      const when = c.at ? new Date(c.at).toLocaleString('en-US', {month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'}) : '';
      const v = (s, empty) => String(s || '').trim() ? `<span style="white-space:pre-wrap;word-break:break-word">${esc(s)}</span>` : `<i style="color:var(--sh-ink-3,#5c6875)">${empty || '(blank)'}</i>`;
      const since = !plan.why && (plan.since !== undefined ? plan.since : String(plan.now) !== String(c.to == null ? '' : c.to));
      const back = BIT.url('/changes/') + (c.programId ? '?program=' + encodeURIComponent(c.programId) : '');
      const el = document.createElement('div');
      el.id = 'putback'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-labelledby', 'pbH');
      el.style.cssText = 'position:fixed;inset:0;z-index:300;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(14,19,23,.55)';
      const btn = 'display:inline-flex;align-items:center;justify-content:center;min-height:42px;padding:9px 16px;border-radius:10px;font-weight:650;font-size:14.5px;line-height:1;font-family:inherit;cursor:pointer;text-decoration:none';
      const row = (k, val) => `<div style="display:grid;grid-template-columns:110px minmax(0,1fr);gap:10px;align-items:baseline"><span style="font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:var(--sh-ink-3,#5c6875);font-weight:650">${k}</span><div style="max-height:30vh;overflow:auto">${val}</div></div>`;
      el.innerHTML = `<div style="width:100%;max-width:560px;max-height:calc(100vh - 32px);overflow:auto;background:var(--sh-sheet,#fff);color:var(--sh-ink,#141d27);border-radius:16px;padding:22px;display:flex;flex-direction:column;gap:12px;box-shadow:0 20px 60px rgba(0,0,0,.3);font:14.5px/1.5 var(--sh-f-body,system-ui,sans-serif)">
        <p style="margin:0;font-size:12px;letter-spacing:.09em;text-transform:uppercase;font-weight:650;color:var(--sh-accent-ink,#2347a6)">Put back</p>
        <h2 id="pbH" style="margin:0;font-size:21px;line-height:1.2;font-family:var(--sh-f-display,inherit)">${esc(plan.what || c.what || 'This change')}</h2>
        <p style="margin:0;color:var(--sh-ink-2,#44515e)">${esc(c.by || c.byEmail || 'Someone')} changed this${when ? ' on ' + esc(when) : ''}${c.programName ? ', in ' + esc(c.programName) : ''}.</p>
        ${plan.why ? `<p style="margin:0;padding:10px 12px;border-radius:10px;background:var(--sh-ns-soft,#fbe9e7);color:var(--sh-ink,#141d27)">${esc(plan.why)}</p>`
          : `<div style="display:flex;flex-direction:column;gap:8px;padding:12px;border-radius:12px;background:var(--sh-sheet-2,#f4f6f9);border:1px solid var(--sh-rule,#d7dde4)">${row('Now', v(plan.now))}${row('Put back to', v(plan.back))}</div>
        ${since ? `<p style="margin:0;padding:10px 12px;border-radius:10px;background:var(--sh-warn-soft,#fdf3dc)">It has changed again since then. It isn’t what this change left (${v(c.to)}), so putting it back also undoes the later edit.</p>` : ''}
        <p style="margin:0;font-size:13px;color:var(--sh-ink-3,#5c6875)">It saves like any edit, under your name, and shows in What changed as a put back.</p>`}
        <div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:flex-end">
          <a href="${esc(back)}" data-pb-no style="${btn};background:none;color:var(--sh-ink-2,#44515e);border:1px solid var(--sh-rule-2,#c1cad4)">${plan.why ? 'Back to What changed' : 'Cancel'}</a>
          ${plan.why ? '' : `<button type="button" data-pb-yes style="${btn};background:var(--sh-accent,#2f58c9);color:var(--sh-sheet,#fff);border:0">Put back</button>`}
        </div></div>`;
      document.body.appendChild(el);
      return new Promise(res => {
        const close = ok => { el.remove(); BIT.putBack.clear(); res(ok); };
        el.querySelector('[data-pb-no]').addEventListener('click', e => { if (!plan.why) { e.preventDefault(); close(false); } });
        el.addEventListener('keydown', e => { if (e.key === 'Escape') close(false); });
        const yes = el.querySelector('[data-pb-yes]');
        if (yes) {
          yes.addEventListener('click', () => {
            BIT.putBack.pending = {id: c._id, app: c.app, key: c.key};
            try { plan.apply(); } catch (e) { console.error(e); BIT.putBack.pending = null; }
            close(true);
          });
          yes.focus();
        } else el.querySelector('[data-pb-no]').focus();
      });
    }
  };

  BIT.lock = {
    install(cfg) {
      LOCK.cfg = Object.assign({nav: [], answer: [], answerBinds: [], combos: '[data-cb],[data-combo]'}, cfg);
      BIT.ready.then(() => {
        if (BIT.suggesting()) {                     // everything can be suggested except a final answer
          addEventListener('click', e => {
            const t = e.target.closest && e.target.closest('[data-act="confirm"]');
            if (t) { e.preventDefault(); e.stopImmediatePropagation(); BIT.say('A final answer can’t be a suggestion. An editor gives it once your suggestions are in.'); }
          }, true);
        }
        if (BIT.can('edit')) return;
        document.documentElement.classList.add('bit-ro');
        const css = document.createElement('style');
        css.textContent = '.bit-ro-hide{display:none!important}.bit-ro .bit-ro-field{cursor:default}.bit-ro .bit-ro-field:focus{outline:none}' +
          '.bit-ro [data-act][disabled]{opacity:.55;cursor:not-allowed}';
        document.head.appendChild(css);
        const stop = e => { e.preventDefault(); e.stopImmediatePropagation(); };
        addEventListener('click', e => {
          const t = e.target.closest && e.target.closest('[data-act]');
          if (t && !actOk(t.dataset.act)) return stop(e);
          if (!t && e.target.closest && e.target.closest(LOCK.cfg.combos)) return stop(e);
        }, true);
        ['input', 'change', 'beforeinput', 'paste', 'drop'].forEach(ev => addEventListener(ev, e => {
          const b = e.target.closest && e.target.closest('[data-bind]');
          if ((b && !bindOk(b.dataset.bind)) || (e.target.closest && e.target.closest(LOCK.cfg.combos))) stop(e);
        }, true));
        addEventListener('focusin', e => { if (e.target.closest && e.target.closest(LOCK.cfg.combos)) e.stopImmediatePropagation(); }, true);
        addEventListener('dragstart', stop, true);
        new MutationObserver(() => { if (!LOCK.raf) LOCK.raf = requestAnimationFrame(lockPass); }).observe(document.body, {childList: true, subtree: true});
        lockPass();
      }, () => {});
    }
  };
  function actOk(act) {
    const c = LOCK.cfg;
    if (!c || BIT.can('edit') || c.nav.includes(act)) return true;
    return c.answer.includes(act) && BIT.can('answer');
  }
  const bindOk = b => BIT.can('edit') || (BIT.can('answer') && LOCK.cfg.answerBinds.some(x => String(b).indexOf(x) === 0));
  function lockPass() {
    LOCK.raf = 0;
    document.querySelectorAll('[data-bind]').forEach(el => {
      if (bindOk(el.dataset.bind)) return;
      if (el.matches('select,input[type=checkbox],input[type=radio],input[type=range]')) el.disabled = true; else el.readOnly = true;
      el.classList.add('bit-ro-field');
    });
    document.querySelectorAll(LOCK.cfg.combos).forEach(el => { el.readOnly = true; el.classList.add('bit-ro-field'); });
    document.querySelectorAll('[data-act]').forEach(el => {
      const a = el.dataset.act;
      if (actOk(a)) return;
      if (LOCK.cfg.answer.includes(a)) el.disabled = true;         // Yes / No stay in view, so everyone sees BiT's answers
      else el.classList.add('bit-ro-hide');
    });
    document.querySelectorAll('[draggable="true"]').forEach(el => el.setAttribute('draggable', 'false'));
  }

  /* ============================================================ comment threads */
  // One thread per item: every comment kept with who wrote it and when, plus "resolved" and "reopened" markers. A thread
  // on a program setup record is shared by every program that uses the record. Comments are their own documents, so
  // nobody overwrites anybody, and the rules let Commenters add them without being able to change anything else.
  const TH = {all: new Map(), byThread: new Map(), ctx: new Map(), drafts: new Map(), loaded: false, waiters: [], unsub: null, seq: 0, editing: '', armed: ''};
  const LIVE = c => c.kind === 'comment' && !c.deleted;
  function threadOf(id) { return (TH.byThread.get(id) || []).slice().sort((a, b) => String(a.at).localeCompare(String(b.at))); }
  function resolvedOf(id) { const ev = threadOf(id).filter(c => c.kind === 'resolved' || c.kind === 'reopened').pop(); return !!ev && ev.kind === 'resolved'; }
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const TZ = {timeZone: 'America/Chicago'};
  function whenTxt(iso) {
    const d = new Date(iso); if (!iso || isNaN(d)) return '';
    const day = x => new Intl.DateTimeFormat('en-CA', TZ).format(x), t = new Intl.DateTimeFormat('en-US', Object.assign({hour: 'numeric', minute: '2-digit'}, TZ)).format(d).toLowerCase();
    if (day(d) === day(new Date())) return 'today at ' + t;
    if (day(d) === day(new Date(Date.now() - 864e5))) return 'yesterday at ' + t;
    return new Intl.DateTimeFormat('en-US', Object.assign({month: 'short', day: 'numeric'}, TZ)).format(d) + ' at ' + t;
  }
  function watchComments() {
    if (TH.unsub) return;
    TH.unsub = F.onSnapshot(col('comments'), snap => {
      TH.all.clear(); TH.byThread.clear();
      snap.forEach(d => { const c = Object.assign({_id: d.id}, d.data()); TH.all.set(d.id, c); if (!TH.byThread.has(c.thread)) TH.byThread.set(c.thread, []); TH.byThread.get(c.thread).push(c); });
      const first = !TH.loaded; TH.loaded = true;
      if (first) TH.waiters.splice(0).forEach(f => { try { f(); } catch (e) { console.error(e); } });
      refreshThreads();
    }, e => console.warn('comments not loaded', e));
  }
  function thrCSS() {
    if (document.getElementById('bit-thr-css')) return;
    const st = document.createElement('style'); st.id = 'bit-thr-css';
    st.textContent = `
.bit-thr{grid-column:1/-1;display:flex;flex-direction:column;gap:8px;padding:10px 12px;margin:6px 0 2px;border-radius:10px;background:var(--sh-sheet-2);border:1px solid var(--sh-rule);font-size:13.5px;line-height:1.45;color:var(--sh-ink)}
.bit-thr-top{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:11.5px;letter-spacing:.06em;text-transform:uppercase;font-weight:700;color:var(--sh-ink-3)}
.bit-thr-state{font-size:11px;letter-spacing:.02em;text-transform:none;font-weight:700;padding:1px 8px;border-radius:999px;background:var(--sh-ok-soft);color:var(--sh-ok)}
.bit-thr-state.open{background:var(--sh-accent-soft);color:var(--sh-accent-ink)}
.bit-thr-list{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:8px}
.bit-thr-c{display:flex;flex-direction:column;gap:2px;padding-left:10px;border-left:2px solid var(--sh-rule-2)}
.bit-thr-h{display:flex;gap:6px;align-items:baseline;flex-wrap:wrap;font-size:12.5px;color:var(--sh-ink-3)}
.bit-thr-h b{color:var(--sh-ink);font-weight:650}
.bit-thr-c p{margin:0;white-space:pre-wrap;overflow-wrap:anywhere}
.bit-thr-ev{font-size:12.5px;color:var(--sh-ink-3);font-style:italic;padding-left:12px}
.bit-thr-legacy{padding-left:10px;border-left:2px dashed var(--sh-rule-2)}
.bit-thr-k{font-size:12px;font-weight:650;color:var(--sh-ink-2)}
.bit-thr textarea{width:100%;min-height:58px;padding:8px 10px;border-radius:8px;border:1px solid var(--sh-rule-2);background:var(--sh-sheet);font:inherit;color:inherit;resize:vertical}
.bit-thr textarea:focus{outline:2px solid var(--sh-accent);outline-offset:0;border-color:transparent}
.bit-thr-acts{display:flex;gap:6px;align-items:center;flex-wrap:wrap}
.bit-thr-btn{border:1px solid var(--sh-rule-2);background:var(--sh-sheet);color:var(--sh-ink);border-radius:8px;padding:5px 11px;font:inherit;font-size:12.5px;font-weight:650;cursor:pointer;min-height:32px}
.bit-thr-btn.pri{background:var(--sh-accent);border-color:var(--sh-accent);color:var(--sh-sheet)}
.bit-thr-btn:disabled{opacity:.55;cursor:default}
.bit-thr-link{border:0;background:none;padding:0;font:inherit;font-size:12px;color:var(--sh-ink-3);text-decoration:underline;text-underline-offset:2px;cursor:pointer}
.bit-thr-link.danger{color:var(--sh-ns)}
.bit-thr-msg{font-size:12px;color:var(--sh-ink-3)}
.bit-thr-msg.err{color:var(--sh-ns)}
.bit-thr-sum{display:flex;flex-direction:column;gap:6px}
.bit-thr-sum li{font-size:13.5px}`;
    document.head.appendChild(st);
  }
  function listHTML(id) {
    const me = BIT.me && BIT.me.email;
    return threadOf(id).filter(c => !c.deleted).map(c => {
      if (c.kind === 'resolved' || c.kind === 'reopened') return `<li class="bit-thr-ev">${esc(c.by || c.byEmail)} ${c.kind === 'resolved' ? 'marked this resolved' : 'reopened this'}, ${esc(whenTxt(c.at))}</li>`;
      const mine = c.byEmail === me && BIT.can('comment');
      const editing = TH.editing === c._id;
      return `<li class="bit-thr-c" data-cid="${esc(c._id)}"><div class="bit-thr-h"><b>${esc(c.by || c.byEmail)}</b><span>${esc(whenTxt(c.at))}${c.editedAt ? ' · edited' : ''}</span>
        ${mine && !editing ? `<button type="button" class="bit-thr-link" data-thr-edit="${esc(c._id)}">Edit</button><button type="button" class="bit-thr-link danger" data-thr-del="${esc(c._id)}">${TH.armed === c._id ? 'Press again to delete' : 'Delete'}</button>` : ''}</div>
        ${editing ? `<textarea data-thr-edit-input="${esc(c._id)}" aria-label="Edit your comment">${esc(c.text)}</textarea><div class="bit-thr-acts"><button type="button" class="bit-thr-btn pri" data-thr-save="${esc(c._id)}">Save</button><button type="button" class="bit-thr-btn" data-thr-cancel>Cancel</button></div>` : `<p>${esc(c.text)}</p>`}</li>`;
    }).join('');
  }
  function topHTML(id) {
    const n = threadOf(id).filter(LIVE).length;
    if (!n) return '';
    const res = resolvedOf(id);
    return `<span>${n} comment${n === 1 ? '' : 's'}</span><span class="bit-thr-state ${res ? '' : 'open'}">${res ? 'Resolved' : 'Open'}</span>`;
  }
  BIT.thread = {
    id: (app, programId, phase, key) => app === 'setup' ? 'setup|' + key : ['checkin', programId, phase || 'intake', key].join('|'),
    count: id => threadOf(id).filter(LIVE).length,
    isOpen: id => threadOf(id).some(LIVE) && !resolvedOf(id),
    loaded: () => TH.loaded,
    whenLoaded(fn) { if (TH.loaded) fn(); else TH.waiters.push(fn); },
    // ctx: {id, app, programId, programName, phase, where, key, what, legacy, prompt, placeholder}
    html(ctx) {
      thrCSS();
      TH.ctx.set(ctx.id, ctx);
      const fid = 'thr-' + (++TH.seq), can = BIT.can('comment'), n = threadOf(ctx.id).filter(LIVE).length, res = resolvedOf(ctx.id);
      const legacy = String(ctx.legacy || '').trim();
      return `<div class="bit-thr" data-thr="${esc(ctx.id)}">
        <div class="bit-thr-top" data-thr-top>${topHTML(ctx.id)}</div>
        ${legacy ? `<div class="bit-thr-legacy"><div class="bit-thr-h"><b>Saved with the answer</b><span>from before comment threads</span></div><p style="margin:0;white-space:pre-wrap">${esc(legacy)}</p></div>` : ''}
        <ol class="bit-thr-list" data-thr-list>${listHTML(ctx.id)}</ol>
        ${can ? `<div style="display:flex;flex-direction:column;gap:5px"><label class="bit-thr-k" for="${fid}" data-thr-label="${esc(ctx.prompt || 'Comment')}">${esc(n ? 'Reply' : ctx.prompt || 'Comment')}</label>
          <textarea id="${fid}" data-thr-input placeholder="${esc(ctx.placeholder || 'Anything to note')}">${esc(TH.drafts.get(ctx.id) || '')}</textarea>
          <div class="bit-thr-acts"><button type="button" class="bit-thr-btn pri" data-thr-post>Post</button>
            <button type="button" class="bit-thr-btn" data-thr-resolve ${n ? '' : 'hidden'}>${res ? 'Reopen' : 'Resolve'}</button>
            <span class="bit-thr-msg" role="status" data-thr-msg></span></div></div>`
          : (n || legacy ? '' : '<p class="bit-thr-msg" style="margin:0">No comments yet.</p>')}
      </div>`;
    },
    // Open threads for one program (and phase), for the Confirm step
    summaryHTML(app, programId, phase) {
      thrCSS();
      const ids = [...TH.byThread.keys()].filter(id => {
        const l = threadOf(id), c = l.find(LIVE); if (!c) return false;
        return c.app === app && (app === 'setup' ? l.some(x => x.programId === programId) : c.programId === programId && (c.phase || 'intake') === (phase || 'intake'));
      });
      if (!ids.length) return '';
      const open = ids.filter(id => !resolvedOf(id));
      return `<div class="box"><b>Comment threads · ${ids.length}${open.length ? `, ${open.length} open` : ''}</b><ul class="bit-thr-sum">${ids.slice(0, 8).map(id => {
        const l = threadOf(id).filter(LIVE), last = l[l.length - 1];
        return `<li><b style="font-size:12.5px;letter-spacing:0;text-transform:none;color:var(--sh-ink-2)">${resolvedOf(id) ? 'Resolved' : 'Open'}</b> ${esc(last.what || '')}: ${esc(last.text.length > 140 ? last.text.slice(0, 137) + '…' : last.text)} <span style="color:var(--sh-ink-3)">(${esc(last.by)}${l.length > 1 ? `, ${l.length} comments` : ''})</span></li>`;
      }).join('')}${ids.length > 8 ? `<li>and ${ids.length - 8} more</li>` : ''}</ul></div>`;
    },
    // The Comment button's label, with the count
    label: id => { const n = threadOf(id).filter(LIVE).length; return n ? `Comment · ${n}` : 'Comment'; }
  };
  function refreshThreads() {
    document.querySelectorAll('[data-thr]').forEach(el => {
      const id = el.dataset.thr;
      const list = el.querySelector('[data-thr-list]'); if (list && !el.querySelector('[data-thr-edit-input]:focus')) list.innerHTML = listHTML(id);
      const top = el.querySelector('[data-thr-top]'); if (top) top.innerHTML = topHTML(id);
      const rb = el.querySelector('[data-thr-resolve]'); if (rb) { rb.hidden = !threadOf(id).some(LIVE); rb.textContent = resolvedOf(id) ? 'Reopen' : 'Resolve'; }
      const lb = el.querySelector('[data-thr-label]'); if (lb) lb.textContent = threadOf(id).some(LIVE) ? 'Reply' : lb.dataset.thrLabel;
    });
    document.querySelectorAll('[data-thr-count]').forEach(b => {
      const id = b.dataset.thrCount, n = threadOf(id).filter(LIVE).length;
      b.textContent = n ? `Comment · ${n}` : 'Comment';
      b.classList.toggle('bit-thr-has', n > 0);
    });
  }
  async function writeComment(id, kind, text) {
    const c = TH.ctx.get(id); if (!c) throw new Error('no thread');
    const at = now();
    const doc = stamp({thread: id, app: c.app, programId: c.programId || '', programName: c.programName || '', phase: c.phase || '', where: c.where || '',
      itemKey: c.key || '', what: String(c.what || '').slice(0, 300), kind, text: String(text || '').slice(0, 5000), at});
    const log = stamp({at, app: c.app, programId: c.programId || '', programName: c.programName || '', where: c.where || '', key: 'comment:' + id + ':' + at, phase: c.phase || '',
      what: String(c.what || '').slice(0, 300), from: '', to: kind === 'comment' ? doc.text : kind === 'resolved' ? 'Marked the comments resolved' : 'Reopened the comments', kind: 'comment', affects: []});
    await commit([{set: [F.doc(col('comments')), doc]}, {set: [F.doc(col('changes')), log]}]);
  }
  async function changeComment(cid, patch, what) {
    const c = TH.all.get(cid); if (!c) return;
    const next = Object.assign({}, c, patch, {savedAt: now()}); delete next._id;
    const at = now();
    const log = stamp({at, app: c.app, programId: c.programId || '', programName: c.programName || '', where: c.where || '', key: 'comment:' + c.thread + ':' + at, phase: c.phase || '',
      what: c.what || '', from: c.text || '', to: patch.deleted ? '(deleted)' : patch.text, kind: 'comment', affects: []});
    await commit([{set: [ref('comments', cid), next]}, {set: [F.doc(col('changes')), log]}]);
  }
  const box = el => el.closest('[data-thr]');
  const msg = (el, t, err) => { const m = box(el) && box(el).querySelector('[data-thr-msg]'); if (m) { m.textContent = t || ''; m.className = 'bit-thr-msg' + (err ? ' err' : ''); } };
  document.addEventListener('input', e => { const t = e.target.closest && e.target.closest('[data-thr-input]'); if (t) TH.drafts.set(box(t).dataset.thr, t.value); });
  document.addEventListener('keydown', e => {
    const t = e.target.closest && e.target.closest('[data-thr-input]');
    if (t && e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); const b = box(t).querySelector('[data-thr-post]'); if (b) b.click(); }
  });
  document.addEventListener('click', async e => {
    const t = e.target.closest && e.target.closest('[data-thr-post],[data-thr-resolve],[data-thr-edit],[data-thr-save],[data-thr-cancel],[data-thr-del]');
    if (!t) return;
    e.preventDefault(); e.stopImmediatePropagation();
    const el = box(t), id = el && el.dataset.thr;
    if (!BIT.can('comment')) return;
    try {
      if (t.hasAttribute('data-thr-post')) {
        const ta = el.querySelector('[data-thr-input]'), text = ta.value.trim();
        if (!text) { ta.focus(); return; }
        t.disabled = true; msg(t, 'Posting…');
        await writeComment(id, 'comment', text);
        TH.drafts.delete(id); ta.value = ''; msg(t, ''); t.disabled = false;
      } else if (t.hasAttribute('data-thr-resolve')) {
        t.disabled = true; await writeComment(id, resolvedOf(id) ? 'reopened' : 'resolved', ''); t.disabled = false;
      } else if (t.hasAttribute('data-thr-edit')) { TH.editing = t.dataset.thrEdit; TH.armed = ''; refreshThreads(); const ta = el.querySelector('[data-thr-edit-input]'); if (ta) ta.focus(); }
      else if (t.hasAttribute('data-thr-cancel')) { TH.editing = ''; refreshThreads(); }
      else if (t.hasAttribute('data-thr-save')) {
        const cid = t.dataset.thrSave, ta = el.querySelector(`[data-thr-edit-input="${CSS.escape(cid)}"]`), text = ta ? ta.value.trim() : '';
        if (!text) return;
        await changeComment(cid, {text, editedAt: now()}); TH.editing = ''; refreshThreads();
      } else if (t.hasAttribute('data-thr-del')) {
        const cid = t.dataset.thrDel;
        if (TH.armed !== cid) { TH.armed = cid; refreshThreads(); return; }
        TH.armed = ''; await changeComment(cid, {deleted: true, text: ''});
      }
    } catch (err) {
      console.error(err); t.disabled = false;
      msg(t, /permission/.test(err.code || '') ? 'Your role can’t do that.' : 'Not saved. Check your connection and try again.', true);
    }
  });
  BIT.ready.then(() => { if (/^\/(checkin|setup)\//.test(PAGE)) watchComments(); }, () => {});

  /* ============================================================ the site's links, above the two forms */
  // The check-in and program setup have their own top bar (phase, program, save status). This thin strip above it has
  // the same links as the other pages, so Home, What changed and the rest are one click away. It scrolls away; the
  // form's own bar stays put as before.
  // The IS bar (js/isbar.js) on the two forms: inside each form's own sticky header, so the page measures it with the
  // header and nothing slides under it. Program setup hides its header until a program loads; till then the bar sits
  // on its own at the top.
  function mainNav() {
    if (!/^\/(checkin|setup)\//.test(PAGE) || !window.ISBAR) return;
    const here = PAGE.indexOf('/checkin/') === 0 ? '/checkin/' : '/setup/';
    const head = here === '/checkin/' ? document.querySelector('header.bar') : document.getElementById('head');
    const st = document.createElement('style');
    st.textContent = `.bar > #isbar{--isb-max:1360px;border-bottom-color:var(--sh-rule)}
#head > #isbar{margin-left:calc(-1 * max(16px,env(safe-area-inset-left,0px)));margin-right:calc(-1 * max(16px,env(safe-area-inset-right,0px)))}`;
    document.head.appendChild(st);
    const opts = {section: 'bit', page: ISBAR.PAGES[here], here, me: {name: BIT.me.name, role: BIT.me.role, roleName: BIT.roleName(BIT.me.role)}, admin: BIT.can('admin')};
    const onSignOut = async () => { await flushChanges(); BIT.signOut(); };
    const place = () => {
      const inHead = head && !head.hidden, into = inHead ? head : document.body, bar = document.getElementById('isbar');
      if (bar && bar.parentNode === into) return;
      ISBAR.mount(Object.assign({mode: inHead ? 'inhead' : 'sticky'}, opts), {into, before: into.firstChild, onSignOut});
      paintNew(); BIT.here && BIT.here.paint();
    };
    place();
    if (head) new MutationObserver(place).observe(head, {attributes: true, attributeFilter: ['hidden']});
    BIT.watchNew(); BIT.here.start(); BIT.history.start();
  }
  BIT.ready.then(() => { if (document.body) mainNav(); else document.addEventListener('DOMContentLoaded', mainNav); }, () => {});

  BIT.note = note;
  start();
})();
