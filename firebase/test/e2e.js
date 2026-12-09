// End-to-end check of the Firebase build against the stand-in (firebase/test/server.js), with the old Vercel site
// (tools/dev-server.js) running beside it so the import has something to bring over.
//
//   node tools/build-firebase.js && node firebase/test/e2e.js
//
// Needs Playwright (npm i -D playwright, then npx playwright install chromium). Prints one line per check and exits
// non-zero if any failed.
'use strict';
const {chromium} = require('playwright');
const {spawn} = require('child_process');
const path = require('path'), fs = require('fs'), os = require('os');
const ROOT = path.join(__dirname, '..', '..');
const FB = 'http://localhost:5055', OLD = 'http://localhost:3100';
const SHEET_OK = 'AbcDefGhiJklMnoPqrStuVwxYz012345';

let fails = 0;
const ok = (cond, label, extra) => { if (!cond) fails++; console.log(`${cond ? 'ok  ' : 'FAIL'} ${label}${extra !== undefined ? '  ' + (typeof extra === 'string' ? extra : JSON.stringify(extra)) : ''}`); };
const j = async (u, body) => (await fetch(u, body ? {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)} : {})).json();
const dump = col => j(`${FB}/__test__/dump?col=${col}`);
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = await fn(); if (v) return v; await wait(150); } return null; };

function serve(args, ready) {
  const p = spawn(process.execPath, args, {cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe']});
  p.stderr.on('data', d => process.stderr.write('[' + path.basename(args[0]) + '] ' + d));
  return new Promise(r => p.stdout.on('data', d => { if (String(d).includes(ready)) r(p); }));
}

const SERVERS = [];
const stopAll = () => SERVERS.forEach(s => { try { s.kill(); } catch (e) {} });
(async () => {
  const servers = SERVERS;
  servers.push(await serve(['firebase/test/server.js', '5055'], 'stand-in'), await serve(['tools/dev-server.js', '3100'], 'dev server'));
  const b = await chromium.launch();
  const errs = [];
  const watch = (pg, n) => {
    pg.on('pageerror', e => errs.push(n + ' pageerror ' + e.message));
    pg.on('console', m => { if (m.type() === 'error' && !/fonts\.g|net::ERR|Failed to load resource/.test(m.text())) errs.push(n + ' console ' + m.text()); });
  };
  const newPage = async (n, opts) => { const c = await b.newContext(Object.assign({viewport: {width: 1360, height: 900}, acceptDownloads: true}, opts || {})); const pg = await c.newPage(); watch(pg, n); return pg; };
  const linkFor = async email => (await j(FB + '/__test__/mailbox.json')).find(m => m.to === email.toLowerCase()).link;
  async function signIn(pg, email, start) {
    await pg.goto(FB + (start || '/') + ((start || '/').includes('?') ? '&' : '?') + 'fake');
    await pg.waitForSelector('#email');
    await pg.fill('#email', email); await pg.click('#f button[type=submit]');
    await pg.waitForSelector('#again');
    await pg.goto(await linkFor(email));
  }
  const tokenOf = pg => pg.evaluate(() => JSON.parse(localStorage.getItem('fake:auth')).token);
  const rpc = (token, body) => j(FB + '/__test__/rpc', Object.assign({token}, body));

  await j(FB + '/__test__/reset', {});

  /* ------------------------------------------------------------ first sign-in, first admin */
  const chris = await newPage('chris');
  await signIn(chris, 'Chris@Example.org');
  await chris.waitForSelector('#claim');
  ok(/not on the list/i.test(await chris.textContent('h1')), 'empty list: signed in but not on the list');
  await chris.fill('#nm', 'Chris Jacob'); await chris.click('#claim button');
  await chris.waitForSelector('.intro h1');
  ok(/Hi Chris/.test(await chris.textContent('.intro h1')), 'first person becomes admin and lands on the home page');
  ok(/Admin/.test(await chris.textContent('#top')), 'top bar shows the admin link');
  const people = await dump('people');
  ok(people.length === 1 && people[0]._id === 'chris@example.org' && people[0].role === 'admin', 'people/chris@example.org is an admin (email lowercased)', people.map(p => p._id + ':' + p.role));

  const gabe = await newPage('gabe');
  await signIn(gabe, 'gabe@example.org');
  await gabe.waitForSelector('#claim');
  await gabe.fill('#nm', 'Gabe'); await gabe.click('#claim button');
  await gabe.waitForFunction(() => /already set the site up/.test(((document.querySelector('#msg') || {}).textContent || '')));
  ok(true, 'a second person can’t claim admin');

  /* ------------------------------------------------------------ before the drafts are loaded */
  await chris.goto(FB + '/checkin/');
  await chris.waitForSelector('#gateRetry');
  ok(/haven’t been loaded/.test(await chris.textContent('.gate')), 'check-in without drafts explains what to do', (await chris.textContent('.gate p:nth-of-type(2)')).slice(0, 80));
  await chris.goto(FB + '/setup/');
  await chris.waitForSelector('#gateRetry');
  ok(/haven’t been loaded/.test(await chris.textContent('.gate')), 'setup without drafts explains what to do');

  /* ------------------------------------------------------------ admin: drafts and people */
  await chris.goto(FB + '/admin/');
  await chris.waitForFunction(() => /Not loaded yet/.test(((document.querySelector('#dVer') || {}).textContent || '')));
  ok(/bit-intake@demo-bit/.test(await chris.textContent('#sa')), 'admin shows the service account to share the sheet with');
  await chris.click('#dLoad');
  await chris.waitForFunction(() => /^Loaded/.test(((document.querySelector('#dMsg') || {}).textContent || '')));
  await chris.waitForFunction(() => /Up to date/.test(((document.querySelector('#dVer') || {}).textContent || '')) && !/newer|Not loaded/.test(((document.querySelector('#dVer') || {}).textContent || '')));
  ok(true, 'drafts load and show as up to date');
  await chris.fill('#pName', 'Gabe Smith'); await chris.fill('#pEmail', 'Gabe@Example.org'); await chris.click('#pAdd button');
  await chris.waitForFunction(() => /Added Gabe/.test(((document.querySelector('#pMsg') || {}).textContent || '')));
  await chris.waitForFunction(() => document.querySelectorAll('#pBody tr[data-email]').length === 2);
  ok(true, 'admin adds Gabe as an editor');
  await chris.fill('#pName', 'Gabe'); await chris.fill('#pEmail', 'gabe@example.org'); await chris.click('#pAdd button');
  await chris.waitForFunction(() => /already on the list/.test(((document.querySelector('#pMsg') || {}).textContent || '')));
  ok(true, 'adding the same address twice is refused');
  ok(await chris.$eval('tr[data-email="chris@example.org"] [data-role]', e => e.disabled), 'you can’t change your own role');

  await gabe.goto(FB + '/');
  await gabe.waitForSelector('.intro h1');
  ok(/Hi Gabe/.test(await gabe.textContent('.intro h1')) && !/Admin/.test(await gabe.textContent('#top nav')), 'Gabe is in, as an editor, no admin link');
  await gabe.goto(FB + '/admin/'); await gabe.waitForSelector('main h2');
  ok(/Only admins/.test(await gabe.textContent('main h2')), 'an editor can’t open the admin page');

  /* ------------------------------------------------------------ the old site: some saved work to bring over */
  const old = await newPage('old');
  await old.goto(OLD + '/setup/#we-build'); await old.fill('#passcode', 'test-code'); await old.click('#gate button'); await old.waitForSelector('#form .rec');
  await old.waitForTimeout(1500);
  await old.click('[data-act="open-all"]');
  await old.fill('[data-bind="f|cohort:we-build-c5|capacity"]', '12'); await old.keyboard.press('Tab');
  await old.click('[data-act="yn"][data-k="program:we-build|name"][data-v="yes"]');
  await old.waitForTimeout(2000);
  await old.goto(OLD + '/checkin/#we-build'); await old.waitForSelector('.acc');
  await old.fill('#b-rhythm', 'twice a year'); await old.keyboard.press('Escape'); await old.waitForTimeout(1600);
  await old.click('[data-act="yn"][data-t="basic"][data-id="rhythm"][data-v="yes"]'); await old.waitForTimeout(1800);
  const oldRows = await j(OLD + '/mock-sheet/rows');
  ok((oldRows['Working copy'] || []).length > 1 && (oldRows['Cohort'] || []).length > 1, 'old site saved to its sheet', Object.keys(oldRows).length + ' tabs');

  /* ------------------------------------------------------------ import */
  await chris.goto(FB + '/admin/#import');
  await chris.fill('#iUrl', OLD); await chris.fill('#iCode', 'nope'); await chris.click('#iGo');
  await chris.waitForFunction(() => /didn’t accept/.test(((document.querySelector('#iMsg') || {}).textContent || '')));
  ok(true, 'import with a wrong passcode says so');
  await chris.fill('#iCode', 'test-code'); await chris.click('#iGo');
  await chris.waitForFunction(() => /^Done/.test(((document.querySelector('#iMsg') || {}).textContent || '')), null, {timeout: 20000});
  ok(true, 'import: ' + await chris.textContent('#iMsg'));
  const fin1 = (await dump('finals')).length;
  await chris.fill('#iCode', 'test-code'); await chris.click('#iGo');
  await chris.waitForSelector('#iYes');
  ok(/already holds saved work/.test(await chris.textContent('#iConfirm')), 'a second import asks before replacing');
  await chris.click('#iYes');
  await chris.waitForFunction(() => /replacing what was there/.test(((document.querySelector('#iMsg') || {}).textContent || '')), null, {timeout: 20000});
  ok((await dump('finals')).length === fin1, 'replacing doesn’t duplicate imported final answers', fin1);
  const ciDocs = await dump('checkin');
  ok(ciDocs.some(d => d._id === 'we-build' && /twice a year/.test(d.profile)), 'imported check-in save for W.E. Build has the old edit');
  const capRow = (await dump('setup')).find(r => r.tab === 'Cohort' && r.id === 'we-build-c5');
  ok(capRow && capRow.v[capRow.h.indexOf('Capacity')] === '12', 'imported setup row keeps the old value', capRow && capRow.h.join('|').slice(0, 60));

  /* ------------------------------------------------------------ the check-in: edits become change entries */
  const gci = await newPage('gabe-ci');
  // Gabe's second tab uses his sign-in (localStorage is per browser profile, so copy it over)
  const gTok = await gabe.evaluate(() => localStorage.getItem('fake:auth'));
  await gci.goto(FB + '/?fake'); await gci.evaluate(t => localStorage.setItem('fake:auth', t), gTok);
  await gci.goto(FB + '/checkin/#we-build'); await gci.waitForSelector('.acc');
  ok(await gci.inputValue('#b-rhythm') === 'twice a year', 'check-in opens on the imported save');

  await chris.goto(FB + '/checkin/#we-build'); await chris.waitForSelector('.acc');
  await chris.fill('#b-rhythm', 'three times a year'); await chris.keyboard.press('Escape'); await chris.waitForTimeout(1600);
  ok(/Saved/.test(await chris.textContent('#save')), 'check-in save label', await chris.textContent('#save'));
  await chris.evaluate(() => BIT.flushChanges());
  let ch = await dump('changes');
  const ciCh = ch.filter(c => c.app === 'checkin');
  ok(ciCh.length === 1 && ciCh[0].from === 'twice a year' && ciCh[0].to === 'three times a year' && ciCh[0].by === 'Chris Jacob' && ciCh[0].programName,
    'first edit after the import logs just that edit', ciCh.map(c => `${c.what}: ${c.from} → ${c.to}`));
  const notice = await until(() => gci.evaluate(() => { const n = [...document.querySelectorAll('[role=status]')].find(x => /saved changes/.test(x.textContent)); return n && n.textContent; }));
  ok(!!notice && /Chris Jacob saved changes to W\.E\. Build/.test(notice), 'Gabe’s open check-in says Chris saved changes', notice);

  // typing more into the same field within the hold time is one entry, not several
  await chris.fill('#b-rhythm', 'three times a year, maybe four'); await chris.keyboard.press('Escape'); await chris.waitForTimeout(1300);
  await chris.fill('#b-rhythm', 'four times a year'); await chris.keyboard.press('Escape'); await chris.waitForTimeout(1300);
  await chris.click('[data-act="yn"][data-t="basic"][data-id="rhythm"][data-v="no"]'); await chris.waitForTimeout(1500);
  await chris.evaluate(() => BIT.flushChanges());
  ch = (await dump('changes')).filter(c => c.app === 'checkin').sort((a, b) => a.at.localeCompare(b.at));
  ok(ch.length === 3 && ch[1].from === 'three times a year' && ch[1].to === 'four times a year' && ch[2].kind === 'answer' && ch[2].to === 'No',
    'quick edits to one field coalesce; BiT’s answer is its own entry', ch.map(c => `${c.kind} ${c.what}: ${c.from} → ${c.to}`));

  /* ------------------------------------------------------------ program setup */
  await chris.goto(FB + '/setup/#we-build'); await chris.waitForSelector('#form .rec');
  await chris.waitForTimeout(1800);
  await chris.click('[data-act="open-all"]');
  ok(await chris.inputValue('[data-bind="f|cohort:we-build-c5|capacity"]') === '12', 'setup opens on the imported rows');
  await chris.fill('[data-bind="f|cohort:we-build-c5|capacity"]', '15'); await chris.keyboard.press('Tab');
  await chris.waitForTimeout(1800);
  await chris.click('[data-act="yn"][data-k="cohort:we-build-c5|capacity"][data-v="no"]').catch(() => {});
  await chris.waitForTimeout(1800);
  await chris.evaluate(() => BIT.flushChanges());
  const suCh = (await dump('changes')).filter(c => c.app === 'setup');
  const cap = suCh.find(c => /capacity/i.test(c.what) && c.kind === 'edit');
  ok(cap && cap.from === '12' && cap.to === '15', 'setup edit logged with a readable label', suCh.map(c => `${c.kind} ${c.what}: ${c.from} → ${c.to}`).slice(0, 6));
  ok(!suCh.some(c => c.kind === 'add' || c.kind === 'remove'), 'opening setup on imported rows adds or removes nothing');
  const st = (await dump('setup_status')).find(s => s._id === 'we-build');
  ok(st && JSON.parse(st.json).values && JSON.parse(st.json).values.length > 10, 'setup keeps a status for the report', st && Object.keys(JSON.parse(st.json)));

  /* ------------------------------------------------------------ What changed */
  await gabe.goto(FB + '/changes/'); await gabe.waitForSelector('.ch');
  const counts = await gabe.textContent('#counts');
  ok(/changes? by 2 people|changes? by 1 person/.test(counts), 'What changed counts', counts);
  await gabe.selectOption('#fProg', 'we-build'); await gabe.waitForTimeout(100);
  const shown = await gabe.$$eval('.ch .what', e => e.map(x => x.textContent));
  ok(shown.length >= 4 && shown.some(t => /capacity/i.test(t)), 'filter to W.E. Build', shown.length);
  ok(/program=we-build/.test(gabe.url()), 'filters are kept in the address', gabe.url());
  await gabe.selectOption('#fKind', 'answer'); await gabe.waitForTimeout(100);
  ok((await gabe.$$eval('.ch .items li', e => e.length)) >= 1 && (await gabe.$$eval('.ch .chip.k-answer', e => e.length)) === (await gabe.$$eval('.ch .items li', e => e.length)), 'filter to BiT’s answers');
  await gabe.click('#clear'); await gabe.click('.seg button[data-g="program"]'); await gabe.waitForTimeout(100);
  ok((await gabe.$$eval('.grp h3', e => e.map(x => x.textContent))).includes('W.E. Build'), 'group by program');
  const diffs = await gabe.$$eval('.ch .diff', l => l.map(e => e.querySelector('.was').textContent + ' → ' + e.querySelector('.now').textContent));
  ok(diffs.includes('12 → 15') && diffs.includes('(no answer) → No'), 'entries show was and now', diffs.slice(0, 4));
  const bursts = await gabe.$$eval('.ch', l => l.map(e => e.querySelectorAll('.items li').length));
  ok(bursts.some(n => n > 1), 'one person’s edits to one program fold into one block', bursts);
  const link = await gabe.$eval('.ch a.go', e => e.getAttribute('href'));
  ok(/^\/(checkin|setup)\/#we-build/.test(link), 'each entry links back to the program', link);

  /* ------------------------------------------------------------ home */
  await gabe.goto(FB + '/'); await gabe.waitForSelector('#feed .ch');
  ok(/Last change: Chris Jacob/.test(await gabe.textContent('#last-setup')), 'home cards show the last change', await gabe.textContent('#last-setup'));
  ok(/No Google Sheet connected/.test(await gabe.textContent('#sheet')), 'home says no sheet yet');

  /* ------------------------------------------------------------ the report sheet */
  await chris.goto(FB + '/admin/#export'); await chris.waitForSelector('#eForm');
  await chris.fill('#eSheet', 'not a link'); await chris.click('#eForm button');
  await chris.waitForFunction(() => /doesn’t look like a Google Sheet/.test(((document.querySelector('#eMsg') || {}).textContent || '')));
  await chris.fill('#eSheet', 'https://docs.google.com/spreadsheets/d/private000000000000000000000/edit'); await chris.click('#eForm button');
  await chris.waitForFunction(() => /^Saved/.test(((document.querySelector('#eMsg') || {}).textContent || '')), null, {timeout: 5000}).catch(async () => console.log('eMsg:', await chris.textContent('#eMsg'), errs));
  await chris.waitForFunction(() => !(document.querySelector('#eNow') || {disabled: true}).disabled);
  await chris.click('#eNow');
  await chris.waitForFunction(() => /isn’t shared with the app/.test(((document.querySelector('#eMsg') || {}).textContent || '')), null, {timeout: 8000}).catch(async () => console.log('eMsg:', await chris.textContent('#eMsg')));
  ok(/bit-intake@demo-bit/.test(await chris.textContent('#eMsg')), 'unshared sheet: says who to share it with');
  await chris.fill('#eSheet', `https://docs.google.com/spreadsheets/d/${SHEET_OK}/edit#gid=0`); await chris.click('#eForm button');
  await chris.waitForFunction(() => /^Saved/.test(((document.querySelector('#eMsg') || {}).textContent || '')));
  await chris.waitForTimeout(400);
  await chris.click('#eNow');
  await chris.waitForFunction(() => /^Done/.test(((document.querySelector('#eMsg') || {}).textContent || '')));
  const sh = await j(`${FB}/__test__/sheet?id=${SHEET_OK}`);
  ok(sh.tabs.map(t => t.title).join(',') === 'Summary,What changed,Nos and comments,Still open,Setup values,Sheet1', 'sheet tabs, in order, the team’s own tab left alone', sh.tabs.map(t => t.title));
  ok(sh.values.Sheet1[0][0] === 'something the team typed', 'other tabs untouched');
  const sum = sh.values.Summary, wc = sh.values['What changed'];
  ok(sum.length > 10 && sum.some(r => r[0] === 'W.E. Build'), 'Summary has a row per program', sum.length - 1);
  ok(wc.some(r => r.includes('four times a year')) && wc.some(r => r.includes('15')), 'What changed tab has the edits', wc.length - 1);
  ok(sh.values['Setup values'].length > 50, 'Setup values tab', sh.values['Setup values'].length - 1);
  const cfg = (await dump('config')).find(c => c._id === 'export');
  ok(cfg.lastExportAt && cfg.url === `https://docs.google.com/spreadsheets/d/${SHEET_OK}/edit` && !cfg.lastError, 'export status saved', cfg.url);

  // every 15 minutes: only when something changed
  await j(FB + '/__test__/run', {name: 'exportScheduled'});
  const cfg2 = (await dump('config')).find(c => c._id === 'export');
  ok(cfg2.lastExportAt === cfg.lastExportAt, 'scheduled export skips when nothing changed');
  await chris.goto(FB + '/checkin/#we-build'); await chris.waitForSelector('.acc');
  await chris.fill('#b-rhythm', 'monthly'); await chris.keyboard.press('Escape'); await chris.waitForTimeout(1600);
  await chris.evaluate(() => BIT.flushChanges());
  await j(FB + '/__test__/run', {name: 'exportScheduled'});
  const cfg3 = (await dump('config')).find(c => c._id === 'export');
  ok(cfg3.lastExportAt > cfg.lastExportAt && cfg3.lastExportBy === 'every 15 minutes', 'scheduled export runs after a change');

  /* ------------------------------------------------------------ download */
  await gabe.goto(FB + '/'); await gabe.waitForSelector('#dl');
  ok(/Open the Google Sheet/.test(await gabe.textContent('#sheet')), 'home links to the sheet once there is one');
  const [dl] = await Promise.all([gabe.waitForEvent('download'), gabe.click('#dl')]);
  const xfile = path.join(os.tmpdir(), 'bit-report-test.xlsx'); await dl.saveAs(xfile);
  ok(/BiT Intake & Review report \d{4}-\d{2}-\d{2}\.xlsx/.test(dl.suggestedFilename()) && fs.statSync(xfile).size > 5000, 'Excel download', dl.suggestedFilename() + ' ' + fs.statSync(xfile).size + ' bytes');
  console.log('     (xlsx saved at ' + xfile + ')');

  /* ------------------------------------------------------------ the rules */
  const gt = await tokenOf(gabe), ct = await tokenOf(chris);
  const denied = r => r.error && r.error.code === 'permission-denied';
  ok(denied(await rpc(gt, {op: 'commit', writes: [{op: 'set', path: 'people/eve@example.org', data: {name: 'Eve', role: 'admin'}}]})), 'rules: an editor can’t add people');
  ok(denied(await rpc(gt, {op: 'commit', writes: [{op: 'set', path: 'drafts/checkin', data: {json: '{}', byEmail: 'gabe@example.org'}}]})), 'rules: nobody writes drafts from the browser');
  ok(denied(await rpc(ct, {op: 'commit', writes: [{op: 'set', path: 'drafts/checkin', data: {json: '{}', byEmail: 'chris@example.org'}}]})), 'rules: not even an admin');
  ok(denied(await rpc(gt, {op: 'commit', writes: [{op: 'set', path: 'changes/fake1', data: {what: 'x', byEmail: 'chris@example.org'}}]})), 'rules: a change can’t be signed as someone else');
  const someChange = (await dump('changes'))[0];
  ok(denied(await rpc(gt, {op: 'commit', writes: [{op: 'set', path: 'changes/' + someChange._id, data: Object.assign({}, someChange, {_id: undefined, what: 'edited', byEmail: 'gabe@example.org'})}]})), 'rules: the change log can’t be edited');
  ok(denied(await rpc(gt, {op: 'commit', writes: [{op: 'delete', path: 'changes/' + someChange._id}]})), 'rules: or deleted');
  ok(denied(await rpc(gt, {op: 'commit', writes: [{op: 'delete', path: 'checkin/we-build'}]})), 'rules: check-in saves can’t be deleted');
  ok(denied(await rpc(gt, {op: 'commit', writes: [{op: 'set', path: 'config/export', data: {sheet: 'x'}}]})), 'rules: an editor can’t change the report sheet');
  const eve = await newPage('eve');
  await signIn(eve, 'eve@example.org'); await eve.waitForSelector('#claim');
  const et = await tokenOf(eve);
  ok(denied(await rpc(et, {op: 'list', col: 'checkin'})) && denied(await rpc(et, {op: 'get', path: 'drafts/checkin'})), 'rules: signed in but not on the list reads nothing');
  ok(!denied(await rpc(et, {op: 'get', path: 'people/eve@example.org'})), 'rules: …except whether they are on the list');
  const callE = await rpc(et, {op: 'call', name: 'exportSheet'});
  ok(callE.error && callE.error.code === 'permission-denied', 'functions: not on the list can’t export');
  const callG = await rpc(gt, {op: 'call', name: 'importOld', data: {url: OLD, passcode: 'test-code'}});
  ok(callG.error && callG.error.code === 'permission-denied', 'functions: an editor can’t import');
  ok(denied(await rpc(null, {op: 'list', col: 'changes'})), 'rules: signed out reads nothing');

  /* ------------------------------------------------------------ signing in: other paths */
  const out = await newPage('out');
  await out.goto(FB + '/changes/?program=we-build&fake');
  await out.waitForURL(/\/\?next=/);
  ok(/next=%2Fchanges%2F%3Fprogram%3Dwe-build/.test(out.url()), 'signed out: sent to sign in, keeping where you were going', out.url());
  await out.fill('#email', 'gabe@example.org'); await out.click('#f button[type=submit]'); await out.waitForSelector('#again');
  await out.goto(await linkFor('gabe@example.org'));
  await out.waitForURL(/\/changes\/\?program=we-build/);
  await out.waitForSelector('.ch');
  ok(await out.inputValue('#fProg') === 'we-build', 'after the link: back on What changed, filtered');
  // the link opened in a different browser
  const ask = await newPage('ask'); await ask.goto(FB + '/?fake'); await ask.fill('#email', 'gabe@example.org'); await ask.click('#f button[type=submit]'); await ask.waitForSelector('#again');
  const other = await newPage('other'); await other.goto(await linkFor('gabe@example.org'));
  await other.waitForSelector('#f'); ok(/Confirm your email/.test(await other.textContent('h1')), 'link opened elsewhere asks for the email');
  await other.fill('#email', 'chris@example.org'); await other.click('#f button[type=submit]');
  await other.waitForFunction(() => /isn’t the address/.test(((document.querySelector('#msg') || {}).textContent || '')));
  ok(true, 'the wrong address is refused');
  await other.fill('#email', 'gabe@example.org'); await other.click('#f button[type=submit]');
  await other.waitForSelector('.intro h1'); ok(/Hi Gabe/.test(await other.textContent('.intro h1')), 'the right one signs in');
  const used = await newPage('used'); await used.goto(await linkFor('gabe@example.org')); await used.waitForSelector('#f');
  // the same browser profile has no saved email, so it asks; the code was already used
  await used.fill('#email', 'gabe@example.org'); await used.click('#f button[type=submit]');
  await used.waitForFunction(() => /expired or was already used/.test(((document.querySelector('#msg') || {}).textContent || '')));
  ok(true, 'a used link says so');
  // sign out
  await gabe.goto(FB + '/'); await gabe.waitForSelector('[data-signout]'); await gabe.click('[data-signout]');
  await gabe.waitForSelector('#email'); ok(true, 'sign out goes back to sign in');

  /* ------------------------------------------------------------ phone width */
  const ph = await newPage('phone', {viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true});
  await ph.goto(FB + '/?fake'); await ph.evaluate(t => localStorage.setItem('fake:auth', t), await chris.evaluate(() => localStorage.getItem('fake:auth')));
  for (const p of ['/', '/changes/', '/admin/']) {
    await ph.goto(FB + p); await ph.waitForTimeout(1200);
    const sw = await ph.evaluate(() => document.documentElement.scrollWidth);
    ok(sw <= 390, `phone: ${p} fits`, sw);
    await ph.screenshot({path: path.join(os.tmpdir(), 'fb-phone' + p.replace(/\//g, '_') + '.png'), fullPage: true});
  }
  for (const [p, n] of [['/', 'home'], ['/changes/', 'changes'], ['/admin/', 'admin']]) { await chris.goto(FB + p); await chris.waitForTimeout(1200); await chris.screenshot({path: path.join(os.tmpdir(), 'fb-desk-' + n + '.png'), fullPage: true}); }
  const dk = await newPage('dark', {colorScheme: 'dark'}); await dk.goto(FB + '/?fake'); await dk.evaluate(t => localStorage.setItem('fake:auth', t), await chris.evaluate(() => localStorage.getItem('fake:auth')));
  await dk.goto(FB + '/changes/'); await dk.waitForSelector('.ch'); await dk.screenshot({path: path.join(os.tmpdir(), 'fb-dark-changes.png')});

  ok(!errs.length, 'no page errors', errs.slice(0, 8));
  await b.close();
  servers.forEach(s => s.kill());
  console.log(fails ? `\n${fails} failed` : '\nall passed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); stopAll(); process.exit(2); });
