// A stand-in for Firebase, for trying the Firebase build on this computer without a Firebase project or a network.
//
//   node tools/build-firebase.js && node firebase/test/server.js [port]      then open http://localhost:5055/?fake
//
// It serves firebase/web, answers /__/firebase/init.json like Firebase Hosting does, and serves /__test__/fake-sdk.js,
// which the site loads instead of the real Firebase SDK when it runs on localhost with ?fake. Behind that:
//   sign-in      email links go to a mailbox at /__test__/mailbox instead of being emailed
//   Firestore    an in-memory store, with the same access rules as firebase/firestore.rules, written out in JS
//   Functions    the real firebase/functions/index.js, with the Firebase and Google libraries swapped for small fakes
//   Sheets API   an in-memory spreadsheet, readable at /__test__/sheet?id=…
// Nothing here is deployed: Firebase Hosting serves firebase/web only.
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto'), Module = require('module');
const ROOT = path.join(__dirname, '..', '..'), WEB = path.join(ROOT, 'firebase', 'web');
const PORT = Number(process.argv[2] || process.env.PORT || 5055);
const rid = (n = 20) => crypto.randomBytes(n).toString('base64').replace(/[^A-Za-z0-9]/g, '').slice(0, n);
const clone = o => o === undefined ? undefined : JSON.parse(JSON.stringify(o));

/* ================================================================== the store */
const DB = new Map();             // "collection/id" -> data
let VERSION = 1;
const colOf = p => p.split('/')[0], idOf = p => p.split('/').slice(1).join('/');
const docsIn = col => [...DB.entries()].filter(([p]) => colOf(p) === col).map(([p, d]) => ({id: idOf(p), path: p, data: d}));
function runQuery(col, q) {
  let list = docsIn(col);
  (q.where || []).forEach(([f, op, v]) => { if (op !== '==') throw new Error('fake: only == filters'); list = list.filter(d => d.data[f] === v); });
  (q.orderBy || []).slice().reverse().forEach(([f, dir]) => {
    list = list.filter(d => d.data[f] !== undefined);
    list.sort((a, b) => { const x = a.data[f], y = b.data[f]; const c = x < y ? -1 : x > y ? 1 : 0; return dir === 'desc' ? -c : c; });
  });
  if (q.limit != null) list = list.slice(0, q.limit);
  return list;
}

/* ------------------------------------------------------------------ the rules (firebase/firestore.rules, in JS) */
const person = email => email ? DB.get('people/' + email) : null;
const member = email => { const p = person(email); return !!p && p.active !== false; };
const LV = {viewer: 1, commenter: 2, reviewer: 3, editor: 4, admin: 5};
const lv = email => member(email) ? LV[person(email).role] || 0 : 0;
const admin = email => lv(email) >= 5;
const sug = email => member(email) && person(email).suggest === true;         // suggests changes: no direct edits
function canRead(path, email) {
  if (!email) return false;
  const c = colOf(path);
  if (c === 'people') return member(email) || idOf(path) === email;
  if (['drafts', 'checkin', 'checkin_triage', 'setup', 'setup_status', 'finals', 'changes', 'comments', 'config', 'presence', 'versions', 'suggestions'].includes(c)) return member(email);
  return false;
}
function canWrite(w, email) {
  if (!email) return false;
  const c = colOf(w.path), exists = DB.has(w.path), del = w.op === 'delete', old = DB.get(w.path);
  const next = del ? null : (w.merge && exists ? Object.assign({}, old, w.data) : w.data);
  const stamped = !!next && next.byEmail === email;          // a delete has no new data, so it is never "stamped"
  const L = lv(email), S = sug(email);
  switch (c) {
    case 'people': return admin(email) && (del || Object.keys(LV).includes(next.role));
    case 'drafts': return false;
    case 'checkin': case 'checkin_triage': return L >= 4 && !S && stamped;
    case 'setup':
      if (S) return false;
      if (del) return L >= 4 || (L >= 3 && !!old && old.tab === 'BiT Answers');
      return stamped && (L >= 4 || (L >= 3 && next.tab === 'BiT Answers' && (!exists || old.tab === 'BiT Answers')));
    case 'setup_status': return L >= 3 && stamped;
    case 'finals': return L >= 3 && !S && !del && !exists && stamped;
    case 'presence': return member(email) && idOf(w.path) === email && (del || stamped);
    case 'versions': return L >= 4 && !del && !exists && stamped || (del && admin(email));
    case 'suggestions':
      if (del) return !!old && ((old.byEmail === email && old.status === 'open') || admin(email));
      if (!exists) return L >= 3 && stamped && next.status === 'open';
      return (stamped && old.byEmail === email && old.status === 'open') || (L >= 4 && !S && next.decidedByEmail === email && next.byEmail === old.byEmail);
    case 'changes': return !del && !exists && stamped && (L >= 4 || (L >= 3 && ['answer', 'final', 'comment'].includes(next.kind)) || (L >= 2 && next.kind === 'comment'));
    case 'comments': {
      if (del || L < 2 || !stamped || typeof next.text !== 'string' || next.text.length > 5000) return false;
      if (!exists) return ['comment', 'resolved', 'reopened'].includes(next.kind) && typeof next.thread === 'string' && next.thread.length <= 600;
      const keys = new Set(Object.keys(old).concat(Object.keys(next)));
      const changed = [...keys].filter(k => JSON.stringify(old[k]) !== JSON.stringify(next[k]));
      return old.byEmail === email && changed.every(k => ['text', 'editedAt', 'deleted', 'savedAt'].includes(k));
    }
    case 'config': return admin(email);
    default: return false;
  }
}
const denied = () => Object.assign(new Error('Missing or insufficient permissions.'), {code: 'permission-denied'});
// What real Firestore refuses: arrays inside arrays, documents over 1 MiB
function valid(data, where) {
  const walk = (v, inArr) => {
    if (Array.isArray(v)) { if (inArr) throw Object.assign(new Error(`Nested arrays are not supported (${where}).`), {code: 'invalid-argument'}); v.forEach(x => walk(x, true)); }
    else if (v && typeof v === 'object') Object.values(v).forEach(x => walk(x, false));
  };
  walk(data, false);
  if (Buffer.byteLength(JSON.stringify(data)) > 1048487) throw Object.assign(new Error(`Document too large (${where}).`), {code: 'invalid-argument'});
}
function apply(writes) {
  writes.forEach(w => { if (w.op !== 'delete') valid(w.data, w.path); });
  writes.forEach(w => {
    if (w.op === 'delete') DB.delete(w.path);
    else DB.set(w.path, clone(w.merge && DB.has(w.path) ? Object.assign({}, DB.get(w.path), w.data) : w.data));
  });
  if (writes.length) VERSION++;
}

/* ================================================================== sign-in */
const MAIL = [];                  // {to, link, at, code, used}
const TOKENS = new Map();         // token -> email
function sendLink(email, url) {
  email = String(email || '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw Object.assign(new Error('invalid email'), {code: 'auth/invalid-email'});
  const code = rid(24), u = new URL(url);
  u.searchParams.set('apiKey', 'fake'); u.searchParams.set('oobCode', code); u.searchParams.set('mode', 'signIn'); u.searchParams.set('fake', '1');
  MAIL.push({to: email, link: u.toString(), at: new Date().toISOString(), code, used: false});
}
function signIn(email, code) {
  const m = MAIL.find(x => x.code === code);
  if (!m || m.used) throw Object.assign(new Error('expired'), {code: 'auth/invalid-action-code'});
  if (m.to !== String(email || '').trim().toLowerCase()) throw Object.assign(new Error('wrong email'), {code: 'auth/invalid-email'});
  m.used = true;
  const token = rid(32); TOKENS.set(token, m.to);
  return {token, email: m.to, uid: 'u-' + crypto.createHash('sha1').update(m.to).digest('hex').slice(0, 12)};
}

/* ================================================================== the Sheets API */
const SHEETS = new Map();          // id -> {tabs: [{sheetId, title, index}], values: {title: rows}, requests: []}
function sheetsApi(url, init) {
  const u = new URL(url), m = u.pathname.match(/^\/v4\/spreadsheets\/([^/:]+)(.*)$/);
  const json = (status, body) => new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json'}});
  if (!m) return json(404, {error: {message: 'Not found'}});
  const id = m[1], rest = m[2], body = init && init.body ? JSON.parse(init.body) : {};
  if (/^missing/.test(id)) return json(404, {error: {message: 'Requested entity was not found.'}});
  if (/^private/.test(id)) return json(403, {error: {message: 'The caller does not have permission'}});
  if (!SHEETS.has(id)) SHEETS.set(id, {tabs: [{sheetId: 0, title: 'Sheet1', index: 0}], values: {Sheet1: [['something the team typed']]}, requests: []});
  const s = SHEETS.get(id), byTitle = t => s.tabs.find(x => x.title === t), tabOf = r => r.replace(/^'(.*)'(!.*)?$/, '$1').replace(/''/g, "'").replace(/!.*$/, '');
  if (!rest || rest.startsWith('?')) return json(200, {sheets: s.tabs.map(t => ({properties: t}))});
  if (rest === ':batchUpdate') {
    const replies = (body.requests || []).map(r => {
      s.requests.push(r);
      if (r.addSheet) { const t = {sheetId: s.tabs.length ? Math.max(...s.tabs.map(x => x.sheetId)) + 1 : 0, title: r.addSheet.properties.title, index: s.tabs.length}; s.tabs.push(t); s.values[t.title] = []; return {addSheet: {properties: t}}; }
      const sid = r.updateSheetProperties ? r.updateSheetProperties.properties.sheetId : (Object.values(r)[0] || {}).sheetId != null ? Object.values(r)[0].sheetId : null;
      if (sid != null && !s.tabs.some(t => t.sheetId === sid)) throw new Error('fake sheets: no sheet ' + sid);
      if (r.updateSheetProperties && r.updateSheetProperties.properties.index != null) { const t = s.tabs.find(x => x.sheetId === sid); s.tabs.splice(s.tabs.indexOf(t), 1); s.tabs.splice(r.updateSheetProperties.properties.index, 0, t); s.tabs.forEach((x, i) => x.index = i); }
      return {};
    });
    return json(200, {replies});
  }
  if (rest === '/values:batchClear') { (body.ranges || []).forEach(r => { const t = tabOf(r); if (!byTitle(t)) throw new Error('fake sheets: no tab ' + t); s.values[t] = []; }); return json(200, {}); }
  if (rest === '/values:batchUpdate') {
    if (body.valueInputOption !== 'RAW') return json(400, {error: {message: 'use RAW'}});
    (body.data || []).forEach(d => { const t = tabOf(d.range); if (!byTitle(t)) throw new Error('fake sheets: no tab ' + t); s.values[t] = d.values.map(r => r.map(v => v == null ? '' : v)); });
    return json(200, {});
  }
  return json(404, {error: {message: 'fake sheets: ' + rest}});
}
const realFetch = global.fetch;
global.fetch = async (url, init) => String(url).startsWith('https://sheets.googleapis.com/') ? sheetsApi(String(url), init) : realFetch(url, init);

/* ================================================================== Cloud Functions, with fakes for their libraries */
class HttpsError extends Error { constructor(code, message) { super(message); this.code = code; } }
function adminDoc(p) {
  return {
    id: idOf(p), path: p,
    async get() { const d = DB.get(p); return {id: idOf(p), ref: adminDoc(p), exists: d !== undefined, data: () => clone(d), get: f => d ? d[f] : undefined}; },
    async set(data, opt) { apply([{op: 'set', path: p, data: clone(data), merge: !!(opt && opt.merge)}]); }
  };
}
function adminQuery(col, q) {
  q = q || {};
  const snap = () => { const docs = runQuery(col, q).map(d => ({id: d.id, ref: adminDoc(d.path), data: () => clone(d.data), get: f => d.data[f]})); return {docs, size: docs.length, empty: !docs.length, forEach: fn => docs.forEach(fn)}; };
  return {
    _snap: snap,
    where: (f, op, v) => adminQuery(col, Object.assign({}, q, {where: (q.where || []).concat([[f, op, v]])})),
    orderBy: (f, dir) => adminQuery(col, Object.assign({}, q, {orderBy: (q.orderBy || []).concat([[f, dir || 'asc']])})),
    limit: n => adminQuery(col, Object.assign({}, q, {limit: n})),
    async get() { return snap(); },
    doc: id => adminDoc(col + '/' + (id || rid())),
  };
}
const adminDb = {
  doc: adminDoc,
  collection: adminQuery,
  async listCollections() { return [...new Set([...DB.keys()].map(colOf))].sort().map(c => ({id: c, get: async () => adminQuery(c)._snap()})); },
  batch() { const w = []; return {set: (ref, data, opt) => { w.push({op: 'set', path: ref.path, data: clone(data), merge: !!(opt && opt.merge)}); }, delete: ref => { w.push({op: 'delete', path: ref.path}); }, async commit() { apply(w); }}; },
  async runTransaction(fn) { const w = []; const tx = {get: async r => r._snap ? r._snap() : r.get(), set: (ref, data) => { w.push({op: 'set', path: ref.path, data: clone(data)}); }}; const out = await fn(tx); apply(w); return out; }
};
const FAKES = {
  'firebase-functions/v2/https': {onCall: (opt, fn) => Object.assign(fn, {__callable: true}), HttpsError},
  'firebase-functions/v2/scheduler': {onSchedule: (opt, fn) => Object.assign(fn, {__scheduled: opt.schedule})},
  'firebase-admin/app': {initializeApp: () => ({})},
  'firebase-admin/firestore': {getFirestore: () => adminDb},
  'google-auth-library': {GoogleAuth: class { async getCredentials() { return {client_email: 'bit-intake@demo-bit.iam.gserviceaccount.com'}; } async getClient() { return {getRequestHeaders: async () => ({Authorization: 'Bearer fake'})}; } }}
};
const load = Module._load;
Module._load = function (req, parent, isMain) { return FAKES[req] || load.apply(this, arguments); };
const FN_DIR = path.join(ROOT, 'firebase', 'functions');
if (!fs.existsSync(path.join(FN_DIR, 'report.js'))) { console.error('Run node tools/build-firebase.js first.'); process.exit(1); }
const FNS = require(path.join(FN_DIR, 'index.js'));
async function callFn(name, data, email) {
  const fn = FNS[name];
  if (!fn || !fn.__callable) throw new HttpsError('not-found', 'No function called ' + name);
  return fn({auth: email ? {uid: 'u', token: {email, email_verified: true}} : null, data: clone(data) || {}});
}

/* ================================================================== the client's calls */
function check(token) { return token ? TOKENS.get(token) || null : null; }
async function rpc(b) {
  const email = check(b.token);
  switch (b.op) {
    case 'version': return {version: VERSION};
    case 'sendLink': sendLink(b.email, b.url); return {ok: true};
    case 'signIn': return signIn(b.email, b.code);
    case 'get': { if (!canRead(b.path, email)) throw denied(); const d = DB.get(b.path); return {exists: d !== undefined, data: clone(d) || null, version: VERSION}; }
    case 'list': {
      const docs = runQuery(b.col, b.q || {});
      if (docs.some(d => !canRead(d.path, email)) || (!docs.length && !canRead(b.col + '/_', email))) throw denied();
      return {docs: docs.map(d => ({id: d.id, data: clone(d.data)})), version: VERSION};
    }
    case 'commit': {
      for (const w of b.writes) if (!canWrite(w, email)) throw Object.assign(denied(), {message: `Missing or insufficient permissions (${w.op} ${w.path}).`});
      apply(b.writes); return {ok: true, version: VERSION};
    }
    case 'call': {
      try { return {data: await callFn(b.name, b.data, email)}; }
      catch (e) { return {error: {code: e instanceof HttpsError ? e.code : 'internal', message: e instanceof HttpsError ? e.message : 'INTERNAL'}, detail: e instanceof HttpsError ? undefined : String(e.stack || e)}; }
    }
    default: throw new Error('fake: unknown op ' + b.op);
  }
}
// For the tests: look at and set the store directly
function testApi(u, body) {
  if (u.pathname === '/__test__/dump') { const col = u.searchParams.get('col'); return col ? docsIn(col).map(d => Object.assign({_id: d.id}, d.data)) : Object.fromEntries(DB); }
  if (u.pathname === '/__test__/mailbox.json') return MAIL.slice().reverse();
  if (u.pathname === '/__test__/sheet') { const s = SHEETS.get(u.searchParams.get('id')); return s ? {tabs: s.tabs, values: s.values, requests: s.requests.length} : null; }
  if (u.pathname === '/__test__/put' && body) { apply(body.writes || []); return {ok: true}; }
  if (u.pathname === '/__test__/reset') { DB.clear(); MAIL.length = 0; TOKENS.clear(); SHEETS.clear(); VERSION++; return {ok: true}; }
  if (u.pathname === '/__test__/run' && body) return FNS[body.name]({});        // a scheduled function, by hand
  return undefined;
}

/* ================================================================== the web server */
// Firebase Hosting's patterns, enough for firebase.json: ":name*" captures the rest, "*" one segment, "**" anything
const HOSTING = JSON.parse(fs.readFileSync(path.join(ROOT, 'firebase', 'firebase.json'), 'utf8')).hosting || {};
function matchRoute(source, pathname, destination) {
  const names = [];
  const rx = '^' + source.split('/').map(seg => {
    let m;
    if ((m = seg.match(/^:(\w+)\*$/))) { names.push(m[1]); return '(.*)'; }
    if ((m = seg.match(/^:(\w+)$/))) { names.push(m[1]); return '([^/]+)'; }
    if (seg === '**') return '.*';
    return seg.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*');
  }).join('/').replace(/\/\.\*$/, '(?:/.*)?') + '$';
  const hit = pathname.match(new RegExp(rx));
  if (!hit) return null;
  let to = destination;
  names.forEach((n, i) => { to = to.replace(new RegExp(':' + n + '\\*?', 'g'), hit[i + 1] || ''); });
  return to;
}
const TYPES = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon'};
const send = (res, status, body, type) => { res.writeHead(status, {'Content-Type': type || 'application/json', 'Cache-Control': 'no-store'}); res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body)); };
const readBody = req => new Promise(r => { let s = ''; req.on('data', c => s += c); req.on('end', () => { try { r(s ? JSON.parse(s) : null); } catch (e) { r(null); } }); });
http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://localhost');
  try {
    if (u.pathname === '/__/firebase/init.json') return send(res, 200, {projectId: 'demo-bit', apiKey: 'fake-key', authDomain: 'localhost', appId: 'fake'});
    if (u.pathname === '/__test__/fake-sdk.js') return send(res, 200, fs.readFileSync(path.join(__dirname, 'fake-sdk.js')), TYPES['.js']);
    if (u.pathname === '/__test__/rpc' && req.method === 'POST') {
      const b = await readBody(req);
      try { return send(res, 200, await rpc(b || {})); }
      catch (e) { return send(res, 200, {error: {code: e.code || 'internal', message: e.message}}); }
    }
    if (u.pathname === '/__test__/mailbox') {
      const rows = MAIL.slice().reverse().map(m => `<li><b>${m.to}</b> · ${m.at}${m.used ? ' · used' : ''}<br><a href="${m.link.replace(/&/g, '&amp;')}">Sign in</a></li>`).join('');
      return send(res, 200, `<!doctype html><meta charset=utf-8><title>Test mailbox</title><body style="font:15px system-ui;padding:20px"><h1>Test mailbox</h1><ul>${rows || '<li>Empty</li>'}</ul>`, TYPES['.html']);
    }
    if (u.pathname.startsWith('/__test__/')) { const r = await testApi(u, req.method === 'POST' ? await readBody(req) : null); return r === undefined ? send(res, 404, {error: 'not found'}) : send(res, 200, r === null ? 'null' : r); }
    // firebase.json's redirects, as Firebase Hosting does them (before any file)
    for (const r of HOSTING.redirects || []) {
      const to = matchRoute(r.source, u.pathname, r.destination);
      if (to != null) { res.writeHead(r.type || 301, {Location: to + u.search}); return res.end(); }
    }
    // static files from firebase/web, like Firebase Hosting: /x/ serves /x/index.html, /x redirects to /x/
    let p = path.normalize(decodeURIComponent(u.pathname)).replace(/^(\.\.[/\\])+/, '');
    let f = path.join(WEB, p);
    if (!f.startsWith(WEB)) return send(res, 403, 'no');
    if (fs.existsSync(f) && fs.statSync(f).isDirectory()) {
      if (!u.pathname.endsWith('/')) { res.writeHead(301, {Location: u.pathname + '/' + u.search}); return res.end(); }
      f = path.join(f, 'index.html');
    }
    // then its rewrites, for addresses with no file
    if (!fs.existsSync(f)) for (const r of HOSTING.rewrites || []) if (r.destination && matchRoute(r.source, u.pathname, '') != null) { f = path.join(WEB, r.destination); break; }
    if (!fs.existsSync(f)) return send(res, 404, 'Not found', 'text/plain');
    return send(res, 200, fs.readFileSync(f), TYPES[path.extname(f)] || 'application/octet-stream');
  } catch (e) {
    console.error(e); send(res, 500, {error: String(e.message || e)});
  }
}).listen(PORT, () => console.log(`Firebase stand-in on http://localhost:${PORT}/?fake  (mailbox: /__test__/mailbox)`));
