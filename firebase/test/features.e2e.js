// The new-changes count, who's here, field history, named versions, suggestions and the report's Nos, end to end in a
// browser against the local stand-in (firebase/test/server.js), with three people: Chris (admin), Gabe (editor) and
// Sam (an editor an admin set to suggest).
//
//   node tools/build-firebase.js && node firebase/test/features.e2e.js [port]
'use strict';
const {chromium} = require('playwright');
const {spawn} = require('child_process');
const path = require('path'), fs = require('fs');
const ROOT = path.join(__dirname, '..', '..'), PORT = Number(process.argv[2] || 5058), FB = 'http://localhost:' + PORT, APP = FB + '/bit';
const SHOTS = path.join(require('os').tmpdir(), 'bit-features'); fs.mkdirSync(SHOTS, {recursive: true});
const j = async (u, body) => (await fetch(u, body ? {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)} : {})).json();
let fails = 0; const ok = (c, m, x) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (c ? '' : ' ' + JSON.stringify(x === undefined ? '' : x).slice(0, 400))); if (!c) fails++; };
const dump = col => j(FB + '/__test__/dump?col=' + col);
const parse = s => { try { return JSON.parse(s); } catch (e) { return null; } };
const cell = (list, tab, id, col) => { const r = list.find(x => x.tab === tab && x.id === id); return r ? r.v[r.h.indexOf(col)] : undefined; };
const rhythmOf = async () => { const d = (await dump('checkin')).find(x => x._id === 'we-build'); const p = d && parse(d.profile); return p && p.basics && p.basics.rhythm ? p.basics.rhythm.v : undefined; };
const openSteps = async pg => { await pg.waitForSelector('[data-act="sec"][data-sec="steps"]'); if (!(await pg.$('[data-act="step-open"]'))) await pg.click('[data-act="sec"][data-sec="steps"]'); await pg.waitForSelector('[data-act="step-open"]'); };
const openIn = async pg => { await pg.waitForSelector('[data-act="sec"][data-sec="in"]'); if (!(await pg.$('#b-rhythm'))) await pg.click('[data-act="sec"][data-sec="in"]'); await pg.waitForSelector('#b-rhythm'); };

(async () => {
  const p = spawn(process.execPath, [path.join(ROOT, 'firebase', 'test', 'server.js'), String(PORT)], {cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe']});
  p.stderr.on('data', d => process.stderr.write('[server] ' + d));
  await new Promise(r => p.stdout.on('data', d => { if (String(d).includes('stand-in')) r(); }));
  const stop = () => { try { p.kill(); } catch (e) {} };
  process.on('exit', stop);
  await j(FB + '/__test__/reset', {});
  const b = await chromium.launch(), errs = [];
  const watch = (x, n) => { x.on('pageerror', e => errs.push(n + ': ' + e.message)); x.on('console', m => { if (m.type() === 'error' && !/fonts\.g|ERR_|Failed to load|permission|insufficient/i.test(m.text())) errs.push(n + ': ' + m.text()); }); };
  const newPage = async n => { const c = await b.newContext({viewport: {width: 1360, height: 900}}); const pg = await c.newPage(); watch(pg, n); return pg; };
  const linkFor = async email => (await j(FB + '/__test__/mailbox.json')).filter(m => m.to === email).pop().link;
  async function signIn(pg, email) {
    await pg.goto(FB + '/?fake'); await pg.waitForSelector('#email');
    await pg.fill('#email', email); await pg.click('#f button[type=submit]'); await pg.waitForSelector('#again');
    await pg.goto(await linkFor(email));
  }
  const chris = await newPage('chris');
  await signIn(chris, 'chris@example.org');
  await chris.waitForSelector('#claim'); await chris.fill('#nm', 'Chris Jacob'); await chris.click('#claim button'); await chris.waitForSelector('#is-hub .sec');
  await chris.goto(APP + '/admin/'); await chris.waitForSelector('#dLoad'); await chris.click('#dLoad');
  await chris.waitForFunction(() => /^Loaded/.test(((document.querySelector('#dMsg') || {}).textContent || '')));
  for (const [n, e, r] of [['Gabe Smith', 'gabe@example.org', 'editor'], ['Sam Suggest', 'sam@example.org', 'editor']]) {
    await chris.fill('#pName', n); await chris.fill('#pEmail', e); await chris.selectOption('#pRole', r); await chris.click('#pAdd button');
    await chris.waitForFunction(x => ((document.querySelector('#pMsg') || {}).textContent || '').includes('Added ' + x), n);
  }
  await chris.waitForSelector('tr[data-email="sam@example.org"] [data-suggest]');
  await chris.check('tr[data-email="sam@example.org"] [data-suggest]'); await chris.waitForTimeout(700);
  ok((await dump('people')).find(x => x._id === 'sam@example.org').suggest === true, 'an admin sets Sam to suggest, on the People list');
  await chris.goto(APP + '/setup/#we-build'); await chris.waitForSelector('[data-bind="f|cohort:we-build-c5|capacity"]'); await chris.waitForTimeout(1500);
  const capWas = cell(await dump('setup'), 'Cohort', 'we-build-c5', 'Capacity');

  const gabe = await newPage('gabe'); await signIn(gabe, 'gabe@example.org'); await gabe.waitForSelector('#is-hub .sec');
  const sam = await newPage('sam'); await signIn(sam, 'sam@example.org'); await sam.waitForSelector('#is-hub .sec');

  /* ------------------------------------------------------------ the new-changes count */
  await chris.goto(APP + '/changes/'); await chris.waitForSelector('#feed'); await chris.waitForTimeout(500);
  await chris.goto(APP + '/'); await chris.waitForSelector('#bh-hi');
  ok(!(await chris.$('#isbar a[href$="/changes/"] .isb-n')), 'right after looking at What changed, no count');
  await gabe.goto(APP + '/checkin/#we-build'); await openIn(gabe);
  await gabe.fill('#b-rhythm', 'twice a year'); await gabe.keyboard.press('Escape'); await gabe.waitForTimeout(1700);
  await gabe.evaluate(() => BIT.flushChanges());
  await chris.waitForFunction(() => { const n = document.querySelector('#isbar a[href$="/changes/"] .isb-n'); return n && Number(n.textContent) >= 1; }, null, {timeout: 10000}).catch(() => {});
  const cnt = await chris.$eval('#isbar a[href$="/changes/"] .isb-n', e => e.textContent).catch(() => '');
  ok(Number(cnt) >= 1, 'Gabe’s edit shows as a count on What changed, live, in Chris’s bar', cnt);
  await chris.screenshot({path: path.join(SHOTS, 'count.png'), clip: {x: 0, y: 0, width: 1360, height: 60}});

  /* ------------------------------------------------------------ who's here */
  await chris.goto(APP + '/setup/#we-build'); await chris.waitForSelector('[data-bind="f|cohort:we-build-c5|capacity"]');
  await chris.waitForSelector('#isbar .isb-here', {timeout: 10000}).catch(() => {});
  const here = await chris.$eval('#isbar .isb-here', e => e.textContent).catch(() => '');
  ok(/Gabe is here too/.test(here) && /check-in/.test(await chris.$eval('#isbar .isb-here', e => e.title).catch(() => '')), 'program setup shows Gabe has W.E. Build open in the check-in', here);
  await chris.screenshot({path: path.join(SHOTS, 'here.png'), clip: {x: 0, y: 0, width: 1360, height: 140}});
  await gabe.goto(APP + '/checkin/#arch'); await gabe.waitForTimeout(1200);
  await chris.waitForFunction(() => !document.querySelector('#isbar .isb-here'), null, {timeout: 10000}).catch(() => {});
  ok(!(await chris.$('#isbar .isb-here')), 'and stops once Gabe moves to another program');

  /* ------------------------------------------------------------ history on the field */
  await chris.goto(APP + '/checkin/#we-build'); await openIn(chris);
  await chris.focus('#b-rhythm'); await chris.waitForSelector('#histBtn:not([hidden])');
  await chris.click('#histBtn'); await chris.waitForSelector('#histBox li', {timeout: 10000});
  const hist = await chris.textContent('#histBox');
  ok(/Gabe Smith/.test(hist) && /twice a year/.test(hist) && /Put back/.test(hist), 'History on the field lists Gabe’s change, with Put back', hist.slice(0, 200));
  await chris.screenshot({path: path.join(SHOTS, 'history.png')});
  await chris.keyboard.press('Escape');

  /* ------------------------------------------------------------ named versions */
  await chris.goto(APP + '/versions/#we-build'); await chris.waitForSelector('#vers');
  await chris.fill('#vname', 'Before Sam'); await chris.click('#saveB'); await chris.waitForSelector('.ver[data-id]');
  ok(/Before Sam/.test(await chris.textContent('#vers')), 'a version is saved, with its name');
  const vdoc = (await dump('versions'))[0];
  ok(vdoc && vdoc.checkin['we-build'] && vdoc.setup.some(r => r.tab === 'Cohort' && r.id === 'we-build-c5'), 'it holds both versions’ data for the program', vdoc && Object.keys(vdoc.checkin));
  await chris.goto(APP + '/setup/#we-build'); await chris.waitForSelector('[data-bind="f|cohort:we-build-c5|capacity"]');
  await chris.fill('[data-bind="f|cohort:we-build-c5|capacity"]', '42'); await chris.keyboard.press('Tab'); await chris.waitForTimeout(1700);
  await chris.goto(APP + '/versions/#we-build'); await chris.waitForSelector('.ver[data-id] [data-cmp]');
  await chris.click('.ver[data-id] [data-cmp]'); await chris.waitForSelector('.cmp');
  const cmp = await chris.textContent('.cmp');
  ok(/Capacity/.test(cmp) && /42/.test(cmp) && cmp.includes(String(capWas)), 'Compare with now shows the capacity, then and now', cmp.slice(0, 300));
  await chris.screenshot({path: path.join(SHOTS, 'compare.png'), fullPage: true});
  await chris.click('.ver[data-id] [data-res]'); await chris.click('[data-yes]');
  await chris.waitForFunction(() => /Restored/.test(document.querySelector('#msg').textContent), null, {timeout: 15000});
  ok(cell(await dump('setup'), 'Cohort', 'we-build-c5', 'Capacity') === capWas, 'Restore puts the capacity back', cell(await dump('setup'), 'Cohort', 'we-build-c5', 'Capacity'));
  ok((await dump('versions')).some(v => /^Before restoring/.test(v.name)), 'and saves a version of how it was first');
  ok((await dump('changes')).some(c => c.restoreOf && /Capacity/.test(c.what) && c.from === '42'), 'each restored field is in What changed');

  /* ------------------------------------------------------------ suggestions */
  await sam.goto(APP + '/checkin/#we-build'); await openIn(sam);
  ok(/Suggesting/.test(await sam.textContent('body')), 'Sam’s form says his edits are suggestions');
  const before = await rhythmOf();
  await sam.fill('#b-rhythm', 'every month'); await sam.keyboard.press('Escape'); await sam.waitForTimeout(1800);
  let sg = await dump('suggestions');
  ok(sg.length === 1 && sg[0].status === 'open' && sg[0].to === 'every month' && sg[0].from === before && sg[0].byEmail === 'sam@example.org', 'Sam’s edit becomes a suggestion, keeping what was there', sg);
  ok(await rhythmOf() === before, 'and the check-in itself is unchanged');
  await sam.fill('#b-rhythm', 'every other month'); await sam.keyboard.press('Escape'); await sam.waitForTimeout(1800);
  sg = await dump('suggestions');
  ok(sg.length === 1 && sg[0].to === 'every other month' && sg[0].from === before, 'a second edit to the same field updates the one suggestion', sg.map(s => [s.from, s.to]));
  await sam.reload(); await openIn(sam);
  ok(await sam.inputValue('#b-rhythm') === 'every other month', 'Sam’s form keeps showing his suggestion', await sam.inputValue('#b-rhythm'));
  const denied = await sam.evaluate(async () => { try { await BIT.commit([{set: [BIT.ref('checkin', 'we-build'), {profile: '{}', byEmail: BIT.me.email, by: BIT.me.name}]}]); return false; } catch (e) { return /permission/i.test(String(e.code || e.message)); } });
  ok(denied, 'the rules refuse Sam a direct edit');
  await sam.goto(APP + '/setup/#we-build'); await sam.waitForSelector('[data-bind="f|cohort:we-build-c5|capacity"]');
  await sam.fill('[data-bind="f|cohort:we-build-c5|capacity"]', '30'); await sam.keyboard.press('Tab'); await sam.waitForTimeout(1800);
  sg = await dump('suggestions');
  const capSg = sg.find(s => s.app === 'setup');
  ok(capSg && capSg.to === '30' && /Capacity/.test(capSg.what) && cell(await dump('setup'), 'Cohort', 'we-build-c5', 'Capacity') === capWas, 'a setup edit becomes a suggestion too', capSg);
  // Chris sees the count, and decides
  await chris.goto(APP + '/'); await chris.waitForSelector('#bh-hi');
  await chris.waitForFunction(() => { const n = document.querySelector('#isbar a[href$="/suggestions/"] .isb-n'); return n && n.textContent === '2'; }, null, {timeout: 10000}).catch(() => {});
  ok(await chris.$eval('#isbar a[href$="/suggestions/"] .isb-n', e => e.textContent).catch(() => '') === '2', 'Chris’s bar shows 2 suggestions waiting');
  await chris.goto(APP + '/suggestions/'); await chris.waitForSelector('.sg');
  ok((await chris.$$('.sg')).length === 2 && /Sam Suggest/.test(await chris.textContent('#list')), 'the Suggestions page lists both, under Sam');
  await chris.screenshot({path: path.join(SHOTS, 'suggestions.png'), fullPage: true});
  const ciSg = sg.find(s => s.app === 'checkin');
  await chris.click(`[data-acc="${ciSg._id}"]`); await chris.waitForFunction(() => /Accepted 1/.test(document.querySelector('#msg').textContent), null, {timeout: 15000});
  ok(await rhythmOf() === 'every other month', 'accepting writes it to the check-in', await rhythmOf());
  const acc = (await dump('changes')).find(c => c.suggestionOf === ciSg._id);
  ok(acc && acc.by === 'Chris Jacob' && acc.to === 'every other month', 'and What changed has it, under Chris, as an accepted suggestion', acc);
  await chris.click(`[data-rej="${capSg._id}"]`); await chris.waitForFunction(() => /Rejected 1/.test(document.querySelector('#msg').textContent), null, {timeout: 15000});
  sg = await dump('suggestions');
  ok(sg.find(s => s._id === capSg._id).status === 'rejected' && sg.find(s => s._id === ciSg._id).status === 'accepted' && cell(await dump('setup'), 'Cohort', 'we-build-c5', 'Capacity') === capWas, 'rejecting leaves the capacity as it was');
  await sam.goto(APP + '/suggestions/'); await sam.waitForSelector('.seg'); await sam.click('.seg [data-v="done"]'); await sam.waitForSelector('.sg');
  ok(/Accepted by Chris Jacob/.test(await sam.textContent('#list')) && /Rejected by Chris Jacob/.test(await sam.textContent('#list')), 'Sam sees what was decided');

  /* ------------------------------------------------------------ the report's Nos, once shared */
  await chris.goto(APP + '/differences/'); await chris.waitForSelector('#state .big');
  if (await chris.$('#on')) { await chris.click('#on'); await chris.waitForSelector('.state.on'); }
  await chris.goto(APP + '/checkin/#we-build'); await openSteps(chris);
  await chris.click('[data-act="yn"][data-t="step"][data-id="s1"][data-v="no"]'); await chris.waitForTimeout(1800);
  await chris.goto(APP + '/'); await chris.waitForSelector('#bh-hi');
  const nos = await chris.evaluate(async () => { const d = await BIT.reportData(); return BITReport.build(d, {download: false}).find(t => t.name === 'Nos and comments').rows.filter(r => r[0] === 'W.E. Build'); });
  const stepNos = nos.filter(r => /Application Screening/.test(r[3]));
  ok(stepNos.length === 1 && stepNos[0][2] === 'No' && /both versions/.test(stepNos[0][1]), 'the report lists the No on step 1 once, from the shared record', nos);

  /* ------------------------------------------------------------ the guide */
  await chris.goto(APP + '/guide/'); await chris.waitForSelector('#taskList details.task');
  const g = await chris.evaluate(() => ({role: document.querySelector('#you .role').textContent, me: [...document.querySelectorAll('#roleTable tr.me')].map(t => t.dataset.r),
    tasks: document.querySelectorAll('#taskList details.task').length, pages: document.querySelectorAll('#groups .page').length,
    cur: (document.querySelector('#isbar .isb-links a[aria-current]') || {}).textContent, trail: (document.querySelector('#isbar .isb-page') || {}).textContent,
    shared: document.querySelector('#sharedState').textContent}));
  ok(g.role === 'Admin' && g.me.join() === 'admin' && g.tasks === 10 && g.pages === 8 && g.cur === 'Guide' && g.trail === 'Guide', 'the guide shows the map, ten how-tos and the admin’s own row', g);
  ok(/It’s on: shared since/.test(g.shared), 'the guide says the shared record is on', g.shared);
  // every link in it goes somewhere real
  const hrefs = await chris.$$eval('#main a[href]', l => [...new Set(l.map(a => a.href).filter(h => h.startsWith(location.origin)).map(h => h.split(/[?#]/)[0]))]);
  const bad = []; for (const h of hrefs) { const r = await fetch(h); if (!r.ok) bad.push(h + ' ' + r.status); }
  ok(hrefs.length >= 10 && !bad.length, `the guide’s ${hrefs.length} links all open`, bad);
  const anchors = await chris.$$eval('#main a[href*="#"]', l => l.map(a => a.getAttribute('href')).filter(h => /\/(admin\/|)#/.test(h) || /\/bit\/#/.test(h)));
  for (const h of anchors) {
    await chris.goto(new URL(h, APP + '/').href); const id = h.split('#')[1];
    ok(await chris.waitForSelector('#' + id, {timeout: 8000}).then(() => true, () => false), `the guide’s link to ${h} lands on its section`);
  }
  await chris.goto(APP + '/guide/#task-undo'); await chris.waitForSelector('#task-undo');
  ok(await chris.$eval('#task-undo', d => d.open) && !(await chris.$eval('#task-version', d => d.open)), 'a link to one how-to opens just that one');
  await chris.click('#task-version summary'); await chris.waitForFunction(() => /#task-version$/.test(location.href), null, {timeout: 3000}).catch(() => {});
  ok(/#task-version$/.test(chris.url()), 'opening a how-to puts it in the address, to send to someone', chris.url());
  await sam.goto(APP + '/guide/'); await sam.waitForSelector('#you .role');
  ok(await sam.textContent('#you .role') === 'Editor' && /set to suggest/.test(await sam.textContent('#you')), 'Sam’s guide says he’s an editor set to suggest');
  await chris.goto(APP + '/'); await chris.waitForSelector('#bh-hi');
  ok(/\/bit\/guide\/$/.test(await chris.$eval('.guidelink a', a => a.href)), 'BiT’s home page links to the guide');
  await chris.goto(FB + '/'); await chris.waitForSelector('#is-hub .sec');
  ok(await chris.$$eval('#is-hub a', l => l.some(a => /\/bit\/guide\/$/.test(a.href) && a.textContent.trim() === 'Guide')), 'the hub’s Intake & Review tile links to the guide');

  // phone width: the new pages fit
  const auth = await chris.evaluate(() => localStorage.getItem('fake:auth'));
  const phc = await b.newContext({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true}), ph = await phc.newPage(); watch(ph, 'phone');
  await ph.goto(FB + '/?fake'); await ph.evaluate(t => localStorage.setItem('fake:auth', t), auth);
  for (const u of ['/suggestions/', '/versions/#we-build', '/differences/', '/guide/']) {
    await ph.goto(APP + u); await ph.waitForTimeout(1800);
    const w = await ph.evaluate(() => document.documentElement.scrollWidth);
    ok(w <= 390, `phone: ${u} fits`, w);
    await ph.screenshot({path: path.join(SHOTS, 'phone' + u.replace(/[^a-z]/g, '_') + '.png')});
  }
  ok(!errs.length, 'no errors on any page', errs);
  await b.close(); stop();
  console.log(fails ? fails + ' failed' : 'all passed'); process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
