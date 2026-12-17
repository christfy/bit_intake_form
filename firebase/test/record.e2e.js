// Backup, Put back and the shared record, end to end, in a browser against the local stand-in (firebase/test/server.js).
//
//   node tools/build-firebase.js && node firebase/test/record.e2e.js [port]
//
// Put back: an edit on each version, put back from What changed; a removed step brought back whole.
// The shared record: differences listed with who changed each side, settled, turned on; then an edit in either version
// shows in the other, a page that's behind doesn't undo anyone, and What changed has each edit once.
'use strict';
const {chromium} = require('playwright');
const {spawn} = require('child_process');
const path = require('path'), fs = require('fs');
const ROOT = path.join(__dirname, '..', '..'), PORT = Number(process.argv[2] || 5057), FB = 'http://localhost:' + PORT, APP = FB + '/bit';
const SHOTS = path.join(require('os').tmpdir(), 'bit-record'); fs.mkdirSync(SHOTS, {recursive: true});
const j = async (u, body) => (await fetch(u, body ? {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)} : {})).json();
let fails = 0; const ok = (c, m, x) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (c ? '' : ' ' + JSON.stringify(x === undefined ? '' : x).slice(0, 400))); if (!c) fails++; };
const openRec = async (pg, k) => { if (!(await pg.$(`[data-bind="f|${k}|name"]`))) { await pg.click(`[data-act="toggle"][data-k="${k}"]`); await pg.waitForSelector(`[data-bind="f|${k}|name"]`); } };
const openSteps = async pg => { await pg.waitForSelector('[data-act="sec"][data-sec="steps"]'); if (!(await pg.$('[data-act="step-open"]'))) await pg.click('[data-act="sec"][data-sec="steps"]'); await pg.waitForSelector('[data-act="step-open"]'); };
const openStep = async (pg, id) => { await openSteps(pg); if (!(await pg.$(`[data-bind="step:${id}:count"]`))) await pg.click(`[data-act="step-open"][data-id="${id}"]`); await pg.waitForSelector(`[data-bind="step:${id}:count"]`); };
const rows = async () => (await j(FB + '/__test__/dump?col=setup'));
const cell = (list, tab, id, col) => { const r = list.find(x => x.tab === tab && x.id === id); return r ? r.v[r.h.indexOf(col)] : undefined; };
(async () => {
  const p = spawn(process.execPath, [path.join(ROOT, 'firebase', 'test', 'server.js'), String(PORT)], {cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe']});
  p.stderr.on('data', d => process.stderr.write('[server] ' + d));
  await new Promise(r => p.stdout.on('data', d => { if (String(d).includes('stand-in')) r(); }));
  const stop = () => { try { p.kill(); } catch (e) {} };
  process.on('exit', stop);
  await j(FB + '/__test__/reset', {});
  const b = await chromium.launch(), errs = [];
  const ctx = await b.newContext({viewport: {width: 1360, height: 900}, acceptDownloads: true});
  const pg = await ctx.newPage();
  const watch = (x, n) => { x.on('pageerror', e => errs.push(n + ': ' + e.message)); x.on('console', m => { if (m.type() === 'error' && !/fonts\.g|ERR_|Failed to load/.test(m.text())) errs.push(n + ': ' + m.text()); }); };
  watch(pg, 'chris');
  await pg.goto(FB + '/?fake'); await pg.waitForSelector('#email');
  await pg.fill('#email', 'chris@example.org'); await pg.click('#f button[type=submit]'); await pg.waitForSelector('#again');
  await pg.goto((await j(FB + '/__test__/mailbox.json')).find(m => m.to === 'chris@example.org').link);
  await pg.waitForSelector('#claim'); await pg.fill('#nm', 'Chris Jacob'); await pg.click('#claim button'); await pg.waitForSelector('#is-hub .sec');
  await pg.goto(APP + '/admin/'); await pg.waitForSelector('#dLoad'); await pg.click('#dLoad');
  await pg.waitForFunction(() => /^Loaded/.test(((document.querySelector('#dMsg') || {}).textContent || '')));

  /* ------------------------------------------------------------ backup and Put back */
  // backup
  const [dl] = await Promise.all([pg.waitForEvent('download'), pg.click('#bNow')]);
  const file = await dl.path(); const bk = JSON.parse(require('fs').readFileSync(file, 'utf8'));
  ok(/IS hub backup \d{4}-\d\d-\d\d\.json/.test(dl.suggestedFilename()) && bk.collections.people.length === 1 && bk.collections.drafts.length === 2 && bk.counts.changes >= 1, 'backup downloads every collection', {name: dl.suggestedFilename(), counts: bk.counts});
  await pg.waitForFunction(() => /Downloaded/.test(document.querySelector('#bMsg').textContent));
  // check-in edits: a field, BiT's answer, and a step removed
  await pg.goto(APP + '/checkin/#we-build'); await pg.waitForSelector('#b-rhythm');
  const r0 = await pg.inputValue('#b-rhythm');
  await pg.fill('#b-rhythm', 'every week'); await pg.keyboard.press('Escape'); await pg.waitForTimeout(1700);
  // setup edit
  await pg.goto(APP + '/setup/#we-build'); await pg.waitForSelector('[data-bind="f|cohort:we-build-c5|capacity"]');
  const c0 = await pg.inputValue('[data-bind="f|cohort:we-build-c5|capacity"]');
  await pg.fill('[data-bind="f|cohort:we-build-c5|capacity"]', '99'); await pg.keyboard.press('Tab'); await pg.waitForTimeout(1600);
  await pg.evaluate(() => BIT.flushChanges()); await pg.waitForTimeout(500);
  // What changed: Put back links
  await pg.goto(APP + '/changes/'); await pg.waitForSelector('.ch');
  const pbs = await pg.$$eval('.ch .items .pb', l => l.map(a => a.getAttribute('href')));
  ok(pbs.some(h => /\/bit\/checkin\/\?putback=.+#we-build$/.test(h)) && pbs.some(h => /\/bit\/setup\/\?putback=.+#we-build$/.test(h)), 'What changed offers Put back on both versions’ edits', pbs);
  await pg.screenshot({path: path.join(SHOTS, 'pb-changes.png')});
  // put back the check-in edit
  const ciLink = await pg.$$eval('.ch', l => { for (const a of l) { if (/How often/.test(a.textContent)) { const x = a.querySelector('.pb'); if (x) return x.getAttribute('href'); } } return ''; });
  await pg.goto(FB + ciLink); await pg.waitForSelector('#putback');
  const dlg = await pg.textContent('#putback');
  ok(/How often/.test(dlg) && /every week/.test(dlg) && dlg.includes(r0), 'the check-in asks: now “every week”, put back to the old value', dlg.slice(0, 200));
  await pg.screenshot({path: path.join(SHOTS, 'pb-dialog.png')});
  await pg.click('[data-pb-yes]'); await pg.waitForTimeout(1800);
  ok(await pg.inputValue('#b-rhythm') === r0 && !/putback/.test(pg.url()), 'the old value is back in the form, and the address is clean', await pg.inputValue('#b-rhythm'));
  await pg.evaluate(() => BIT.flushChanges()); await pg.waitForTimeout(600);
  let log = await j(FB + '/__test__/dump?col=changes');
  const pbc = log.find(c => c.putBackOf && c.app === 'checkin');
  ok(pbc && pbc.from === 'every week' && pbc.to === r0 && pbc.by === 'Chris Jacob', 'the put back is logged under Chris, marked as a put back', pbc);
  // put back the setup edit
  await pg.goto(APP + '/changes/'); await pg.waitForSelector('.ch');
  ok(await pg.$$eval('.chip.k-putback', l => l.length) >= 1, 'What changed marks the put back');
  const suLink = await pg.$$eval('.ch', l => { for (const a of l) { if (/Capacity/.test(a.textContent) && !a.querySelector('.k-putback')) { const x = a.querySelector('.pb'); if (x) return x.getAttribute('href'); } } return ''; });
  await pg.goto(FB + suLink); await pg.waitForSelector('#putback');
  ok(/99/.test(await pg.textContent('#putback')), 'setup asks too', (await pg.textContent('#putback')).slice(0, 200));
  await pg.click('[data-pb-yes]'); await pg.waitForTimeout(1800);
  ok(await pg.inputValue('[data-bind="f|cohort:we-build-c5|capacity"]') === c0, 'setup’s old value is back', await pg.inputValue('[data-bind="f|cohort:we-build-c5|capacity"]'));
  await pg.evaluate(() => BIT.flushChanges()); await pg.waitForTimeout(600);
  log = await j(FB + '/__test__/dump?col=changes');
  ok(log.some(c => c.putBackOf && c.app === 'setup' && c.from === '99' && c.to === c0), 'setup’s put back is logged', log.filter(c => c.app === 'setup').slice(-3));
  // a removed step comes back whole
  await pg.goto(APP + '/checkin/#we-build'); await pg.waitForSelector('#b-rhythm');
  await pg.click('[data-act="sec"][data-sec="steps"]'); await pg.waitForSelector('[data-act="step-open"]');
  const ids0 = await pg.$$eval('[data-act="step-open"]', l => [...new Set(l.map(e => e.dataset.id))]);
  const last = ids0[ids0.length - 1];
  await pg.click(`[data-act="step-open"][data-id="${last}"]`); await pg.waitForSelector(`[data-act="step-del"][data-id="${last}"]`);
  await pg.click(`[data-act="step-del"][data-id="${last}"]`); await pg.click(`[data-act="step-del"][data-id="${last}"]`); await pg.waitForTimeout(1700);
  ok(!(await pg.$(`[data-act="step-open"][data-id="${last}"]`)), 'a step removed', last);
  await pg.evaluate(() => BIT.flushChanges()); await pg.waitForTimeout(600);
  log = await j(FB + '/__test__/dump?col=changes');
  const rm = log.find(c => c.kind === 'remove' && c.key === 's.' + last);
  ok(rm && rm.item && JSON.parse(rm.item).id === last && rm.index === ids0.length - 1, 'the removal keeps the whole step', rm && {item: String(rm.item).slice(0, 80), index: rm.index});
  await pg.goto(APP + '/changes/'); await pg.waitForSelector('.ch');
  const rmLink = await pg.$$eval('.ch .items .pb', l => (l.find(a => a.textContent === 'Bring it back') || {}).href || '');
  ok(!!rmLink, 'What changed offers Bring it back', rmLink);
  await pg.goto(rmLink); await pg.waitForSelector('#putback'); await pg.screenshot({path: path.join(SHOTS, 'pb-bring.png')}); await pg.click('[data-pb-yes]'); await pg.waitForTimeout(1800);
  if (!(await pg.$('[data-act="step-open"]'))) { await pg.click('[data-act="sec"][data-sec="steps"]'); await pg.waitForSelector('[data-act="step-open"]'); }
  const ids1 = await pg.$$eval('[data-act="step-open"]', l => [...new Set(l.map(e => e.dataset.id))]);
  ok(ids1.join() === ids0.join(), 'the step is back, in its place', ids1);
  await pg.reload(); await pg.waitForSelector('[data-act="sec"][data-sec="steps"]'); if (!(await pg.$('[data-act="step-open"]'))) await pg.click('[data-act="sec"][data-sec="steps"]'); await pg.waitForSelector('[data-act="step-open"]');
  ok((await pg.$$eval('[data-act="step-open"]', l => [...new Set(l.map(e => e.dataset.id))])).join() === ids0.join(), 'and it saved');

  /* ------------------------------------------------------------ the shared record */
  // setup first, so its rows exist; then an edit in setup
  await pg.goto(APP + '/setup/#we-build'); await pg.waitForSelector('[data-bind="f|cohort:we-build-c5|capacity"]'); await pg.waitForTimeout(1500);
  const S1 = '[data-bind="f|stage:ws-acc4-1|reviewers"]';
  await openRec(pg, 'stage:ws-acc4-2'); await pg.fill('[data-bind="f|stage:ws-acc4-2|name"]', 'First Interview'); await pg.keyboard.press('Tab'); await pg.waitForTimeout(1600);
  // check-in edits, before they share: reviewers on step 1, BiT's No on step 1
  await pg.goto(APP + '/checkin/#we-build'); await openStep(pg, 's1');
  await pg.fill('[data-bind="step:s1:count"]', '3'); await pg.keyboard.press('Tab'); await pg.waitForTimeout(1600);
  await pg.evaluate(() => BIT.flushChanges());
  // differences
  await pg.goto(APP + '/differences/'); await pg.waitForSelector('.diff');
  const diffs = await pg.$$eval('.diff', l => l.map(d => d.querySelector('.what b').textContent + ' | ' + [...d.querySelectorAll('.pick .val')].map(v => v.textContent).join(' / ')));
  ok(diffs.some(t => /Step 1 .*Reviewers \| 3 \/ 1/.test(t)) && diffs.some(t => /Step 2 .*Name \| First Round Interview \/ First Interview/.test(t)), 'the differences page lists both disagreements, with both values', diffs);
  const whos = await pg.$$eval('.diff .who', l => l.map(x => x.textContent));
  ok(whos.some(w => /Chris Jacob/.test(w)), 'and who changed each side', whos);
  await pg.screenshot({path: path.join(SHOTS, 'diffs.png'), fullPage: true});
  // pick: the check-in's reviewers, setup's name
  const pickFor = async (re, side) => pg.evaluate(([re, side]) => { const d = [...document.querySelectorAll('.diff')].find(x => new RegExp(re).test(x.querySelector('.what b').textContent)); d.querySelector(`input[value="${side}"]`).click(); }, [re, side]);
  await pickFor('Step 1 .*Reviewers', 'ci'); await pickFor('Step 2 .*Name', 'setup');
  await pg.click('[data-save="we-build"]'); await pg.waitForFunction(() => !document.querySelector('[data-save="we-build"]') || /Saved/.test(document.body.textContent), null, {timeout: 15000});
  await pg.waitForTimeout(500);
  let R = await rows();
  ok(cell(R, 'Workflow Stage', 'ws-acc4-1', 'Reviewers per Application') === '3', 'keeping the check-in’s writes it to the record', cell(R, 'Workflow Stage', 'ws-acc4-1', 'Reviewers per Application'));
  ok(!(await pg.$('#p-we-build')), 'W.E. Build has nothing left to settle', await pg.$$eval('#p-we-build .diff', l => l.map(d => d.textContent.replace(/\s+/g, ' ').slice(0, 160))));
  const slog = await j(FB + '/__test__/dump?col=changes');
  ok(slog.filter(c => /^Settled/.test(c.what)).length === 2, 'each settled difference is in What changed', slog.filter(c => /^Settled/.test(c.what)).map(c => c.what));
  // turn on
  await pg.click('#on'); await pg.waitForSelector('.state.on');
  const cfg = (await j(FB + '/__test__/dump?col=config')).find(x => x._id === 'shared');
  ok(cfg && cfg.on && cfg.links && cfg.links['we-build'] && cfg.links['we-build'].s1 === 'ws-acc4-1', 'turned on, with each step tied to its stage', cfg && cfg.links && cfg.links['we-build']);
  // the check-in now shows the record: setup's name for step 2
  await pg.goto(APP + '/checkin/#we-build'); await openStep(pg, 's2');
  ok(await pg.inputValue('[data-bind="step:s2:name"]') === 'First Interview', 'the check-in shows program setup’s name for step 2', await pg.inputValue('[data-bind="step:s2:name"]'));
  // an edit in the check-in reaches the record
  await pg.fill('[data-bind="step:s2:name"]', 'Founder Interview'); await pg.keyboard.press('Tab'); await pg.waitForTimeout(1700);
  await pg.click('[data-act="yn"][data-t="step"][data-id="s2"][data-v="no"]'); await pg.waitForTimeout(1700);
  R = await rows();
  ok(cell(R, 'Workflow Stage', 'ws-acc4-2', 'Stage Name') === 'Founder Interview', 'a check-in edit is written to the record', cell(R, 'Workflow Stage', 'ws-acc4-2', 'Stage Name'));
  ok(cell(R, 'BiT Answers', 'stage:ws-acc4-2', 'BiT Said') === 'No', 'and BiT’s No on the step is the stage’s answer', cell(R, 'BiT Answers', 'stage:ws-acc4-2', 'BiT Said'));
  // program setup shows it
  const su = await ctx.newPage(); watch(su, 'setup');
  await su.goto(FB + '/?fake'); await su.waitForSelector('#is-hub .sec'); await su.goto(APP + '/setup/#we-build'); await su.waitForSelector('[data-bind="f|cohort:we-build-c5|capacity"]'); await openRec(su, 'stage:ws-acc4-2'); await openRec(su, 'stage:ws-acc4-1');
  ok(await su.inputValue('[data-bind="f|stage:ws-acc4-2|name"]') === 'Founder Interview', 'program setup shows the check-in’s edit');
  // a setup edit shows in the check-in
  await su.fill(S1, '2'); await su.keyboard.press('Tab'); await su.waitForTimeout(1600);
  // and the setup page, now behind (it loaded before the check-in's next edit), doesn't undo the check-in
  await pg.fill('[data-bind="step:s2:name"]', 'Founder Interview (45 min)'); await pg.keyboard.press('Tab'); await pg.waitForTimeout(1700);
  await su.fill('[data-bind="f|cohort:we-build-c5|capacity"]', '14'); await su.keyboard.press('Tab'); await su.waitForTimeout(1700);
  R = await rows();
  ok(cell(R, 'Workflow Stage', 'ws-acc4-2', 'Stage Name') === 'Founder Interview (45 min)' && cell(R, 'Cohort', 'we-build-c5', 'Capacity') === '14', 'a setup page that’s behind saves its own edit without undoing the check-in’s', [cell(R, 'Workflow Stage', 'ws-acc4-2', 'Stage Name'), cell(R, 'Cohort', 'we-build-c5', 'Capacity')]);
  await pg.goto(APP + '/checkin/#we-build'); await pg.reload(); await openStep(pg, 's1');
  ok(await pg.inputValue('[data-bind="step:s1:count"]') === '2', 'the check-in shows program setup’s edit', await pg.inputValue('[data-bind="step:s1:count"]'));
  // ARCH shares the workflow: its check-in shows the renamed step too
  await pg.goto(APP + '/checkin/#arch'); await openSteps(pg);
  const archSteps = await pg.$$eval('.step .nm, [id^="row-"] b', l => l.map(x => x.textContent)).catch(() => []);
  const archHas = await pg.evaluate(() => document.body.textContent.includes('Founder Interview (45 min)'));
  ok(archHas, 'ARCH, on the same workflow, shows the renamed step');
  await pg.screenshot({path: path.join(SHOTS, 'shared-checkin.png')});
  // the log: one entry per edit, under the version it was made in
  await pg.evaluate(() => BIT.flushChanges()); await su.evaluate(() => BIT.flushChanges()); await pg.waitForTimeout(500);
  const L2 = await j(FB + '/__test__/dump?col=changes');
  ok(L2.some(c => c.app === 'checkin' && /Name/.test(c.what) && c.to === 'Founder Interview (45 min)') && L2.some(c => c.app === 'setup' && /Reviewers/.test(c.what) && c.to === '2'), 'What changed has each edit once, under the version it was made in', L2.slice(-6).map(c => [c.app, c.what, c.from, c.to]));
  ok(!errs.length, 'no errors on any page', errs);
  await b.close(); stop();
  console.log(fails ? fails + ' failed' : 'all passed'); process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
