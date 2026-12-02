// Local test server: serves public/ (the home page at /, the check-in at /checkin, the data-model version at /setup), runs the API routes, and runs the real Apps Script code
// (google-apps-script/Code.gs) against an in-memory sheet so the whole path can be tested without Google.
// Usage: node tools/dev-server.js [port]   (NO_SHEET=1 to test the "sheet not connected" path)
const http = require('http'), fs = require('fs'), path = require('path'), vm = require('vm'), url = require('url');
const ROOT = path.join(__dirname, '..');
const PORT = Number(process.argv[2] || 3100);
process.env.ACCESS_CODE = process.env.ACCESS_CODE || 'test-code';
process.env.SHEET_SECRET = process.env.SHEET_SECRET || 'dev-secret';   // SHEET_SECRET=wrong to test a mismatched secret
if (!process.env.NO_SHEET) process.env.SHEET_WEBHOOK_URL = `http://localhost:${PORT}/mock-sheet/exec`;

/* ---------- fake Google Sheets + Apps Script runtime ---------- */
// Cells behave like Sheets: text that looks like a number becomes a number and text that looks like a date becomes
// a date, unless the cell is formatted as plain text ('@'); a leading ' keeps text literal, = + - @ would run as a
// formula, and a cell over 50,000 characters is refused.
const DATE_LIKE = /^(\d{4}-\d{2}-\d{2}|(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* \d{1,2},? \d{4})$/;
const cell = (v, text) => {
  if (typeof v !== 'string') return v;
  if (v.length > 50000) throw new Error('Your input contains more than the maximum of 50000 characters in a single cell.');
  if (v.startsWith("'")) return v.slice(1);
  if (/^[=+\-@]/.test(v)) return '#FORMULA ' + v;
  if (text) return v;
  if (v.trim() !== '' && !isNaN(Number(v))) return Number(v);
  if (DATE_LIKE.test(v.trim()) && !isNaN(Date.parse(v))) return new Date(Date.parse(v));
  return v;
};
const sheets = {};
function makeSheet(name) {
  const rows = [], text = new Set();          // text: the cells formatted as plain text, as "row,col"
  const width = () => rows.reduce((m, r) => Math.max(m, r.length), 0);
  return sheets[name] = {
    rows, text,
    appendRow(row) { rows.push(row.map(cell)); },
    getLastRow() { return rows.length; },
    getLastColumn() { return width(); },
    getDataRange() { const w = width(); return {getValues: () => rows.map(r => { const c = r.slice(); while (c.length < w) c.push(''); return c; })}; },
    getRange(r, c, nr = 1, nc = 1) {
      return {
        setFontWeight() { return this; },
        setNumberFormat(f) { for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) { const k = (r + i) + ',' + (c + j); if (f === '@') text.add(k); else text.delete(k); } return this; },
        clearContent() { for (let i = 0; i < nr; i++) { const row = rows[r - 1 + i]; if (row) for (let j = 0; j < nc; j++) if (c - 1 + j < row.length) row[c - 1 + j] = ''; } return this; },
        getValues() { const out = []; for (let i = 0; i < nr; i++) { const row = rows[r - 1 + i] || []; const o = []; for (let j = 0; j < nc; j++) o.push(row[c - 1 + j] ?? ''); out.push(o); } return out; },
        setValues(vals) {
          if (vals.length !== nr || vals.some(v => v.length !== nc)) throw new Error('The number of columns in the data does not match the number of columns in the range.');
          vals.forEach((v, i) => { const row = rows[r - 1 + i] = rows[r - 1 + i] || []; v.forEach((x, j) => { row[c - 1 + j] = cell(x, text.has((r + i) + ',' + (c + j))); }); });
          return this;
        }
      };
    },
    setFrozenRows() {}, setColumnWidths() {}
  };
}
const sandbox = {
  SpreadsheetApp: {getActiveSpreadsheet: () => ({getSheetByName: n => sheets[n] || null, insertSheet: n => makeSheet(n)})},
  ContentService: {createTextOutput: s => ({s, setMimeType() { return this; }}), MimeType: {JSON: 'json'}},
  LockService: {getScriptLock: () => ({waitLock() {}, releaseLock() {}})},
  JSON, String, Date
};
let code = fs.readFileSync(path.join(ROOT, 'google-apps-script', 'Code.gs'), 'utf8').replace("'REPLACE-WITH-A-LONG-RANDOM-STRING'", "'dev-secret'");
vm.createContext(sandbox);
vm.runInContext(code + '\nthis.doPost = doPost; this.doGet = doGet;', sandbox);
const results = new Map();

/* ---------- Vercel-style req/res shim ---------- */
function shim(res) {
  res.status = c => { res.statusCode = c; return res; };
  res.json = o => { if (!res.getHeader('Content-Type')) res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(o)); return res; };
  return res;
}
const MIME = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css'};

http.createServer((req, res) => {
  const u = url.parse(req.url, true);
  let body = '';
  req.on('data', c => body += c);
  req.on('end', async () => {
    shim(res);
    try {
      if (u.pathname === '/mock-sheet/exec' && req.method === 'POST') {
        const out = sandbox.doPost({postData: {contents: body}});
        const id = String(results.size + 1); results.set(id, out.s);
        res.statusCode = 302; res.setHeader('Location', `/mock-sheet/result?id=${id}`); return res.end();
      }
      if (u.pathname === '/mock-sheet/result') { res.setHeader('Content-Type', 'application/json'); return res.end(results.get(u.query.id) || '{}'); }
      if (u.pathname === '/mock-sheet/exec' && req.method === 'GET') { const out = sandbox.doGet({parameter: u.query}); res.setHeader('Content-Type', 'application/json'); return res.end(out.s); }
      if (u.pathname === '/mock-sheet/rows') return res.json(Object.fromEntries(Object.entries(sheets).map(([k, s]) => [k, s.rows])));
      // Test hook: serve another setup seed (?file=path), or the real one again (no file), without losing the fake sheet.
      if (u.pathname === '/mock-sheet/use-seed') {
        const key = require.resolve(path.join(ROOT, 'data', 'setup-seed.json'));
        delete require.cache[key]; delete require.cache[require.resolve(path.join(ROOT, 'api', 'setup.js'))];
        if (u.query.file) require.cache[key] = {id: key, filename: key, loaded: true, exports: JSON.parse(fs.readFileSync(path.resolve(u.query.file), 'utf8'))};
        return res.json({ok: true, file: u.query.file || 'data/setup-seed.json'});
      }
      if (u.pathname.startsWith('/api/')) {
        const name = u.pathname.slice(5).replace(/[^a-z]/g, '');
        const file = path.join(ROOT, 'api', name + '.js');
        if (!fs.existsSync(file) || name.startsWith('_')) return res.status(404).json({error: 'not_found'});
        try { req.body = body && /json/.test(req.headers['content-type'] || '') ? JSON.parse(body) : body; } catch (e) { req.body = body; }
        return await require(file)(req, res);
      }
      let p = path.join(ROOT, 'public', u.pathname === '/' ? 'index.html' : path.normalize(u.pathname).replace(/^(\.\.[/\\])+/, ''));
      if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, 'index.html');   // /setup and /setup/ serve setup/index.html, as Vercel does
      if (!p.startsWith(path.join(ROOT, 'public')) || !fs.existsSync(p)) { res.statusCode = 404; return res.end('not found'); }
      res.setHeader('Content-Type', MIME[path.extname(p)] || 'application/octet-stream');
      fs.createReadStream(p).pipe(res);
    } catch (e) { console.error(e); res.statusCode = 500; res.end(String(e)); }
  });
}).listen(PORT, () => console.log(`dev server on http://localhost:${PORT}  passcode: ${process.env.ACCESS_CODE}  sheet: ${process.env.NO_SHEET ? 'off' : 'mock'}`));
