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
const APP = FB + '/bit';                      // where the build puts BiT (tools/build-firebase.js); the hub is at FB + '/'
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
  // Sign in on the hub's home page; lands on the hub (or wherever next says)
  async function signIn(pg, email, start) {
    await pg.goto(FB + (start || '/') + ((start || '/').includes('?') ? '&' : '?') + 'fake');
    await pg.waitForSelector('#email');
    await pg.fill('#email', email); await pg.click('#f button[type=submit]');
    await pg.waitForSelector('#again');
    await pg.goto(await linkFor(email));
  }
  const hubReady = async pg => { await pg.waitForSelector('#is-hub .sec'); return pg.textContent('#is-hi'); };
  const tokenOf = pg => pg.evaluate(() => JSON.parse(localStorage.getItem('fake:auth')).token);
  const rpc = (token, body) => j(FB + '/__test__/rpc', Object.assign({token}, body));

  await j(FB + '/__test__/reset', {});

  /* ------------------------------------------------------------ the IS hub, and BiT under /bit */
  const fw = await newPage('forward');
  await fw.goto(FB + '/?fake'); await fw.waitForSelector('#email');
  ok(await fw.textContent('h1') === 'Integrated Strategies' && await fw.title() === 'Integrated Strategies' && /IS hub is where/.test(await fw.textContent('.lede')), 'the domain’s root is the IS hub, saying what it’s for');
  ok(await fw.$eval('#is-hub', e => e.hidden) && !(await fw.$('.tile')), 'signed out, the hub shows nothing that’s in it');
  await fw.screenshot({path: path.join(os.tmpdir(), 'fb-is-home.png'), fullPage: true});
  const anon = await rpc(null, {op: 'call', name: 'listDocs'}), anonDoc = await rpc(null, {op: 'call', name: 'getDoc', data: {section: 'bit', slug: 'participation-handbook'}});
  ok(anon.error && anonDoc.error && !anonDoc.data, 'functions: signed out gets no list and no document', [anon.error && anon.error.code, anonDoc.error && anonDoc.error.code]);
  await fw.goto(FB + '/#we-build'); await fw.waitForURL(u => u.pathname === '/' && /next=%2Fbit%2Fcheckin%2F/.test(u.search));
  ok(/%23we-build/.test(fw.url()), 'an old /#we-build link heads for the check-in, through sign-in', fw.url());
  await fw.goto(FB + '/checkin/?fake'); await fw.waitForURL(u => u.pathname === '/');
  ok(/next=%2Fbit%2Fcheckin%2F/.test(fw.url()), 'an old /checkin/ link goes to /bit/checkin/', fw.url());
  await fw.goto(FB + '/bit-intake-form/changes/?fake'); await fw.waitForURL(u => u.pathname === '/');
  ok(/next=%2Fbit%2Fchanges%2F/.test(fw.url()), 'a /bit-intake-form/ link goes to the same page under /bit/', fw.url());
  await fw.goto(FB + '/bit?fake'); await fw.waitForURL(u => u.pathname === '/');
  ok(/next=%2Fbit%2F/.test(fw.url()), '/bit without the slash works too', fw.url());
  await fw.goto(FB + '/bit/docs/participation-handbook/?fake#chapter'); await fw.waitForURL(u => u.pathname === '/');
  ok(/next=%2Fbit%2Fdocs%2Fparticipation-handbook%2F/.test(fw.url()) && /%23chapter/.test(fw.url()), 'a document asks you to sign in first, and remembers where you were going', fw.url());
  await fw.context().close();

  /* ------------------------------------------------------------ first sign-in, first admin */
  const chris = await newPage('chris');
  await signIn(chris, 'Chris@Example.org');
  await chris.waitForSelector('#claim');
  ok(/not on the list/i.test(await chris.textContent('.door h2')), 'empty list: signed in but not on the list');
  await chris.fill('#nm', 'Chris Jacob'); await chris.click('#claim button');
  ok(/Hi Chris/.test(await hubReady(chris)), 'first person becomes admin and lands on the hub');
  const tiles = await chris.$$eval('#is-hub .tile h3 a', l => l.map(a => a.textContent + ' ' + a.getAttribute('href')));
  ok(tiles.join('|') === 'Intake & Review /bit/|Intake & Review Handbook /bit/docs/intake-review-handbook/|Participation Handbook /bit/docs/participation-handbook/', 'signed in, the hub lists BiT’s tool and both handbooks', tiles);
  await chris.screenshot({path: path.join(os.tmpdir(), 'fb-hub-in.png'), fullPage: true});
  ok(/Admin/.test(await chris.textContent('#isbar .isb-who')) && await chris.textContent('#isbar .isb-crumbs') === 'ISIS Hub', 'the IS bar on the hub: just the hub, and Chris as an admin');
  ok((await chris.$$eval('#isbar .isb-links a', l => l.map(a => a.textContent + ' ' + a.getAttribute('href')))).join(',') === 'Build in Tulsa /bit/,Admin /bit/admin/', 'the hub’s bar has Build in Tulsa and, for an admin, Admin');
  const people = await dump('people');
  ok(people.length === 1 && people[0]._id === 'chris@example.org' && people[0].role === 'admin', 'people/chris@example.org is an admin (email lowercased)', people.map(p => p._id + ':' + p.role));

  const gabe = await newPage('gabe');
  await signIn(gabe, 'gabe@example.org');
  await gabe.waitForSelector('#claim');
  await gabe.fill('#nm', 'Gabe'); await gabe.click('#claim button');
  await gabe.waitForFunction(() => /already set the site up/.test(((document.querySelector('#msg') || {}).textContent || '')));
  ok(true, 'a second person can’t claim admin');

  /* ------------------------------------------------------------ before the drafts are loaded */
  await chris.goto(APP + '/checkin/');
  await chris.waitForSelector('#gateRetry');
  ok(/haven’t been loaded/.test(await chris.textContent('.gate')), 'check-in without drafts explains what to do', (await chris.textContent('.gate p:nth-of-type(2)')).slice(0, 80));
  await chris.goto(APP + '/setup/');
  await chris.waitForSelector('#gateRetry');
  ok(/haven’t been loaded/.test(await chris.textContent('.gate')), 'setup without drafts explains what to do');

  /* ------------------------------------------------------------ admin: drafts and people */
  await chris.goto(APP + '/admin/');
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

  await gabe.goto(APP + '/');
  await gabe.goto(APP + '/'); await gabe.waitForSelector('#bh-hi');
  ok(/Hi Gabe/.test(await gabe.textContent('#bh-hi')) && await gabe.textContent('.intro h1') === 'Build in Tulsa' && !(await gabe.$('#isbar a[href="/bit/admin/"]')), 'Gabe is in, as an editor, no admin link');
  await gabe.waitForSelector('#docList .doc');
  ok((await gabe.$$eval('#docList .doc', l => l.map(a => a.getAttribute('href')))).join(',') === '/bit/docs/intake-review-handbook/,/bit/docs/participation-handbook/', 'BiT’s home lists its handbooks');
  ok(await gabe.$eval('#isbar a.isb-home', a => a.getAttribute('href')) === '/' && /Build in Tulsa/.test(await gabe.textContent('#isbar .isb-cur')), 'BiT’s home: the IS bar reads IS Hub / Build in Tulsa, and links back to the hub');
  await gabe.goto(FB + '/'); await hubReady(gabe);
  ok(!(await gabe.$('#isbar a[href="/bit/admin/"]')) && await gabe.$('#isbar a[href="/bit/"]'), 'the hub’s bar has no Admin for an editor');
  await gabe.goto(APP + '/'); await gabe.waitForSelector('#bh-hi');
  // The handbooks and the tool sit side by side, both in the first screen, handbooks first
  const shelves = await gabe.$$eval('.shelf', l => l.map(e => { const r = e.getBoundingClientRect(); return {id: e.id, top: Math.round(r.top), left: Math.round(r.left)}; }));
  ok(shelves.map(x => x.id).join(',') === 'handbooks,tools' && shelves[0].top === shelves[1].top && shelves[0].left < shelves[1].left && shelves[0].top < 400, 'BiT’s home opens on two shelves side by side: Handbooks, then Intake & Review', shelves);
  await gabe.click('#isbar a[href="/bit/#handbooks"]'); await gabe.waitForTimeout(400);
  const hb = await gabe.evaluate(() => { const s = document.querySelector('#handbooks').getBoundingClientRect(), bar = document.querySelector('#isbar').getBoundingClientRect(); return {top: Math.round(s.top), bar: Math.round(bar.bottom), y: scrollY, max: document.documentElement.scrollHeight - innerHeight}; });
  ok(gabe.url().endsWith('/bit/#handbooks') && hb.top >= hb.bar - 2 && (hb.top - hb.bar < 40 || hb.y >= hb.max - 2), 'the bar’s Handbooks link goes to the shelf, below the bar, and doesn’t send you to the check-in', [gabe.url(), hb]);
  await gabe.screenshot({path: path.join(os.tmpdir(), 'fb-bit-home.png')});
  await gabe.goto(APP + '/admin/'); await gabe.waitForSelector('main h2');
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
  await chris.goto(APP + '/admin/#import');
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
  await gci.goto(APP + '/checkin/#we-build'); await gci.waitForSelector('.acc');
  ok(await gci.inputValue('#b-rhythm') === 'twice a year', 'check-in opens on the imported save');

  await chris.goto(APP + '/checkin/#we-build'); await chris.waitForSelector('.acc');
  await chris.waitForSelector('header.bar > #isbar');
  ok((await chris.$$eval('#isbar .isb-links a', l => l.map(a => a.textContent))).join(',') === 'Handbooks,Check-in,Program setup,What changed,Suggestions,Versions,Option lists,Guide,Admin' &&
     (await chris.$$eval('#isbar .isb-crumbs a', l => l.map(a => a.getAttribute('href')))).join(',') === '/,/bit/' && await chris.textContent('#isbar .isb-page') === 'Check-in form', 'check-in: the site’s links sit above the form');
  ok(await chris.$eval('#isbar a[aria-current=page]', a => a.getAttribute('href')) === '/bit/checkin/', 'check-in: its own link is marked, inside /bit');
  await chris.evaluate(() => window.scrollTo(0, 1500)); await chris.waitForTimeout(250);
  ok(await chris.evaluate(() => document.querySelector('#isbar').getBoundingClientRect().top) >= -1 && await chris.evaluate(() => document.querySelector('#isbar').getBoundingClientRect().top) <= 1, 'check-in: the IS bar stays at the top as you scroll, inside the page’s own bar');
  await chris.evaluate(() => window.scrollTo(0, 0));
  ok(await chris.$eval('.bar a.brand', a => a.getAttribute('href')) === '/bit/' && /\/bit\/checkin\/guide\.html$/.test(await chris.$eval('a.tg.gd', a => a.href)), 'check-in: its own Home and Guide links stay inside the base');
  await chris.screenshot({path: path.join(os.tmpdir(), 'fb-checkin-nav.png')});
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
  await chris.goto(APP + '/setup/#we-build'); await chris.waitForSelector('#form .rec');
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
  await gabe.goto(APP + '/changes/'); await gabe.waitForSelector('.ch');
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
  ok(/^\/bit\/(checkin|setup)\/#we-build/.test(link), 'each entry links back to the program', link);

  /* ------------------------------------------------------------ home */
  await gabe.goto(APP + '/'); await gabe.waitForSelector('#feed .ch');
  ok(/Last change: Chris Jacob/.test(await gabe.textContent('#last-setup')), 'home cards show the last change', await gabe.textContent('#last-setup'));
  ok(/No Google Sheet connected/.test(await gabe.textContent('#sheet')), 'home says no sheet yet');

  /* ------------------------------------------------------------ roles */
  await chris.goto(APP + '/admin/'); await chris.waitForSelector('#pAdd');
  ok((await chris.$$eval('#pRole option', l => l.map(o => o.textContent))).join(',') === 'View only,Commenter,Reviewer,Editor,Admin', 'admin offers five roles');
  for (const [n, e, r] of [['Rita Reviewer', 'rita@example.org', 'reviewer'], ['Cole Commenter', 'cole@example.org', 'commenter'], ['Vera Viewer', 'vera@example.org', 'viewer']]) {
    await chris.fill('#pName', n); await chris.fill('#pEmail', e); await chris.selectOption('#pRole', r); await chris.click('#pAdd button');
    await chris.waitForFunction(x => ((document.querySelector('#pMsg') || {}).textContent || '').includes('Added ' + x), n);
  }
  const ppl = await dump('people');
  ok(['rita@example.org:reviewer', 'cole@example.org:commenter', 'vera@example.org:viewer'].every(x => ppl.some(p => p._id + ':' + p.role === x)), 'admin adds a reviewer, a commenter and a view-only person');
  const RHYTHM = 'checkin|we-build|intake|basic||rhythm';
  const ciNow = async () => { const d = (await dump('checkin')).find(x => x._id === 'we-build'); return {d, p: JSON.parse(d.profile)}; };
  const before = await ciNow();

  // View only
  const vera = await newPage('vera'); await signIn(vera, 'vera@example.org'); await hubReady(vera);
  await vera.goto(APP + '/'); await vera.waitForSelector('#bh-hi');
  ok(/^View only\./.test(await vera.textContent('.rolenote')), 'BiT’s home says what View only can do');
  await vera.goto(APP + '/docs/participation-handbook/#tabs');
  await vera.waitForFunction(() => document.title === 'W.E. Build · Participation Handbook', null, {timeout: 20000});
  ok(/\/bit\/docs\/participation-handbook\/#tabs$/.test(vera.url()) && await vera.evaluate(() => document.querySelectorAll('.chapter').length) > 2, 'view only can read a handbook, at its own address, #section kept', vera.url());
  await vera.screenshot({path: path.join(os.tmpdir(), 'fb-doc.png')});
  ok((await vera.$$eval('#isbar .isb-crumbs a', l => l.map(a => a.getAttribute('href')))).join(',') === '/,/bit/' && await vera.textContent('#isbar .isb-page') === 'Participation Handbook' &&
     await vera.$eval('#isbar a[aria-current=page]', a => a.textContent) === 'Handbooks' && /View only/.test(await vera.textContent('#isbar .isb-who')), 'a handbook opens with the IS bar on top: IS Hub / Build in Tulsa / its name');
  ok(await vera.evaluate(() => document.body.firstElementChild.id === 'isbar' && document.querySelectorAll('#isbar').length === 1), 'the bar is the first thing on the page, once');
  await vera.click('#isbar .isb-crumbs a[href="/bit/"]'); await vera.waitForURL(u => u.pathname === '/bit/'); await vera.waitForSelector('#bh-hi');
  ok(true, 'from a handbook, Build in Tulsa goes back to BiT’s home');
  // Sign out from a handbook goes through the hub (a separate browser, so Vera stays signed in here)
  const vso = await newPage('vera-out'); await vso.goto(FB + '/?fake'); await vso.evaluate(t => localStorage.setItem('fake:auth', t), await vera.evaluate(() => localStorage.getItem('fake:auth')));
  await vso.goto(APP + '/docs/intake-review-handbook/'); await vso.waitForFunction(() => /Intake &|Intake & Review/.test(document.title) && document.querySelector('#isbar [data-isbar-signout]'), null, {timeout: 20000});
  await vso.click('#isbar [data-isbar-signout]'); await vso.waitForSelector('#email');
  ok(new URL(vso.url()).pathname === '/' && !new URL(vso.url()).search, 'Sign out on a handbook signs you out and leaves you at the hub’s sign-in', vso.url());
  // The guides are public pages: the bar is baked in, without a name
  const gd = await newPage('guide'); await gd.goto(APP + '/setup/guide.html');
  ok(await gd.$eval('#isbar a.isb-home', a => a.getAttribute('href')) === '/' && await gd.textContent('#isbar .isb-page') === 'Program setup guide' && !(await gd.$('#isbar .isb-who')), 'the guides have the IS bar too');
  await vera.goto(APP + '/checkin/#we-build'); await vera.waitForSelector('.acc'); await vera.waitForTimeout(900);
  const val0 = await vera.inputValue('#b-rhythm');
  ok(await vera.$eval('#b-rhythm', e => e.readOnly), 'view only: fields are read-only');
  ok(await vera.$eval('[data-act="yn"][data-t="basic"][data-id="rhythm"][data-v="yes"]', e => e.disabled), 'view only: Yes and No show BiT’s answer but are off');
  await vera.click('[data-act="sec"][data-sec="steps"]'); await vera.waitForTimeout(300);
  ok(await vera.$$eval('[data-act="step-add"],[data-act="step-del"],[data-act="step-move"]', l => l.length > 0 && l.every(e => getComputedStyle(e).display === 'none')), 'view only: add, remove and move are hidden');
  ok(/View only/.test(await vera.textContent('#save')), 'view only: the save label says so');
  await vera.click('[data-act="sec"][data-sec="in"]'); await vera.waitForTimeout(200);
  await vera.focus('#b-rhythm'); await vera.keyboard.type('zzz'); await vera.waitForTimeout(1800);
  ok(await vera.inputValue('#b-rhythm') === val0 && (await ciNow()).d.savedAt === before.d.savedAt, 'view only: typing changes nothing and saves nothing');

  // Commenter
  const cole = await newPage('cole'); await signIn(cole, 'cole@example.org'); await hubReady(cole);
  await cole.goto(APP + '/checkin/#we-build'); await cole.waitForSelector('.acc'); await cole.waitForTimeout(900);
  ok(await cole.$eval('#b-rhythm', e => e.readOnly) && await cole.$eval('[data-act="yn"][data-t="basic"][data-id="rhythm"][data-v="yes"]', e => e.disabled), 'commenter: values and Yes/No are locked');
  await cole.click('[data-act="cmt"][data-t="basic"][data-id="rhythm"]');
  await cole.waitForSelector(`[data-thr="${RHYTHM}"] [data-thr-input]`);
  await cole.fill(`[data-thr="${RHYTHM}"] [data-thr-input]`, 'We only run it in spring now.'); await cole.click(`[data-thr="${RHYTHM}"] [data-thr-post]`);
  const c1 = await until(async () => (await dump('comments')).find(c => c.thread === RHYTHM && c.kind === 'comment'));
  ok(c1 && c1.by === 'Cole Commenter' && /How often/.test(c1.what) && c1.programName === 'W.E. Build', 'commenter: comment saved with who and which item', c1 && c1.what);
  ok((await dump('changes')).some(c => c.kind === 'comment' && c.by === 'Cole Commenter' && /spring/.test(c.to)), 'the comment is in the change log');
  // Gabe's check-in, open since earlier, shows it without reloading
  const gCount = await until(() => gci.evaluate(id => { const b = document.querySelector(`[data-thr-count="${id}"]`); return b && /Comment · 1/.test(b.textContent) ? b.textContent : ''; }, RHYTHM));
  ok(!!gCount, 'an open page shows the new comment’s count live', gCount);
  await gci.click('[data-act="cmt"][data-t="basic"][data-id="rhythm"]');
  await gci.waitForSelector(`[data-thr="${RHYTHM}"] .bit-thr-c`);
  ok(/We only run it in spring now/.test(await gci.textContent(`[data-thr="${RHYTHM}"]`)), 'the thread shows the comment with its author', (await gci.textContent(`[data-thr="${RHYTHM}"] .bit-thr-h`)).trim().slice(0, 40));
  await gci.fill(`[data-thr="${RHYTHM}"] [data-thr-input]`, 'Spring and fall, actually. I’ll check.'); await gci.click(`[data-thr="${RHYTHM}"] [data-thr-post]`);
  await cole.waitForFunction(id => document.querySelectorAll(`[data-thr="${id}"] .bit-thr-c`).length === 2, RHYTHM);
  ok(true, 'a reply shows up in the other person’s thread live');
  await cole.locator(`[data-thr="${RHYTHM}"]`).scrollIntoViewIfNeeded(); await cole.screenshot({path: path.join(os.tmpdir(), 'fb-thread.png')});
  ok(await cole.$$eval(`[data-thr="${RHYTHM}"] [data-thr-edit]`, l => l.length) === 1, 'you can edit only your own comment');
  await cole.click(`[data-thr="${RHYTHM}"] [data-thr-edit]`);
  await cole.fill(`[data-thr="${RHYTHM}"] [data-thr-edit-input]`, 'We only run it in spring now (since 2025).'); await cole.click(`[data-thr="${RHYTHM}"] [data-thr-save]`);
  const c1b = await until(async () => { const c = (await dump('comments')).find(x => x._id === c1._id); return c && c.editedAt ? c : null; });
  ok(c1b && /since 2025/.test(c1b.text), 'editing your own comment');
  await cole.click(`[data-thr="${RHYTHM}"] [data-thr-resolve]`);
  await cole.waitForFunction(id => /Resolved/.test(document.querySelector(`[data-thr="${id}"] [data-thr-top]`).textContent), RHYTHM);
  ok((await dump('comments')).some(c => c.thread === RHYTHM && c.kind === 'resolved'), 'resolving a thread');
  const colet = await tokenOf(cole), vt = await tokenOf(vera);
  const deny = r => r.error && r.error.code === 'permission-denied';
  const gComment = (await dump('comments')).find(c => c.by === 'Gabe Smith');
  ok(deny(await rpc(colet, {op: 'commit', writes: [{op: 'set', path: 'comments/' + gComment._id, data: Object.assign({}, gComment, {_id: undefined, text: 'changed', byEmail: 'cole@example.org'})}]})), 'rules: nobody edits someone else’s comment');
  ok(deny(await rpc(colet, {op: 'commit', writes: [{op: 'set', path: 'checkin/we-build', data: Object.assign({}, before.d, {_id: undefined, byEmail: 'cole@example.org'})}]})), 'rules: a commenter can’t save the check-in');
  ok(deny(await rpc(colet, {op: 'commit', writes: [{op: 'set', path: 'changes/x1', data: {kind: 'edit', what: 'x', byEmail: 'cole@example.org'}}]})), 'rules: a commenter logs only comments');
  ok(deny(await rpc(vt, {op: 'commit', writes: [{op: 'set', path: 'comments/x2', data: {thread: RHYTHM, kind: 'comment', text: 'hi', byEmail: 'vera@example.org'}}]})), 'rules: view only can’t comment');
  ok(!(await vera.$(`[data-thr-input]`)), 'view only: no comment box to type in');

  // Reviewer
  const rita = await newPage('rita'); await signIn(rita, 'rita@example.org'); await hubReady(rita);
  await rita.goto(APP + '/checkin/#we-build'); await rita.waitForSelector('.acc'); await rita.waitForTimeout(900);
  ok(await rita.$eval('#b-rhythm', e => e.readOnly) && !(await rita.$eval('[data-act="yn"][data-t="basic"][data-id="rhythm"][data-v="yes"]', e => e.disabled)), 'reviewer: values locked, Yes and No on');
  await rita.click('[data-act="yn"][data-t="basic"][data-id="rhythm"][data-v="yes"]'); await rita.waitForTimeout(1800);
  let after = await ciNow();
  ok(after.p.basics.rhythm.verdict === 'yes' && after.p.basics.rhythm.v === before.p.basics.rhythm.v && after.d.byEmail === 'rita@example.org', 'reviewer: Yes is saved, the value isn’t touched', after.p.basics.rhythm);
  const tamper = JSON.parse(JSON.stringify(after.p)); tamper.basics.rhythm.v = 'HACKED'; tamper.basics.rhythm.verdict = 'no'; tamper.name = 'Renamed';
  const rt = await tokenOf(rita);
  const tr = await rpc(rt, {op: 'call', name: 'reviewSave', data: {key: 'we-build', kind: 'autosave', programId: 'we-build', programName: 'W.E. Build', phase: 'intake', profile: tamper, meta: {status: 'progress'}}});
  after = await ciNow();
  ok(!tr.error && after.p.basics.rhythm.v === before.p.basics.rhythm.v && after.p.name === before.p.name && after.p.basics.rhythm.verdict === 'no', 'reviewSave applies only answers, whatever the page sends');
  const ctr = await rpc(colet, {op: 'call', name: 'reviewSave', data: {key: 'we-build', profile: tamper}});
  ok(ctr.error && ctr.error.code === 'permission-denied', 'functions: a commenter can’t use reviewSave');
  const nr = await rpc(rt, {op: 'call', name: 'reviewSave', data: {key: 'build-up:tracking', kind: 'autosave', programId: 'build-up', programName: 'Build Up', phase: 'tracking', profile: {}, meta: {status: 'progress'}}});
  ok(!nr.error && (await dump('checkin')).some(d => d._id === 'build-up:tracking' && JSON.parse(d.profile).basics), 'reviewSave starts from the draft when nobody has saved yet');
  await rita.reload(); await rita.waitForSelector('.acc'); await rita.waitForTimeout(900);
  await rita.click('[data-act="sec"][data-sec="confirm"]'); await rita.waitForSelector('#cf-name');
  ok(!(await rita.$eval('#cf-name', e => e.readOnly)), 'reviewer: can fill in the final answer');
  await rita.fill('#cf-name', 'Rita Reviewer'); await rita.fill('#cf-role', 'BiT lead');
  await rita.click('[data-act="confirm"][data-v="yes"]');
  const fin = await until(async () => (await dump('finals')).find(f => f.app === 'checkin' && f.byEmail === 'rita@example.org'));
  after = await ciNow();
  ok(fin && fin.answer === 'yes' && JSON.parse(after.d.meta).status === 'confirmed' && after.p.basics.rhythm.v === before.p.basics.rhythm.v, 'reviewer: final Yes saved, values unchanged');
  await rita.evaluate(() => BIT.flushChanges());
  const rch = (await dump('changes')).filter(c => c.byEmail === 'rita@example.org');
  ok(rch.length && rch.every(c => ['answer', 'final', 'comment'].includes(c.kind)), 'reviewer: the log shows only answers and the final answer', rch.map(c => c.kind + ' ' + c.what).slice(0, 5));
  await rita.goto(APP + '/setup/#we-build'); await rita.waitForSelector('#form .rec'); await rita.waitForTimeout(1500);
  await rita.click('[data-act="open-all"]');
  ok(await rita.$eval('[data-bind="f|cohort:we-build-c5|capacity"]', e => e.readOnly), 'reviewer: setup values locked');
  const capBefore = (await dump('setup')).find(r => r.tab === 'Cohort' && r.id === 'we-build-c5');
  await rita.click('[data-act="yn"][data-k="cohort:we-build-c5|capacity"][data-v="yes"]'); await rita.waitForTimeout(2200);
  const ans = (await dump('setup')).filter(r => r.tab === 'BiT Answers' && r.byEmail === 'rita@example.org');
  const capAfter = (await dump('setup')).find(r => r.tab === 'Cohort' && r.id === 'we-build-c5');
  ok(ans.length >= 1 && JSON.stringify(capAfter.v) === JSON.stringify(capBefore.v) && capAfter.byEmail === capBefore.byEmail, 'reviewer: setup Yes saved as a BiT Answers row, the record untouched', ans.length);
  ok(deny(await rpc(rt, {op: 'commit', writes: [{op: 'set', path: 'setup/' + capAfter._id, data: Object.assign({}, capAfter, {_id: undefined, byEmail: 'rita@example.org'})}]})), 'rules: a reviewer can’t change a setup record');
  // a comment on a setup field, from the reviewer
  await rita.click('[data-act="cmt"][data-k="cohort:we-build-c5|capacity"]');
  await rita.waitForSelector('[data-thr="setup|cohort:we-build-c5|capacity"] [data-thr-input]');
  await rita.fill('[data-thr="setup|cohort:we-build-c5|capacity"] [data-thr-input]', 'Capacity is 15 only if the second cohort runs.'); await rita.click('[data-thr="setup|cohort:we-build-c5|capacity"] [data-thr-post]');
  const sc = await until(async () => (await dump('comments')).find(c => c.thread === 'setup|cohort:we-build-c5|capacity'));
  ok(sc && /Capacity/.test(sc.what) && sc.app === 'setup', 'setup comment saved with the field’s name', sc && sc.what);
  await rita.waitForSelector('[data-thr="setup|cohort:we-build-c5|capacity"] .bit-thr-c');
  ok(/Comment · 1/.test(await rita.textContent('[data-thr-count="setup|cohort:we-build-c5|capacity"]')), 'your own comment shows in the thread and the count');
  await rita.screenshot({path: path.join(os.tmpdir(), 'fb-setup-thread.png')});
  // Option lists
  const AWARD = 'program-type~Award';
  await gabe.goto(APP + '/lists/#l-program-type'); await gabe.waitForSelector('#l-program-type table');
  await gabe.selectOption(`select[data-row="${AWARD}"][data-h="Status"]`, 'Retired');
  const aw = await until(async () => { const r = (await dump('setup')).find(x => x._id === AWARD); return r && r.v[r.h.indexOf('Status')] === 'Retired' ? r : null; });
  ok(!!aw && aw.byEmail === 'gabe@example.org', 'option lists: an editor retires an option');
  await gabe.fill('[data-add="Program Type"] input', 'Venture studio'); await gabe.click('[data-add="Program Type"] button');
  ok(!!(await until(async () => (await dump('setup')).find(x => x._id === 'program-type~Venture%20studio'))), 'option lists: an editor adds one');
  ok((await dump('changes')).some(c => c.where === 'Option lists' && /Award · Status/.test(c.what) && c.to === 'Retired') || (await gabe.evaluate(() => BIT.flushChanges()), (await dump('changes')).some(c => c.where === 'Option lists' && /Award · Status/.test(c.what))), 'option lists: changes are logged');
  await gabe.click('h1'); await gabe.waitForFunction(() => /10 options/.test(document.querySelector('#l-program-type .head').textContent) && document.querySelector('#l-program-type tr.retired'));
  ok(true, 'option lists: the table catches up once you leave the box');
  await gabe.screenshot({path: path.join(os.tmpdir(), 'fb-lists.png'), fullPage: false});
  await vera.goto(APP + '/lists/'); await vera.waitForSelector('#lists table');
  ok((await vera.$$('#lists select, #lists input, #lists textarea')).length === 0, 'option lists: view only reads them');
  ok(deny(await rpc(colet, {op: 'commit', writes: [{op: 'set', path: 'setup/' + AWARD, data: Object.assign({}, aw, {_id: undefined, byEmail: 'cole@example.org'})}]})), 'rules: a commenter can’t change an option list');
  await chris.goto(APP + '/setup/#we-build'); await chris.waitForSelector('#form .rec'); await chris.waitForTimeout(1200);
  await chris.click('[data-act="open-all"]');
  await chris.click('[data-combo="program:we-build|type"]'); await chris.waitForSelector('#cb-list:not([hidden]) .cbo');
  const pt = await chris.$$eval('#cb-list .cbo', l => l.map(e => e.textContent.trim()));
  await chris.keyboard.press('Escape');
  ok(!pt.some(t => /^Award/.test(t)) && pt.some(t => /^Venture studio/.test(t)), 'program setup’s dropdown follows the edited list', pt.slice(0, 12));
  await gabe.goto(APP + '/setup/#we-build'); await gabe.waitForSelector('#head > #isbar'); await gabe.waitForSelector('#form .rec');
  ok(!(await gabe.$('#isbar a[href$="/admin/"]')) && await gabe.$eval('#isbar a[aria-current=page]', a => a.getAttribute('href')) === '/bit/setup/', 'setup: the links are there, without Admin for an editor');
  ok(await gabe.$$eval('a[href^="/"]', l => l.every(a => ['/', '/?signout=1'].includes(a.getAttribute('href')) || a.getAttribute('href').indexOf('/bit/') === 0)), 'setup: every link stays inside /bit, except the hub and Sign out');
  ok(await gabe.$eval('#isbar a.isb-home', a => a.getAttribute('href')) === '/', 'setup: the first link goes back to the IS hub');
  await gabe.screenshot({path: path.join(os.tmpdir(), 'fb-setup-nav.png')});
  await gabe.evaluate(() => window.scrollTo(0, 600)); await gabe.waitForTimeout(200);
  ok(await gabe.evaluate(() => document.querySelector('#head').getBoundingClientRect().top) <= 1 && await gabe.evaluate(() => Math.abs(document.querySelector('#isbar').getBoundingClientRect().top)) <= 1, 'setup: its own bar, with the IS bar in it, still sticks to the top when scrolled');
  await gabe.click('#isbar .isb-crumbs a[href="/bit/"]'); await gabe.waitForURL(APP + '/'); await gabe.waitForSelector('#bh-hi');
  ok(true, 'setup: BiT home goes back to the BiT home page');
  await gabe.goto(APP + '/changes/?kind=comment'); await gabe.waitForSelector('.ch');
  ok((await gabe.$$eval('.ch .chip.k-comment', l => l.length)) >= 3, 'What changed lists the comments');

  /* ------------------------------------------------------------ the report sheet */
  await chris.goto(APP + '/admin/#export'); await chris.waitForSelector('#eForm');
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
  ok(sh.values['Nos and comments'].some(r => r[2] === 'Comment, resolved' && /spring now \(since 2025\)/.test(r[3]) && /Gabe Smith/.test(r[3])), 'report: a resolved thread, every comment with its author');
  ok(sh.values['Still open'].some(r => /Comments on .*Capacity/.test(r[2])), 'report: an open thread is still open');
  const cfg = (await dump('config')).find(c => c._id === 'export');
  ok(cfg.lastExportAt && cfg.url === `https://docs.google.com/spreadsheets/d/${SHEET_OK}/edit` && !cfg.lastError, 'export status saved', cfg.url);

  // every 15 minutes: only when something changed
  await j(FB + '/__test__/run', {name: 'exportScheduled'});
  const cfg2 = (await dump('config')).find(c => c._id === 'export');
  ok(cfg2.lastExportAt === cfg.lastExportAt, 'scheduled export skips when nothing changed');
  await chris.goto(APP + '/checkin/#we-build'); await chris.waitForSelector('.acc');
  await chris.fill('#b-rhythm', 'monthly'); await chris.keyboard.press('Escape'); await chris.waitForTimeout(1600);
  await chris.evaluate(() => BIT.flushChanges());
  await j(FB + '/__test__/run', {name: 'exportScheduled'});
  const cfg3 = (await dump('config')).find(c => c._id === 'export');
  ok(cfg3.lastExportAt > cfg.lastExportAt && cfg3.lastExportBy === 'every 15 minutes', 'scheduled export runs after a change');

  /* ------------------------------------------------------------ download */
  await gabe.goto(APP + '/'); await gabe.waitForSelector('#dl');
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
  const eveDoc = await rpc(et, {op: 'call', name: 'getDoc', data: {section: 'bit', slug: 'intake-review-handbook'}});
  ok(eveDoc.error && eveDoc.error.code === 'permission-denied' && !eveDoc.data, 'functions: signed in but not on the list gets no document');
  const gDoc = await rpc(gt, {op: 'call', name: 'getDoc', data: {section: 'bit', slug: 'intake-review-handbook'}});
  ok(gDoc.data && /<title>Intake &amp; Review Handbook<\/title>/.test(gDoc.data.html), 'functions: someone on the list gets the document');
  const nope = await rpc(gt, {op: 'call', name: 'getDoc', data: {section: 'bit', slug: '..-..-docs'}});
  ok(nope.error && nope.error.code === 'not-found', 'functions: only documents in the list, by name');
  await gabe.goto(APP + '/docs/no-such-thing/'); await gabe.waitForSelector('#box h2');
  ok(/no document here/.test(await gabe.textContent('#box h2')), 'an unknown document says so');
  await gabe.goto(FB + '/'); await hubReady(gabe);
  await gabe.click('#is-hub a[href="/bit/docs/intake-review-handbook/"]');
  await gabe.waitForFunction(() => document.title === 'Intake & Review Handbook', null, {timeout: 20000});
  ok(/\/bit\/docs\/intake-review-handbook\/$/.test(gabe.url()), 'from the hub, a handbook opens at its own address');
  await gabe.goBack(); await hubReady(gabe);
  ok(true, 'and Back returns to the hub');

  /* ------------------------------------------------------------ signing in: other paths */
  const out = await newPage('out');
  await out.goto(APP + '/changes/?program=we-build&fake');
  await out.waitForURL(/\/\?next=/);
  ok(/next=%2Fbit%2Fchanges%2F%3Fprogram%3Dwe-build/.test(out.url()), 'signed out: sent to sign in, keeping where you were going', out.url());
  await out.fill('#email', 'gabe@example.org'); await out.click('#f button[type=submit]'); await out.waitForSelector('#again');
  await out.goto(await linkFor('gabe@example.org'));
  await out.waitForURL(/\/bit\/changes\/\?program=we-build/);
  await out.waitForSelector('.ch');
  ok(await out.inputValue('#fProg') === 'we-build', 'after the link: back on What changed, filtered');
  // the link opened in a different browser
  const ask = await newPage('ask'); await ask.goto(APP + '/?fake'); await ask.fill('#email', 'gabe@example.org'); await ask.click('#f button[type=submit]'); await ask.waitForSelector('#again');
  const other = await newPage('other'); await other.goto(await linkFor('gabe@example.org'));
  await other.waitForSelector('#f'); ok(/Confirm your email/.test(await other.textContent('.door h2')), 'link opened elsewhere asks for the email');
  await other.fill('#email', 'chris@example.org'); await other.click('#f button[type=submit]');
  await other.waitForFunction(() => /isn’t the address/.test(((document.querySelector('#msg') || {}).textContent || '')));
  ok(true, 'the wrong address is refused');
  await other.fill('#email', 'gabe@example.org'); await other.click('#f button[type=submit]');
  await other.waitForURL(u => u.pathname === '/bit/'); await other.waitForSelector('#bh-hi');
  ok(/Hi Gabe/.test(await other.textContent('#bh-hi')), 'the right one signs in, and lands where the link was asked for (BiT home)');
  const used = await newPage('used'); await used.goto(await linkFor('gabe@example.org')); await used.waitForSelector('#f');
  // the same browser profile has no saved email, so it asks; the code was already used
  await used.fill('#email', 'gabe@example.org'); await used.click('#f button[type=submit]');
  await used.waitForFunction(() => /expired or was already used/.test(((document.querySelector('#msg') || {}).textContent || '')));
  ok(true, 'a used link says so');
  // sign out
  await gabe.goto(APP + '/'); await gabe.waitForSelector('#isbar [data-isbar-signout]'); await gabe.click('#isbar [data-isbar-signout]');
  await gabe.waitForSelector('#email'); ok(true, 'sign out goes back to sign in');

  /* ------------------------------------------------------------ phone width */
  const ph = await newPage('phone', {viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true});
  await ph.goto(FB + '/?fake'); await ph.evaluate(t => localStorage.setItem('fake:auth', t), await chris.evaluate(() => localStorage.getItem('fake:auth')));
  await ph.goto(FB + '/'); await hubReady(ph);
  ok(await ph.evaluate(() => document.documentElement.scrollWidth) <= 390, 'phone: the hub fits');
  await ph.screenshot({path: path.join(os.tmpdir(), 'fb-phone-hub.png'), fullPage: true});
  for (const p of ['/', '/changes/', '/admin/', '/docs/participation-handbook/']) {
    await ph.goto(APP + p); await ph.waitForTimeout(p.includes('docs') ? 2500 : 1200);
    const row = await ph.evaluate(() => { const c = document.querySelector('#isbar .isb-crumbs'), w = document.querySelector('#isbar .isb-who'); return !w || Math.abs(c.getBoundingClientRect().top - w.getBoundingClientRect().top) < 8; });
    ok(row, `phone: ${p}: the trail and Sign out share the bar’s first line`);
    const sw = await ph.evaluate(() => document.documentElement.scrollWidth);
    ok(sw <= 390, `phone: ${p} fits`, sw);
    await ph.screenshot({path: path.join(os.tmpdir(), 'fb-phone' + p.replace(/\//g, '_') + '.png'), fullPage: !p.includes('docs')});
  }
  for (const [p, n] of [['/', 'home'], ['/changes/', 'changes'], ['/admin/', 'admin']]) { await chris.goto(APP + p); await chris.waitForTimeout(1200); await chris.screenshot({path: path.join(os.tmpdir(), 'fb-desk-' + n + '.png'), fullPage: true}); }
  const dk = await newPage('dark', {colorScheme: 'dark'}); await dk.goto(FB + '/?fake'); await dk.evaluate(t => localStorage.setItem('fake:auth', t), await chris.evaluate(() => localStorage.getItem('fake:auth')));
  await dk.goto(APP + '/changes/'); await dk.waitForSelector('.ch'); await dk.screenshot({path: path.join(os.tmpdir(), 'fb-dark-changes.png')});

  ok(!errs.length, 'no page errors', errs.slice(0, 8));
  await b.close();
  servers.forEach(s => s.kill());
  console.log(fails ? `\n${fails} failed` : '\nall passed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); stopAll(); process.exit(2); });
