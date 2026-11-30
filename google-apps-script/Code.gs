/**
 * BiT Program Check-in: the team sheet behind the Vercel page.
 *
 * Each program is checked in four phases: Intake & Review, Program participation, Post-participation and Tracking.
 * Every program-and-phase pair is its own row, so different people can answer different phases.
 *
 * Two tabs:
 *   Working copy : one row per program and phase, overwritten every time the page autosaves. This is what the page loads.
 *   Responses    : one row per answer, never overwritten. "Confirmed" when BiT said Yes, "Not yet" when BiT said No.
 *
 * Setup (once):
 * 1. Make a Google Sheet. Extensions > Apps Script. Paste this file over Code.gs.
 * 2. Set SECRET below to a long random string. Put the same value in Vercel as SHEET_SECRET.
 * 3. Deploy > New deployment > Web app. Execute as: Me. Who has access: Anyone.
 *    ("Anyone" is needed so Vercel's server can reach it; the SECRET is what keeps others out.)
 * 4. Copy the web app URL into Vercel as SHEET_WEBHOOK_URL.
 * If you change this code later, use Deploy > Manage deployments > Edit > New version, so the URL stays the same.
 *
 * Upgrading from the version without phases: paste this over the old code and deploy a new version. The first save
 * rewrites both tabs into the new columns (each row is rebuilt from its own saved JSON), so nothing needs moving by hand.
 */
const SECRET = 'REPLACE-WITH-A-LONG-RANDOM-STRING';
const CHUNK = 45000; // a cell holds at most 50,000 characters

const PHASE_NAMES = {intake: 'Intake & Review', participation: 'Program participation', post: 'Post-participation', tracking: 'Tracking'};

const LOG_NAME = 'Responses';
const LOG_HEADERS = ['Received at', 'Answer', 'Program ID', 'Program', 'Phase', 'Answered by', 'Role', 'Comment', 'Summary',
  'Changed from draft', 'Still open', 'BiT said no or commented', 'Open question answers', 'Draft version', 'Payload (JSON, may continue in next columns)'];

const WORK_NAME = 'Working copy';
const WORK_HEADERS = ['Key', 'Program ID', 'Program', 'Phase', 'Status', 'Last saved', 'Answered by', 'Role', 'Summary',
  'Changed from draft', 'Still open', 'BiT said no or commented', 'Payload (JSON, may continue in next columns)'];
const TRIAGE_ID = '_triage';

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    const body = JSON.parse(e.postData.contents);
    if (!body || body.secret !== SECRET) return json_({ok: false, error: 'forbidden'});
    const p = body.payload || {};
    lock.waitLock(20000);
    if (p.kind === 'confirmed' || p.kind === 'declined') {
      appendLog_(p);
      upsertWork_(key_(p), workRow_(p), p);
    } else if (p.kind === 'triage') {
      upsertWork_(TRIAGE_ID, triageRow_(p), p);
    } else if (p.kind === 'autosave' || p.kind === 'progress') {
      upsertWork_(key_(p), workRow_(p), p);
    } else {
      return json_({ok: false, error: 'bad_kind'});
    }
    return json_({ok: true});
  } catch (err) {
    return json_({ok: false, error: String(err).slice(0, 200)});
  } finally {
    try { lock.releaseLock(); } catch (x) {}
  }
}

/** Returns the current state of each program and phase (Working copy first, then the newest answer) and the quick checks. */
function doGet(e) {
  if (!e || !e.parameter || e.parameter.secret !== SECRET) return json_({ok: false, error: 'forbidden'});
  const latest = {};
  let triage = null;
  const take = function (p) {
    if (!p) return;
    if (p.kind === 'triage') { if (!triage || String(p.at) > String(triage.at)) triage = p; return; }
    if (!p.programId) return;
    const key = key_(p), prev = latest[key];
    if (!prev || String(p.at) > String(prev.at)) {
      latest[key] = {kind: p.kind, phase: phase_(p), at: p.at, confirmedBy: p.confirmedBy || '', role: p.role || '', profile: p.profile, meta: p.meta || null};
    }
  };
  readPayloads_(sheet_(WORK_NAME, WORK_HEADERS, rebuildWork_)).forEach(take);
  readPayloads_(sheet_(LOG_NAME, LOG_HEADERS, rebuildLog_)).forEach(take);
  return json_({ok: true, latest: latest, triage: triage});
}

/** One row per program and phase: the program's own ID for Intake & Review, "id:phase" for the other three. */
function phase_(p) { return p.phase && PHASE_NAMES[p.phase] ? p.phase : 'intake'; }
function key_(p) { return phase_(p) === 'intake' ? String(p.programId) : p.programId + ':' + phase_(p); }

function statusOf_(p) {
  const m = p.meta || {};
  if (p.kind === 'confirmed') return 'Confirmed';
  if (p.kind === 'declined') return 'Not yet (BiT said no)';
  if (m.wasConfirmed) return 'Changed since confirmed';
  if (m.wasDeclined) return 'Changed since BiT said no';
  return 'In progress';
}

function workRow_(p, savedAt) {
  const m = p.meta || {};
  return [safe_(key_(p)), safe_(p.programId), safe_(p.programName), PHASE_NAMES[phase_(p)], statusOf_(p), savedAt || new Date(),
    safe_(p.confirmedBy || m.confirmedBy || ''), safe_(p.role || m.role || ''), safe_(clip_(p.summary)),
    safe_(clip_((p.changes || []).join('\n'))), safe_(clip_((p.open || []).join('\n'))), safe_(clip_((p.comments || []).join('\n')))];
}

function triageRow_(p, savedAt) {
  const answered = [].concat(p.signups || [], p.dormant || []).filter(x => x && x.answer);
  const total = (p.signups || []).length + (p.dormant || []).length;
  return [TRIAGE_ID, '', 'Other forms and programs', '', 'Quick checks', savedAt || new Date(), '', '',
    safe_(clip_(answered.map(x => x.name + ': ' + x.answer).join('\n'))), '', safe_((total - answered.length) + ' not answered'), ''];
}

function logRow_(p, receivedAt) {
  return [receivedAt || new Date(), p.kind === 'declined' ? 'Not yet (BiT said no)' : p.kind === 'confirmed' ? 'Confirmed' : safe_(p.kind),
    safe_(p.programId), safe_(p.programName), PHASE_NAMES[phase_(p)], safe_(p.confirmedBy), safe_(p.role), safe_(clip_(p.note || '')),
    safe_(clip_(p.summary)), safe_(clip_((p.changes || []).join('\n'))), safe_(clip_((p.open || []).join('\n'))),
    safe_(clip_((p.comments || []).join('\n'))), safe_(clip_((p.answers || []).join('\n'))), safe_(p.draftVersion)];
}

function appendLog_(p) {
  sheet_(LOG_NAME, LOG_HEADERS, rebuildLog_).appendRow(logRow_(p).concat(chunks_(p)));
}

/** Writes the row for `key`, replacing the old one, or adds it at the bottom. */
function upsertWork_(key, cells, p) {
  const sh = sheet_(WORK_NAME, WORK_HEADERS, rebuildWork_);
  const row = cells.concat(chunks_(p));
  const last = sh.getLastRow();
  let at = 0;
  if (last > 1) {
    const ids = sh.getRange(2, 1, last - 1, 1).getValues();
    for (let i = 0; i < ids.length; i++) if (String(ids[i][0]) === String(key)) { at = i + 2; break; }
  }
  if (!at) { sh.appendRow(row); return; }
  const width = Math.max(sh.getLastColumn(), row.length);
  while (row.length < width) row.push('');
  sh.getRange(at, 1, 1, width).setValues([row]);
}

/** Each JSON piece starts with "~" so Sheets never reads a piece as a number or a formula. */
function chunks_(p) {
  const s = JSON.stringify(p), out = [];
  for (let i = 0; i < s.length; i += CHUNK) out.push('~' + s.slice(i, i + CHUNK));
  return out;
}

/** The JSON starts at the first cell beginning with "~" and runs to the end of the row. */
function payloadOf_(row) {
  const cells = row.map(String);
  const at = cells.findIndex(s => s.charAt(0) === '~');
  if (at < 0) return null;
  const raw = cells.slice(at).filter(Boolean).map(s => s.charAt(0) === '~' ? s.slice(1) : s).join('');
  try { return JSON.parse(raw); } catch (x) { return null; }
}

function readPayloads_(sh) {
  const values = sh.getDataRange().getValues(), out = [];
  for (let r = 1; r < values.length; r++) { const p = payloadOf_(values[r]); if (p) out.push(p); }
  return out;
}

/** Rebuilders for the one-time move to the new columns. `old` maps an old header to its value in that row. */
function rebuildWork_(p, old) {
  return p.kind === 'triage' ? triageRow_(p, old['Last saved']) : workRow_(p, old['Last saved']);
}
function rebuildLog_(p, old) { return logRow_(p, old['Received at']); }

function sheet_(name, headers, rebuild) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.appendRow(headers);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, headers.length).setFontWeight('bold');
    return sh;
  }
  ensureColumns_(sh, headers, rebuild);
  return sh;
}

/** If the header row is from an older version, rewrite every row into the new columns from its own JSON. */
function ensureColumns_(sh, headers, rebuild) {
  const w = Math.max(sh.getLastColumn(), headers.length), last = sh.getLastRow();
  if (!last) { sh.appendRow(headers); return; }
  const top = sh.getRange(1, 1, 1, w).getValues()[0].map(String);
  if (headers.every((h, i) => top[i] === h)) return;
  const rows = last > 1 ? sh.getRange(2, 1, last - 1, w).getValues() : [];
  const rebuilt = rows.map(r => {
    const p = payloadOf_(r);
    if (!p) return r;
    const old = {};
    top.forEach((h, i) => { if (h) old[h] = r[i]; });
    return rebuild(p, old).concat(chunks_(p));
  });
  const width = Math.max(w, headers.length, ...rebuilt.map(r => r.length));
  const pad = r => { r = r.slice(); while (r.length < width) r.push(''); return r; };
  sh.getRange(1, 1, 1, width).setValues([pad(headers)]);
  sh.getRange(1, 1, 1, headers.length).setFontWeight('bold');
  if (rebuilt.length) sh.getRange(2, 1, rebuilt.length, width).setValues(rebuilt.map(pad));
}

// Text that starts with = + - or @ would run as a formula; a leading apostrophe keeps it as plain text.
function safe_(s) { s = String(s == null ? '' : s); return /^[=+\-@]/.test(s) ? "'" + s : s; }
function clip_(s) { s = String(s || ''); return s.length > 45000 ? s.slice(0, 45000) + ' …' : s; }
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
