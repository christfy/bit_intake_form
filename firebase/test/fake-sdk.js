// The parts of the Firebase web SDK the site uses, talking to firebase/test/server.js instead of Google.
// bit.js imports this in place of the real SDK when the site runs on localhost with ?fake. Same function names and
// shapes as the modular SDK (v12), so bit.js and the pages run the same code either way.
const AUTH_KEY = 'fake:auth';
async function rpc(body) {
  const r = await fetch('/__test__/rpc', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
  const j = await r.json();
  if (j.error) throw Object.assign(new Error(j.error.message || j.error.code), {code: j.error.code, name: 'FirebaseError'});
  return j;
}
let AUTH = null;
const token = () => AUTH && AUTH.currentUser ? AUTH.currentUser._token : null;
const autoId = () => Array.from(crypto.getRandomValues(new Uint8Array(15)), b => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'[b % 62]).join('').slice(0, 20);

/* ------------------------------------------------------------ app, auth */
function initializeApp(cfg) { return {options: cfg}; }
function getAuth() {
  if (AUTH) return AUTH;
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(AUTH_KEY) || 'null'); } catch (e) {}
  AUTH = {currentUser: saved ? user(saved) : null, _ls: []};
  return AUTH;
}
const user = s => ({uid: s.uid, email: s.email, emailVerified: true, _token: s.token});
function onAuthStateChanged(auth, cb) {
  auth._ls.push(cb);
  setTimeout(() => cb(auth.currentUser), 0);
  return () => { auth._ls = auth._ls.filter(x => x !== cb); };
}
const tell = auth => auth._ls.forEach(cb => setTimeout(() => cb(auth.currentUser), 0));
async function sendSignInLinkToEmail(auth, email, settings) { await rpc({op: 'sendLink', email, url: settings.url}); }
function isSignInWithEmailLink(auth, href) { try { const u = new URL(href); return u.searchParams.get('mode') === 'signIn' && !!u.searchParams.get('oobCode'); } catch (e) { return false; } }
async function signInWithEmailLink(auth, email, href) {
  const code = new URL(href).searchParams.get('oobCode');
  const r = await rpc({op: 'signIn', email, code});
  try { localStorage.setItem(AUTH_KEY, JSON.stringify(r)); } catch (e) {}
  auth.currentUser = user(r); tell(auth);
  return {user: auth.currentUser};
}
async function signOut(auth) { try { localStorage.removeItem(AUTH_KEY); } catch (e) {} auth.currentUser = null; tell(auth); }

/* ------------------------------------------------------------ Firestore */
function getFirestore() { return {type: 'firestore'}; }
function collection(db, name) { return {type: 'collection', id: name, path: name}; }
function doc(a, ...segs) {
  if (a && a.type === 'collection') { const id = segs[0] || autoId(); return {type: 'document', id, path: a.path + '/' + id}; }
  const p = segs.join('/');
  return {type: 'document', id: p.split('/').slice(1).join('/'), path: p};
}
const orderBy = (field, dir) => ({k: 'orderBy', v: [field, dir || 'asc']});
const limit = n => ({k: 'limit', v: n});
const where = (f, op, v) => ({k: 'where', v: [f, op, v]});
function query(c, ...cons) {
  const q = {orderBy: [], where: [], limit: null};
  cons.forEach(x => { if (x.k === 'limit') q.limit = x.v; else q[x.k].push(x.v); });
  return {type: 'query', path: c.path, q};
}
const docSnap = (ref, r) => ({id: ref.id, ref, exists: () => r.exists, data: () => r.exists ? r.data : undefined, get: f => r.exists ? r.data[f] : undefined});
const querySnap = (coll, docs, prev) => {
  const list = docs.map(d => ({id: d.id, ref: {type: 'document', id: d.id, path: coll + '/' + d.id}, exists: () => true, data: () => d.data, get: f => d.data[f]}));
  const changes = () => {
    const before = prev || new Map(), out = [];
    list.forEach(d => { const was = before.get(d.id); if (!was) out.push({type: 'added', doc: d}); else if (JSON.stringify(was) !== JSON.stringify(d.data())) out.push({type: 'modified', doc: d}); });
    const ids = new Set(list.map(d => d.id));
    before.forEach((data, id) => { if (!ids.has(id)) out.push({type: 'removed', doc: {id, data: () => data}}); });
    return out;
  };
  return {docs: list, size: list.length, empty: !list.length, forEach: fn => list.forEach(fn), docChanges: changes};
};
async function getDoc(ref) { return docSnap(ref, await rpc({op: 'get', path: ref.path, token: token()})); }
async function getDocs(qc) { const r = await rpc({op: 'list', col: qc.path, q: qc.q || {}, token: token()}); return querySnap(qc.path, r.docs); }
const strip = o => JSON.parse(JSON.stringify(o));
async function setDoc(ref, data, opt) { await rpc({op: 'commit', token: token(), writes: [{op: 'set', path: ref.path, data: strip(data), merge: !!(opt && opt.merge)}]}); }
async function deleteDoc(ref) { await rpc({op: 'commit', token: token(), writes: [{op: 'delete', path: ref.path}]}); }
async function addDoc(c, data) { const ref = doc(c); await setDoc(ref, data); return ref; }
function writeBatch() {
  const writes = [];
  const b = {
    set(ref, data, opt) { writes.push({op: 'set', path: ref.path, data: strip(data), merge: !!(opt && opt.merge)}); return b; },
    delete(ref) { writes.push({op: 'delete', path: ref.path}); return b; },
    async commit() { if (writes.length > 500) throw Object.assign(new Error('A batch holds at most 500 writes.'), {code: 'invalid-argument'}); await rpc({op: 'commit', token: token(), writes}); }
  };
  return b;
}
// Live updates: ask the server whether anything changed, a few times a second, and send what's new
function onSnapshot(target, next, error) {
  let stop = false, seen = 0, prev = null, timer = null;
  const tick = async () => {
    if (stop) return;
    try {
      const {version} = await rpc({op: 'version'});
      if (version !== seen) {
        seen = version;
        if (target.type === 'document') next(docSnap(target, await rpc({op: 'get', path: target.path, token: token()})));
        else {
          const r = await rpc({op: 'list', col: target.path, q: target.q || {}, token: token()});
          const s = querySnap(target.path, r.docs, prev);
          prev = new Map(r.docs.map(d => [d.id, d.data]));
          if (!stop) next(s);
        }
      }
    } catch (e) { if (error) error(e); stop = true; return; }
    timer = setTimeout(tick, 250);
  };
  tick();
  return () => { stop = true; clearTimeout(timer); };
}

/* ------------------------------------------------------------ Functions */
function getFunctions() { return {type: 'functions'}; }
function httpsCallable(fns, name) {
  return async data => {
    const r = await fetch('/__test__/rpc', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({op: 'call', name, data, token: token()})}).then(x => x.json());
    if (r.error) { if (r.detail) console.error(r.detail); throw Object.assign(new Error(r.error.message), {code: 'functions/' + r.error.code, name: 'FirebaseError'}); }
    return {data: r.data};
  };
}

export default {initializeApp, getAuth, onAuthStateChanged, sendSignInLinkToEmail, isSignInWithEmailLink, signInWithEmailLink, signOut,
  getFirestore, collection, doc, getDoc, getDocs, setDoc, deleteDoc, addDoc, writeBatch, onSnapshot, query, orderBy, limit, where,
  getFunctions, httpsCallable};
