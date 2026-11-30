/**
 * BiT Intake & Review: the team sheet behind the Vercel page.
 *
 * Two tabs:
 *   Working copy : one row per program, overwritten every time the page autosaves. This is what the page loads.
 *   Responses    : one row per confirmation, never overwritten. The record of what BiT agreed to.
 *
 * Setup (once):
 * 1. Make a Google Sheet. Extensions > Apps Script. Paste this file over Code.gs.
 * 2. Set SECRET below to a long random string. Put the same value in Vercel as SHEET_SECRET.
 * 3. Deploy > New deployment > Web app. Execute as: Me. Who has access: Anyone.
 *    ("Anyone" is needed so Vercel's server can reach it; the SECRET is what keeps others out.)
 * 4. Copy the web app URL into Vercel as SHEET_WEBHOOK_URL.
 * If you change this code later, use Deploy > Manage deployments > Edit > New version, so the URL stays the same.
 */
const SECRET = 'REPLACE-WITH-A-LONG-RANDOM-STRING';
const CHUNK = 45000; // a cell holds at most 50,000 characters

const LOG_NAME = 'Responses';
const LOG_HEADERS = ['Received at', 'Kind', 'Program ID', 'Program', 'Confirmed by', 'Role', 'Summary',
  'Changed from draft', 'Still open', 'Answers', 'Draft version', 'Payload (JSON, may continue in next columns)'];
const LOG_PAYLOAD_COL = LOG_HEADERS.length; // 1-based column where the JSON starts

const WORK_NAME = 'Working copy';
const WORK_HEADERS = ['Program ID', 'Program', 'Status', 'Last saved', 'Confirmed by', 'Role', 'Summary',
  'Changed from draft', 'Still open', 'Payload (JSON, may continue in next columns)'];
const WORK_PAYLOAD_COL = WORK_HEADERS.length;
const TRIAGE_ID = '_triage';

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    const body = JSON.parse(e.postData.contents);
    if (!body || body.secret !== SECRET) return json_({ok: false, error: 'forbidden'});
    const p = body.payload || {};
    lock.waitLock(20000);
    if (p.kind === 'confirmed') {
      appendLog_(p);
      upsertWork_(p.programId, workRow_(p, 'Confirmed'), p);
    } else if (p.kind === 'triage') {
      const answered = [].concat(p.signups || [], p.dormant || []).filter(x => x && x.answer);
      const total = (p.signups || []).length + (p.dormant || []).length;
      upsertWork_(TRIAGE_ID, [TRIAGE_ID, 'Other forms and programs', 'Quick checks', new Date(), '', '',
        safe_(clip_(answered.map(x => x.name + ': ' + x.answer).join('\n'))), '', safe_((total - answered.length) + ' not answered')], p);
    } else if (p.kind === 'autosave' || p.kind === 'progress') {
      const m = p.meta || {};
      upsertWork_(p.programId, workRow_(p, m.wasConfirmed ? 'Changed since confirmed' : 'In progress'), p);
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

/** Returns the current state of each program (Working copy first, then the newest confirmation) and the quick checks. */
function doGet(e) {
  if (!e || !e.parameter || e.parameter.secret !== SECRET) return json_({ok: false, error: 'forbidden'});
  const latest = {};
  let triage = null;
  const take = function (p) {
    if (!p) return;
    if (p.kind === 'triage') { if (!triage || String(p.at) > String(triage.at)) triage = p; return; }
    if (!p.programId) return;
    const prev = latest[p.programId];
    if (!prev || String(p.at) > String(prev.at)) {
      latest[p.programId] = {kind: p.kind, at: p.at, confirmedBy: p.confirmedBy || '', role: p.role || '', profile: p.profile, meta: p.meta || null};
    }
  };
  readPayloads_(sheet_(WORK_NAME, WORK_HEADERS), WORK_PAYLOAD_COL).forEach(take);
  readPayloads_(sheet_(LOG_NAME, LOG_HEADERS), LOG_PAYLOAD_COL).forEach(take);
  return json_({ok: true, latest: latest, triage: triage});
}

function workRow_(p, status) {
  return [safe_(p.programId), safe_(p.programName), status, new Date(), safe_(p.confirmedBy || (p.meta && p.meta.confirmedBy) || ''),
    safe_(p.role || (p.meta && p.meta.role) || ''), safe_(clip_(p.summary)), safe_(clip_((p.changes || []).join('\n'))),
    safe_(clip_((p.open || []).join('\n')))];
}

function appendLog_(p) {
  const sh = sheet_(LOG_NAME, LOG_HEADERS);
  const row = [new Date(), safe_(p.kind), safe_(p.programId), safe_(p.programName), safe_(p.confirmedBy), safe_(p.role),
    safe_(clip_(p.summary)), safe_(clip_((p.changes || []).join('\n'))), safe_(clip_((p.open || []).join('\n'))),
    safe_(clip_((p.answers || []).join('\n'))), safe_(p.draftVersion)].concat(chunks_(p));
  sh.appendRow(row);
}

/** Writes the row for `key`, replacing the old one, or adds it at the bottom. */
function upsertWork_(key, cells, p) {
  const sh = sheet_(WORK_NAME, WORK_HEADERS);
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

function readPayloads_(sh, col) {
  const values = sh.getDataRange().getValues(), out = [];
  for (let r = 1; r < values.length; r++) {
    const raw = values[r].slice(col - 1).map(String).filter(Boolean).map(s => s.charAt(0) === '~' ? s.slice(1) : s).join('');
    if (!raw) continue;
    try { out.push(JSON.parse(raw)); } catch (x) {}
  }
  return out;
}

function sheet_(name, headers) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.appendRow(headers);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, headers.length).setFontWeight('bold');
  }
  return sh;
}
// Text that starts with = + - or @ would run as a formula; a leading apostrophe keeps it as plain text.
function safe_(s) { s = String(s == null ? '' : s); return /^[=+\-@]/.test(s) ? "'" + s : s; }
function clip_(s) { s = String(s || ''); return s.length > 45000 ? s.slice(0, 45000) + ' …' : s; }
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
