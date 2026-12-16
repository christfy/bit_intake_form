// The /setup page (the data-model version of the check-in).
// GET  /api/setup : the schema, shared lists and drafts, plus what the team sheet holds now (one tab per model object).
// POST /api/setup : save the rows one program's setup reaches, write the drafts into empty tabs, or log a final Yes or No.
const seed = require('../data/setup-seed.json');
const {codeOk, sheet, readBody, movedTo} = require('./_lib');

// Setup Meta: which draft of each program the sheet holds (Key = program ID, Value = the draft's date).
const TABS = Object.values(seed.schema.entities).map(e => e.tab).concat(Object.keys(seed.lookups), ['BiT Answers', 'Setup Meta']);
const ALLOWED = new Set(TABS);
const KINDS = new Set(['setup-save', 'setup-seed', 'setup-confirm']);

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!codeOk(req)) { res.status(401).json({error: 'passcode'}); return; }
  if (req.method === 'GET') {
    const s = await sheet('GET', null, {scope: 'setup', tabs: TABS.join(',')});
    const ok = !!(s && s.ok);
    res.status(200).json({seed, tabs: ok ? s.tabs || {} : {}, log: ok ? s.log || {} : {}, sheet: ok ? 'ok' : (s && s.error) || 'not_configured'});
    return;
  }
  if (req.method !== 'POST') { res.status(405).json({error: 'method_not_allowed'}); return; }
  if (movedTo()) { res.status(410).json({error: 'moved', movedTo: movedTo()}); return; }      // retired: see api/moved.js
  const p = readBody(req);
  if (!p || !KINDS.has(p.kind)) { res.status(400).json({error: 'bad_kind'}); return; }
  if (p.kind !== 'setup-seed' && !/^[a-z0-9-]{1,60}$/.test(String(p.programId || ''))) { res.status(400).json({error: 'bad_program'}); return; }
  if (!Array.isArray(p.tabs) || p.tabs.some(t => !t || !ALLOWED.has(t.name) || !Array.isArray(t.headers) || !Array.isArray(t.rows))) { res.status(400).json({error: 'bad_tabs'}); return; }
  if (p.kind === 'setup-confirm' && !String(p.confirmedBy || '').trim()) { res.status(400).json({error: 'missing_name'}); return; }
  if (JSON.stringify(p).length > 2000000) { res.status(413).json({error: 'too_large'}); return; }
  const s = await sheet('POST', p);
  if (s && s.ok) { res.status(200).json({ok: true}); return; }
  const err = (s && s.error) || 'unknown';
  res.status(err === 'not_configured' ? 503 : 502).json({error: err});
};
