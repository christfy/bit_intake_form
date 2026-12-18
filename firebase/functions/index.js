/* Cloud Functions for the BiT Intake & Review site.
 *
 *   claimFirstAdmin  the first person to sign in after the first deploy puts themselves on the list, as an admin
 *   info             what this deploy carries: the drafts' versions, and the account the report sheet must be shared with
 *   loadDrafts       (admin) loads the drafts in data/ into Firestore, where only people on the list can read them
 *   exportSheet      writes the report to the team's Google Sheet now
 *   exportScheduled  the same every 15 minutes, when something changed since the last time
 *   importOld        (admin) brings over what the old Vercel site and its Google Sheet hold
 *
 * report.js and data/ are copied here by tools/build-firebase.js before each deploy.
 */
const fs = require('fs');
const path = require('path');
const {onCall, HttpsError} = require('firebase-functions/v2/https');
const {onSchedule} = require('firebase-functions/v2/scheduler');
const {initializeApp} = require('firebase-admin/app');
const {getFirestore} = require('firebase-admin/firestore');
const {GoogleAuth} = require('google-auth-library');
const report = require('./report.js');

initializeApp();
const db = getFirestore();
const REGION = 'us-central1';
const now = () => new Date().toISOString();
const parse = s => { try { return typeof s === 'string' ? JSON.parse(s) : s; } catch (e) { return null; } };
const readData = f => JSON.parse(fs.readFileSync(path.join(__dirname, 'data', f), 'utf8'));

/* ------------------------------------------------------------------ who is calling */
async function caller(req) {
  const t = req.auth && req.auth.token;
  if (!t || !t.email || t.email_verified !== true) throw new HttpsError('unauthenticated', 'Sign in first.');
  const email = String(t.email).toLowerCase();
  const p = await db.doc('people/' + email).get();
  return {email, person: p.exists ? p.data() : null};
}
async function member(req) {
  const c = await caller(req);
  if (!c.person || c.person.active === false) throw new HttpsError('permission-denied', 'You’re not on the list. Ask an admin to add you.');
  return c;
}
// The roles, least to most. firestore.rules uses the same ladder.
const LEVEL = {viewer: 1, commenter: 2, reviewer: 3, editor: 4, admin: 5};
async function atLeast(req, role, what) {
  const c = await member(req);
  if ((LEVEL[c.person.role] || 0) < LEVEL[role]) throw new HttpsError('permission-denied', what || 'Your role can’t do this.');
  return c;
}
async function admin(req) {
  const c = await member(req);
  if (c.person.role !== 'admin') throw new HttpsError('permission-denied', 'Only an admin can do this.');
  return c;
}
async function commit(ops) {                   // [{set: [ref, data]} | {del: ref}] in batches Firestore accepts
  for (let i = 0; i < ops.length; i += 400) {
    const b = db.batch();
    ops.slice(i, i + 400).forEach(o => { if (o.set) b.set(o.set[0], o.set[1]); else b.delete(o.del); });
    await b.commit();
  }
}

/* ------------------------------------------------------------------ the list */
exports.claimFirstAdmin = onCall({region: REGION}, async req => {
  const c = await caller(req);
  const name = String((req.data && req.data.name) || '').trim() || c.email.split('@')[0];
  const ok = await db.runTransaction(async tx => {
    const any = await tx.get(db.collection('people').limit(1));
    if (!any.empty) return false;
    tx.set(db.doc('people/' + c.email), {name, role: 'admin', active: true, addedBy: 'first sign-in', at: now()});
    return true;
  });
  if (!ok) throw new HttpsError('failed-precondition', 'Someone has already set the site up. Ask an admin to add you to the list.');
  return {ok: true};
});

/* ------------------------------------------------------------------ the drafts */
let SA_EMAIL = null;
async function serviceAccount() {
  if (SA_EMAIL) return SA_EMAIL;
  try { const creds = await new GoogleAuth().getCredentials(); SA_EMAIL = creds.client_email || ''; } catch (e) { SA_EMAIL = ''; }
  return SA_EMAIL;
}
exports.info = onCall({region: REGION}, async req => {
  await member(req);
  const ci = readData('programs.json'), su = readData('setup-seed.json');
  return {bundled: {checkin: ci.version, setup: su.version}, serviceAccount: await serviceAccount()};
});
exports.loadDrafts = onCall({region: REGION}, async req => {
  const c = await admin(req);
  const ci = readData('programs.json'), su = readData('setup-seed.json'), at = now();
  await commit([
    {set: [db.doc('drafts/checkin'), {json: JSON.stringify(ci), version: String(ci.version || ''), at, by: c.person.name || c.email, byEmail: c.email}]},
    {set: [db.doc('drafts/setup'), {json: JSON.stringify(su), version: String(su.version || ''), at, by: c.person.name || c.email, byEmail: c.email}]},
    {set: [db.collection('changes').doc(), {at, app: 'site', programId: '', programName: '', where: 'Drafts', key: 'drafts', kind: 'draft',
      what: 'Loaded the drafts from this deploy', from: '', to: `Check-in ${ci.version}, setup ${su.version}`, affects: [], by: c.person.name || c.email, byEmail: c.email, savedAt: at}]}
  ]);
  return {checkin: ci.version, setup: su.version};
});

/* ------------------------------------------------------------------ the report sheet */
async function reportData() {
  const get = async name => (await db.collection(name).get()).docs.map(d => Object.assign({_id: d.id}, d.data()));
  const [checkin, statuses, finals, people, comments] = await Promise.all([get('checkin'), get('setup_status'), get('finals'), get('people'), get('comments')]);
  const tri = await db.doc('checkin_triage/latest').get();
  const cs = await db.collection('changes').orderBy('at', 'desc').limit(5000).get();
  const draft = await db.doc('drafts/checkin').get();
  const ci = draft.exists ? parse(draft.get('json')) : null;
  // program setup's rows as tabs (BiT's answers, and what each program's records are), and whether the record is shared
  const setupTabs = {};
  (await get('setup')).sort((a, b) => (a.n || 0) - (b.n || 0)).forEach(r => {
    const t = setupTabs[r.tab] = setupTabs[r.tab] || {headers: [], rows: [], objs: []};
    (r.h || []).forEach(h => { if (t.headers.indexOf(h) < 0) t.headers.push(h); });
    const o = {}; (r.h || []).forEach((h, i) => { o[h] = (r.v || [])[i]; }); t.objs.push(o);
  });
  Object.values(setupTabs).forEach(t => { t.rows = t.objs.map(o => t.headers.map(h => o[h] == null ? '' : o[h])); delete t.objs; });
  const shared = await db.doc('config/shared').get();
  return {checkin, triage: tri.exists ? tri.data() : null, setupTabs, shared: shared.exists ? shared.data() : null, setupStatus: statuses.map(s => Object.assign({programId: s.programId}, parse(s.json) || {})),
    finals, changes: cs.docs.map(d => d.data()), people, comments, programs: ((ci && ci.programs) || []).map(p => ({id: p.id, name: p.name}))};
}
function sheetIdOf(v) {
  const s = String(v || '').trim(), m = s.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
  return m ? m[1] : /^[a-zA-Z0-9_-]{20,}$/.test(s) ? s : '';
}
async function sheetsApi() {
  const auth = new GoogleAuth({scopes: ['https://www.googleapis.com/auth/spreadsheets']});
  const client = await auth.getClient();
  const headers = await client.getRequestHeaders();
  return async (id, suffix, method, body) => {
    const r = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${id}${suffix}`, {method: method || 'GET',
      headers: Object.assign({}, headers, {'Content-Type': 'application/json'}), body: body ? JSON.stringify(body) : undefined});
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      const msg = (j.error && j.error.message) || ('HTTP ' + r.status);
      const sa = await serviceAccount();
      if (r.status === 403 && /has not been used|is disabled|SERVICE_DISABLED/i.test(msg)) throw new HttpsError('failed-precondition', 'The Google Sheets API is off for this project. Turn it on in the Google Cloud console (APIs & Services → Library → Google Sheets API), then try again.');
      if (r.status === 403) throw new HttpsError('failed-precondition', `The report sheet isn’t shared with the app. Share it with ${sa || 'the app’s service account'} as an Editor, then try again.`);
      if (r.status === 404) throw new HttpsError('failed-precondition', 'No Google Sheet has that address. Check the link on the admin page.');
      throw new HttpsError('internal', 'Google Sheets said: ' + msg);
    }
    return j;
  };
}
const q = name => `'${String(name).replace(/'/g, "''")}'`;
async function writeSheet(id, tabs) {
  const api = await sheetsApi();
  const meta = await api(id, '?fields=sheets(properties(sheetId,title,index))');
  const have = new Map((meta.sheets || []).map(s => [s.properties.title, s.properties]));
  const add = tabs.filter(t => !have.has(t.name)).map(t => ({addSheet: {properties: {title: t.name, gridProperties: {frozenRowCount: 1}}}}));
  if (add.length) {
    const r = await api(id, ':batchUpdate', 'POST', {requests: add});
    (r.replies || []).forEach(x => { if (x.addSheet) have.set(x.addSheet.properties.title, x.addSheet.properties); });
  }
  await api(id, '/values:batchClear', 'POST', {ranges: tabs.map(t => q(t.name))});
  await api(id, '/values:batchUpdate', 'POST', {valueInputOption: 'RAW', data: tabs.map(t => ({range: q(t.name) + '!A1', values: [t.headers].concat(t.rows)}))});
  const stamp = new Intl.DateTimeFormat('en-US', {timeZone: 'America/Chicago', dateStyle: 'medium', timeStyle: 'short'}).format(new Date());
  const requests = [];
  tabs.forEach((t, i) => {
    const sid = have.get(t.name).sheetId, cols = t.headers.length, rows = t.rows.length + 1;
    requests.push({updateSheetProperties: {properties: {sheetId: sid, index: i, gridProperties: {frozenRowCount: 1}}, fields: 'index,gridProperties.frozenRowCount'}});
    requests.push({clearBasicFilter: {sheetId: sid}});
    requests.push({repeatCell: {range: {sheetId: sid, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: cols},
      cell: {userEnteredFormat: {textFormat: {bold: true}, backgroundColor: {red: 0.906, green: 0.922, blue: 0.941}, verticalAlignment: 'TOP', wrapStrategy: 'WRAP'}},
      fields: 'userEnteredFormat(textFormat,backgroundColor,verticalAlignment,wrapStrategy)'}});
    if (rows > 1) requests.push({repeatCell: {range: {sheetId: sid, startRowIndex: 1, endRowIndex: rows, startColumnIndex: 0, endColumnIndex: cols},
      cell: {userEnteredFormat: {verticalAlignment: 'TOP', wrapStrategy: 'WRAP', textFormat: {bold: false}, backgroundColor: {red: 1, green: 1, blue: 1}}},
      fields: 'userEnteredFormat(verticalAlignment,wrapStrategy,textFormat,backgroundColor)'}});
    requests.push({setBasicFilter: {filter: {range: {sheetId: sid, startRowIndex: 0, endRowIndex: rows, startColumnIndex: 0, endColumnIndex: cols}}}});
    (t.widths || []).forEach((w, c) => requests.push({updateDimensionProperties: {range: {sheetId: sid, dimension: 'COLUMNS', startIndex: c, endIndex: c + 1}, properties: {pixelSize: Math.round(w * 7.5)}, fields: 'pixelSize'}}));
    if (i === 0) requests.push({updateCells: {range: {sheetId: sid, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: 1},
      rows: [{values: [{note: `Written by the BiT Intake & Review site, ${stamp} (Tulsa time). Changes made here are replaced at the next update: make them on the site.`}]}], fields: 'note'}});
  });
  await api(id, ':batchUpdate', 'POST', {requests});
  return `https://docs.google.com/spreadsheets/d/${id}/edit`;
}
async function exportNow(by) {
  const cfgRef = db.doc('config/export'), cfg = (await cfgRef.get()).data() || {};
  const id = sheetIdOf(cfg.sheet);
  if (!id) throw new HttpsError('failed-precondition', 'No report sheet is set yet. An admin adds its link on the admin page.');
  try {
    const tabs = report.build(await reportData(), {download: false});
    const url = await writeSheet(id, tabs);
    const at = now();
    await cfgRef.set({lastExportAt: at, lastExportBy: by, lastError: '', url}, {merge: true});
    return {ok: true, at, url, tabs: tabs.map(t => ({name: t.name, rows: t.rows.length}))};
  } catch (e) {
    await cfgRef.set({lastError: String(e.message || e).slice(0, 500), lastErrorAt: now()}, {merge: true});
    throw e;
  }
}
exports.exportSheet = onCall({region: REGION, timeoutSeconds: 120}, async req => {
  const c = await member(req);
  return exportNow(c.person.name || c.email);
});
// Every 15 minutes: write the report again if anything was saved since the last time
exports.exportScheduled = onSchedule({region: REGION, schedule: 'every 15 minutes', timeZone: 'America/Chicago', timeoutSeconds: 120}, async () => {
  const cfg = (await db.doc('config/export').get()).data() || {};
  if (!sheetIdOf(cfg.sheet)) return;
  const latest = async name => { const s = await db.collection(name).orderBy('savedAt', 'desc').limit(1).get(); return s.empty ? '' : String(s.docs[0].get('savedAt') || ''); };
  const newest = (await Promise.all(['changes', 'checkin', 'setup_status', 'finals', 'comments'].map(latest))).sort().pop() || '';
  if (cfg.lastExportAt && newest <= cfg.lastExportAt) return;
  try { await exportNow('every 15 minutes'); } catch (e) { console.error('export failed', e.message || e); }
});

/* ------------------------------------------------------------------ the hub's documents */
// Handbooks and other pages the team makes. They're deployed with the functions (firebase/docs, copied here by
// tools/build-firebase.js), never with the website, so nobody gets one without being signed in and on the list.
const zlib = require('zlib');
const DOCS_DIR = path.join(__dirname, 'docs');
let DOCS = null;
function docsManifest() {
  if (!DOCS) {
    try { DOCS = JSON.parse(fs.readFileSync(path.join(DOCS_DIR, 'docs.json'), 'utf8')); } catch (e) { DOCS = {sections: {}, docs: []}; }
    DOCS.docs = (DOCS.docs || []).filter(d => d && /^[a-z0-9-]+$/.test(d.slug || '') && /^[a-z0-9-]+$/.test(d.section || '') && fs.existsSync(path.join(DOCS_DIR, path.basename(d.file || ''))));
  }
  return DOCS;
}
const GZ = new Map();          // slug -> base64 of the gzipped page, kept while the function stays warm
// A backup an admin keeps: every collection in the database, every document as saved, in one file. Nothing is changed.
// Dates Firestore keeps as timestamps come out as ISO text. Sent compressed; the Admin page unpacks it and saves it.
const plain = v => v && typeof v.toDate === 'function' ? v.toDate().toISOString()
  : Array.isArray(v) ? v.map(plain) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)])) : v;
exports.backupAll = onCall({region: REGION, memory: '1GiB', timeoutSeconds: 300}, async req => {
  const c = await admin(req);
  const out = {what: 'Everything in the IS hub’s database (Firestore), as saved', exportedAt: new Date().toISOString(), by: c.person.name || c.email,
    project: process.env.GCLOUD_PROJECT || process.env.GCP_PROJECT || '', counts: {}, collections: {}};
  for (const ref of await db.listCollections()) {
    const snap = await ref.get();
    out.collections[ref.id] = snap.docs.map(d => Object.assign({_id: d.id}, plain(d.data())));
    out.counts[ref.id] = snap.size;
  }
  const json = JSON.stringify(out);
  return {counts: out.counts, bytes: Buffer.byteLength(json), exportedAt: out.exportedAt, gz: zlib.gzipSync(json).toString('base64')};
});

exports.listDocs = onCall({region: REGION}, async req => {
  await member(req);
  const m = docsManifest();
  return {sections: m.sections || {}, docs: m.docs.map(d => ({slug: d.slug, section: d.section, program: d.program || '', kind: d.kind || 'Document', title: d.title || d.slug,
    description: d.description || '', updated: d.updated || '', size: fs.statSync(path.join(DOCS_DIR, path.basename(d.file))).size}))};
});
exports.getDoc = onCall({region: REGION, memory: '512MiB'}, async req => {
  await member(req);
  const want = req.data || {};
  const d = docsManifest().docs.find(x => x.slug === want.slug && (!want.section || x.section === want.section));
  if (!d) throw new HttpsError('not-found', 'There’s no document at this address.');
  const file = path.join(DOCS_DIR, path.basename(d.file));
  const out = {slug: d.slug, section: d.section, title: d.title || d.slug};
  if (want.gz) {               // about a quarter of the size; the page unzips it
    if (!GZ.has(d.slug)) GZ.set(d.slug, zlib.gzipSync(fs.readFileSync(file), {level: 9}).toString('base64'));
    out.gz = GZ.get(d.slug);
  } else out.html = fs.readFileSync(file, 'utf8');
  return out;
});

/* ------------------------------------------------------------------ a reviewer's save in the check-in form */
// Reviewers press Yes and No and give the final answer, but don't change values. Their page sends its whole copy of the
// program, as an editor's does; this takes only BiT's answers from it (verdict and ok on each item, matched by id) and
// the final answer, and applies them to the saved version, or to the draft if nobody has saved this one yet.
const ANSWER_KEYS = ['verdict', 'ok'];
function mergeAnswers(base, incoming) {
  if (Array.isArray(base) && Array.isArray(incoming)) {
    const byId = new Map();
    base.forEach(x => { if (x && typeof x === 'object' && x.id != null) byId.set(String(x.id), x); });
    incoming.forEach((x, i) => {
      if (!x || typeof x !== 'object') return;
      const b = x.id != null ? byId.get(String(x.id)) : (base.length === incoming.length ? base[i] : null);
      if (b && typeof b === 'object') mergeAnswers(b, x);
    });
    return;
  }
  if (!base || !incoming || typeof base !== 'object' || typeof incoming !== 'object') return;
  Object.keys(incoming).forEach(k => {
    const v = incoming[k];
    if (ANSWER_KEYS.includes(k)) {
      if (k === 'verdict' && ['', 'yes', 'no'].includes(v)) base[k] = v;
      if (k === 'ok' && typeof v === 'boolean') base[k] = v;
    } else if (base[k] && typeof base[k] === 'object' && v && typeof v === 'object') mergeAnswers(base[k], v);
  });
}
function draftProfile(data, key) {
  const i = key.indexOf(':'), pid = i < 0 ? key : key.slice(0, i), phase = i < 0 ? 'intake' : key.slice(i + 1);
  const d = ((data && data.programs) || []).find(p => p.id === pid);
  if (!d) return null;
  const copy = o => JSON.parse(JSON.stringify(o));
  if (phase === 'intake') return copy(d);
  const ph = (d.phases || {})[phase];
  if (!ph) return null;
  return {id: pid, phase, name: d.name, kind: d.kind, short: d.short, template: d.template, basics: copy(ph.basics || {}), items: copy(ph.items || {}), questions: copy(ph.questions || [])};
}
const META_KEYS = ['status', 'at', 'savedAt', 'confirmedBy', 'role', 'note', 'wasConfirmed', 'wasDeclined', 'pendingName', 'pendingRole', 'pendingNote'];
const text = (v, n) => String(v == null ? '' : v).slice(0, n || 2000);
const texts = a => (Array.isArray(a) ? a : []).slice(0, 400).map(x => text(x, 2000));
exports.reviewSave = onCall({region: REGION}, async req => {
  const who = await member(req);
  if (who.person.suggest === true) throw new HttpsError('permission-denied', 'Your answers go in as suggestions.');
  const c = await atLeast(req, 'reviewer', 'Only reviewers, editors and admins can answer.');
  const d = req.data || {};
  const key = String(d.key || '');
  if (!/^[a-z0-9][a-z0-9-]{0,80}(:(participation|post|tracking))?$/.test(key)) throw new HttpsError('invalid-argument', 'Which program?');
  const ref = db.doc('checkin/' + key), cur = await ref.get();
  let base = cur.exists ? parse(cur.get('profile')) : null;
  if (!base) { const dr = await db.doc('drafts/checkin').get(); base = draftProfile(dr.exists ? parse(dr.get('json')) : null, key); }
  if (!base) throw new HttpsError('failed-precondition', 'There’s nothing saved for this program yet.');
  mergeAnswers(base, d.profile);
  if (d.profile && typeof d.profile === 'object' && d.profile.rev != null && base.rev == null) base.rev = d.profile.rev;
  const was = cur.exists ? parse(cur.get('meta')) || {} : {};
  const meta = Object.assign({}, was);
  if (d.meta && typeof d.meta === 'object') META_KEYS.forEach(k => { if (d.meta[k] !== undefined) meta[k] = typeof d.meta[k] === 'object' ? parse(JSON.stringify(d.meta[k])) : text(d.meta[k], 2000); });
  if (meta.status && !['draft', 'progress', 'confirmed', 'declined'].includes(meta.status)) meta.status = 'progress';
  const final = d.kind === 'confirmed' || d.kind === 'declined';
  const at = text(d.at, 40) || now();
  const doc = {kind: final ? d.kind : 'autosave', programId: text(d.programId, 100), programName: text(d.programName, 200), phase: text(d.phase || 'intake', 20), phaseName: text(d.phaseName, 60), at,
    profile: JSON.stringify(base), meta: JSON.stringify(meta), flat: 'null',
    summary: text(d.summary, 4000), changes: texts(d.changes), open: texts(d.open), comments: texts(d.comments),
    confirmedBy: final ? text(d.confirmedBy, 200) : (cur.exists ? cur.get('confirmedBy') || '' : ''), role: final ? text(d.role, 200) : (cur.exists ? cur.get('role') || '' : ''),
    note: final ? text(d.note, 4000) : (cur.exists ? cur.get('note') || '' : ''),
    by: c.person.name || c.email, byEmail: c.email, savedAt: now()};
  await ref.set(doc);
  return {ok: true, doc: {kind: doc.kind, confirmedBy: doc.confirmedBy, role: doc.role, note: doc.note, savedAt: doc.savedAt}};
});

/* ------------------------------------------------------------------ bringing over the old site's data */
// The old site answers with exactly what its sheet holds, given its passcode: the check-in's newest save per program
// and phase, the quick checks, every program setup tab, and setup's final answers.
exports.importOld = onCall({region: REGION, timeoutSeconds: 120}, async req => {
  const c = await admin(req);
  const base = String((req.data && req.data.url) || '').trim().replace(/\/+$/, '');
  const code = String((req.data && req.data.passcode) || '');
  if (!/^https?:\/\/[^\s/]+/.test(base)) throw new HttpsError('invalid-argument', 'Give the old site’s address, such as https://bit-intake.vercel.app');
  const get = async p => {
    let r;
    try { r = await fetch(base + p, {headers: {'x-access-code': code}}); } catch (e) { throw new HttpsError('unavailable', 'The old site couldn’t be reached at that address.'); }
    if (r.status === 401) throw new HttpsError('permission-denied', 'The old site didn’t accept that passcode.');
    if (!r.ok) throw new HttpsError('unavailable', `The old site answered ${r.status}.`);
    return r.json();
  };
  const [progs, setup] = await Promise.all([get('/api/programs'), get('/api/setup')]);
  if (progs.sheet !== 'ok' || setup.sheet !== 'ok') throw new HttpsError('failed-precondition', 'The old site couldn’t read its Google Sheet, so there is nothing to bring over.');
  const existing = (await db.collection('checkin').limit(1).get()).size + (await db.collection('setup').limit(1).get()).size;
  if (existing && !(req.data && req.data.replace)) throw new HttpsError('already-exists', 'The new site already holds saved work. Import again with “Replace what’s there” to overwrite it.');
  const at = now(), by = c.person.name || c.email, ops = [];
  if (existing) {
    for (const name of ['checkin', 'setup', 'setup_status']) (await db.collection(name).get()).docs.forEach(d => ops.push({del: d.ref}));
    const tri = db.doc('checkin_triage/latest'); if ((await tri.get()).exists) ops.push({del: tri});
    (await db.collection('finals').where('by', '==', 'Imported').get()).docs.forEach(d => ops.push({del: d.ref}));    // a second import replaces the first one's
  }
  const PH = {intake: 'Intake & Review', participation: 'Program participation', post: 'Post-participation', tracking: 'Tracking'};
  let nci = 0, nrows = 0, nfin = 0;
  Object.entries(progs.latest || {}).forEach(([key, v]) => {
    const profile = v.profile || {}, phase = v.phase || 'intake', final = v.kind === 'confirmed' || v.kind === 'declined';
    const pid = key.split(':')[0];
    ops.push({set: [db.doc('checkin/' + key), {kind: final ? v.kind : 'autosave', programId: pid, programName: profile.name || pid, phase, phaseName: PH[phase] || phase, at: v.at || at,
      profile: JSON.stringify(profile), meta: JSON.stringify(v.meta || {status: final ? v.kind : 'progress', confirmedBy: v.confirmedBy || '', at: v.at}), flat: 'null',
      summary: '', changes: [], open: [], comments: [], confirmedBy: v.confirmedBy || '', role: v.role || '', note: '', by: 'Imported', byEmail: c.email, savedAt: at}]});
    nci++;
    if (final) { ops.push({set: [db.collection('finals').doc(), {app: 'checkin', programId: pid, programName: profile.name || pid, phase, where: PH[phase] || phase, at: v.at || at,
      answer: v.kind === 'confirmed' ? 'yes' : 'no', confirmedBy: v.confirmedBy || '', role: v.role || '', note: '', summary: '', changes: [], open: [], comments: [], payload: '', by: 'Imported', byEmail: c.email, savedAt: at}]}); nfin++; }
  });
  if (progs.triage) {
    const keep = l => (l || []).map(x => ({id: String(x.id), name: String(x.name || ''), answer: String(x.answer || '')}));
    ops.push({set: [db.doc('checkin_triage/latest'), {at: progs.triage.at || at, signups: keep(progs.triage.signups), dormant: keep(progs.triage.dormant), by: 'Imported', byEmail: c.email, savedAt: at}]});
  }
  const slug = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  Object.entries(setup.tabs || {}).forEach(([tab, t]) => {
    (t.rows || []).forEach((r, n) => {
      const id = String(r[0] == null ? '' : r[0]); if (!id) return;
      ops.push({set: [db.doc('setup/' + slug(tab) + '~' + encodeURIComponent(id)), {tab, id, h: t.headers.map(String), v: t.headers.map((h, i) => r[i] == null ? '' : String(r[i])), n, programId: '', by: 'Imported', byEmail: c.email, savedAt: at}]});
      nrows++;
    });
  });
  Object.entries(setup.log || {}).forEach(([pid, l]) => {
    ops.push({set: [db.collection('finals').doc(), {app: 'setup', programId: pid, programName: pid, phase: 'intake', where: 'Program setup', at: l.at || at, answer: /^Not yet/.test(l.answer || '') ? 'no' : 'yes',
      confirmedBy: l.by || '', role: l.role || '', note: l.note || '', summary: '', changes: [], open: [], comments: [], payload: '', by: 'Imported', byEmail: c.email, savedAt: at}]});
    nfin++;
  });
  ops.push({set: [db.collection('changes').doc(), {at, app: 'site', programId: '', programName: '', where: 'Import', key: 'import', kind: 'import', what: 'Brought over the old site’s data',
    from: base, to: `${nci} check-in save${nci === 1 ? '' : 's'}, ${nrows} setup row${nrows === 1 ? '' : 's'}, ${nfin} final answer${nfin === 1 ? '' : 's'}`, affects: [], by, byEmail: c.email, savedAt: at}]});
  await commit(ops);
  return {checkin: nci, setupRows: nrows, finals: nfin, replaced: !!existing};
});
