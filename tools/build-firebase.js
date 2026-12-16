// Builds the Firebase site and functions from the same sources Vercel serves, so there is one copy of each page.
//   firebase/web/<base>/     the site: firebase/site/* (home, What changed, option lists, admin, shared scripts) plus the
//                            check-in and setup pages from public/, with the Firebase script added to their <head>
//   firebase/web/            the domain's own home page (firebase/root/: the Integrated Strategies home), plus small
//                            pages that send links from before the base (/checkin/#we-build …) to the same page in it
//   firebase/functions/      gets report.js and the two draft files it needs
// Runs before every `firebase deploy` (see firebase/firebase.json). Run it by hand to check: node tools/build-firebase.js
//
// The base is the path the app lives under on its domain: /bit-intake-form, so is.tulsaforyou.com/bit-intake-form/.
// To move it, change BASE here (or set BIT_BASE when building), deploy, and update MOVED_TO on Vercel. BIT_BASE= (empty)
// puts it back at the root.
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..'), FB = path.join(ROOT, 'firebase'), WEB = path.join(FB, 'web');
const BASE = (process.env.BIT_BASE !== undefined ? process.env.BIT_BASE : '/bit-intake-form').replace(/\/+$/, '');
if (BASE && !/^(\/[a-z0-9][a-z0-9-]*)+$/.test(BASE)) throw new Error(`BIT_BASE "${BASE}": use a path like /bit-intake-form`);
const APP = path.join(WEB, ...BASE.split('/').filter(Boolean));

const copyDir = (from, to) => {
  fs.mkdirSync(to, {recursive: true});
  fs.readdirSync(from, {withFileTypes: true}).forEach(d => {
    const a = path.join(from, d.name), b = path.join(to, d.name);
    if (d.isDirectory()) copyDir(a, b); else fs.copyFileSync(a, b);
  });
};
const walk = dir => fs.readdirSync(dir, {withFileTypes: true}).flatMap(d => d.isDirectory() ? walk(path.join(dir, d.name)) : [path.join(dir, d.name)]);
// Every page learns the base before anything else runs. It goes right after the viewport meta.
const BASE_TAG = `<script>window.BIT_BASE = ${JSON.stringify(BASE)};</script>\n`;
function afterViewport(src, add, name) {
  const at = src.indexOf('<meta name="viewport"');
  if (at < 0) throw new Error(`${name}: no viewport meta to put the scripts after`);
  const end = src.indexOf('>', at) + 1;
  return src.slice(0, end) + '\n' + add + src.slice(end);
}
// Links written into static HTML as /js/…, /css/…, /checkin/… and "/" point inside the app
const rebase = html => !BASE ? html : html
  .replace(/(\s(?:src|href)=")\/(js|css)\//g, `$1${BASE}/$2/`)
  .replace(/(\shref=")\/((?:checkin|setup|changes|lists|admin)\/[^"]*)"/g, `$1${BASE}/$2"`)
  .replace(/(\shref=")\/"/g, `$1${BASE}/"`);

fs.rmSync(WEB, {recursive: true, force: true});
copyDir(path.join(FB, 'site'), APP);
walk(APP).filter(f => f.endsWith('.html')).forEach(f => fs.writeFileSync(f, rebase(afterViewport(fs.readFileSync(f, 'utf8'), BASE_TAG, path.relative(ROOT, f)))));

// The two pages: their own code decides how to save. This marks them as the Firebase build and loads the script that
// signs people in and answers their /api calls from Firestore. It has to come before the page's own script.
const HEAD = BASE_TAG + '<script>window.BIT_FIREBASE = true; try { sessionStorage.setItem("bitir:v2:code", JSON.stringify("firebase")); } catch (e) {}</script>\n' +
  `<script src="${BASE}/js/report.js"></script>\n<script src="${BASE}/js/xlsx.js"></script>\n<script src="${BASE}/js/bit.js"></script>\n`;
['checkin', 'setup'].forEach(dir => {
  const src = fs.readFileSync(path.join(ROOT, 'public', dir, 'index.html'), 'utf8');
  fs.mkdirSync(path.join(APP, dir), {recursive: true});
  fs.writeFileSync(path.join(APP, dir, 'index.html'), afterViewport(src, HEAD, `public/${dir}/index.html`));
  fs.writeFileSync(path.join(APP, dir, 'guide.html'), rebase(fs.readFileSync(path.join(ROOT, 'public', dir, 'guide.html'), 'utf8')));
});

// Outside the base: the domain's home page, and the addresses people used before the base, which forward inside it
const forward = (to, keepPath) => `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex,nofollow"><title>BiT Intake &amp; Review</title>
<script>location.replace(${JSON.stringify(BASE)} + ${keepPath ? 'location.pathname' : JSON.stringify(to)} + location.search + location.hash);</script></head>
<body><p>This moved to <a href="${BASE}${to}">${BASE}${to}</a>.</p></body></html>\n`;
if (BASE) {
  copyDir(path.join(FB, 'root'), WEB);                     // the Integrated Strategies home page, at is.tulsaforyou.com/
  ['checkin', 'setup', 'changes', 'lists', 'admin'].forEach(dir => {
    fs.mkdirSync(path.join(WEB, dir), {recursive: true});
    fs.writeFileSync(path.join(WEB, dir, 'index.html'), forward(`/${dir}/`, true));
  });
  fs.writeFileSync(path.join(WEB, 'guide.html'), forward('/checkin/guide.html', false));
} else {
  fs.copyFileSync(path.join(ROOT, 'public', 'guide.html'), path.join(WEB, 'guide.html'));      // links from before the home page
}

// The functions run the same report code as the download button, and load the drafts from these files
const FN = path.join(FB, 'functions');
fs.copyFileSync(path.join(FB, 'site', 'js', 'report.js'), path.join(FN, 'report.js'));
fs.mkdirSync(path.join(FN, 'data'), {recursive: true});
['programs.json', 'setup-seed.json'].forEach(f => fs.copyFileSync(path.join(ROOT, 'data', f), path.join(FN, 'data', f)));

console.log(`built firebase/web (${walk(WEB).length} files, the app at ${BASE || '/'}) and firebase/functions (report.js, data/)`);
