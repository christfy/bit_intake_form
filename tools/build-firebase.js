// Builds the Firebase site and functions from the same sources Vercel serves, so there is one copy of each page.
//   firebase/web/            the IS hub: its home page, which signs people in (firebase/root/index.html), the page
//                            that opens a document (firebase/root/docs/), and the scripts and styles every page shares
//                            (firebase/site/js, firebase/site/css)
//   firebase/web/bit/        Build in Tulsa: BiT's home, What changed, option lists and admin (firebase/site/*), plus the
//                            check-in and setup pages from public/, with the Firebase script added to their <head>
//   firebase/functions/      gets report.js, the two draft files, and the documents (firebase/docs), which are served
//                            only through the getDoc function, never as files on the website
// Runs before every `firebase deploy` (see firebase/firebase.json). Run it by hand to check: node tools/build-firebase.js
//
// BASE is where BiT lives on the domain: /bit, so is.tulsaforyou.com/bit/. If it changes, change the redirects and the
// docs rewrite in firebase/firebase.json too.
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..'), FB = path.join(ROOT, 'firebase'), WEB = path.join(FB, 'web'), FN = path.join(FB, 'functions');
const BASE = (process.env.BIT_BASE || '/bit').replace(/\/+$/, '');
if (!/^(\/[a-z0-9][a-z0-9-]*)+$/.test(BASE)) throw new Error(`BIT_BASE "${BASE}": use a path like /bit`);
const APP = path.join(WEB, ...BASE.split('/').filter(Boolean));

const copyDir = (from, to, skip) => {
  fs.mkdirSync(to, {recursive: true});
  fs.readdirSync(from, {withFileTypes: true}).forEach(d => {
    if (skip && skip.includes(d.name)) return;
    const a = path.join(from, d.name), b = path.join(to, d.name);
    if (d.isDirectory()) copyDir(a, b); else fs.copyFileSync(a, b);
  });
};
const walk = dir => fs.readdirSync(dir, {withFileTypes: true}).flatMap(d => d.isDirectory() ? walk(path.join(dir, d.name)) : [path.join(dir, d.name)]);
// Every page learns where BiT lives before anything else runs. It goes right after the viewport meta.
const BASE_TAG = `<script>window.BIT_BASE = ${JSON.stringify(BASE)};</script>\n`;
function afterViewport(src, add, name) {
  const at = src.indexOf('<meta name="viewport"');
  if (at < 0) throw new Error(`${name}: no viewport meta to put the scripts after`);
  const end = src.indexOf('>', at) + 1;
  return src.slice(0, end) + '\n' + add + src.slice(end);
}
// The guides link to the pages as /checkin/, /setup/ and "/": inside BiT, those are /bit/checkin/ …
const rebase = html => html
  .replace(/(\shref=")\/((?:checkin|setup|changes|lists|admin)\/[^"]*)"/g, `$1${BASE}/$2"`)
  .replace(/(\shref=")\/"/g, `$1${BASE}/"`);
// The guides are plain pages that anyone with the link can read. They get the IS bar baked in (no sign-in, so no name).
const ISBAR = require(path.join(FB, 'site', 'js', 'isbar.js'));
function withBar(html, page, here, name) {
  if (!/<\/head>/.test(html) || !/<body[^>]*>/.test(html)) throw new Error(`${name}: no <head> or <body> to put the IS bar in`);
  global.BIT_BASE = BASE;
  const bar = ISBAR.html({section: 'bit', page, here});
  delete global.BIT_BASE;
  return html.replace('</head>', `<style>${ISBAR.CSS}\n.isbar{--isb-max:1080px}</style>\n</head>`).replace(/<body[^>]*>/, m => m + '\n' + bar);
}
const tagPages = dir => walk(dir).filter(f => f.endsWith('.html')).forEach(f => fs.writeFileSync(f, afterViewport(fs.readFileSync(f, 'utf8'), BASE_TAG, path.relative(ROOT, f))));

fs.rmSync(WEB, {recursive: true, force: true});
// The hub, and what every page shares
copyDir(path.join(FB, 'root'), WEB);
copyDir(path.join(FB, 'site', 'js'), path.join(WEB, 'js'));
copyDir(path.join(FB, 'site', 'css'), path.join(WEB, 'css'));
// BiT
copyDir(path.join(FB, 'site'), APP, ['js', 'css']);
tagPages(WEB);

// The two forms: their own code decides how to save. This marks them as the Firebase build and loads the script that
// signs people in and answers their /api calls from Firestore. It has to come before the page's own script.
const HEAD = BASE_TAG + '<script>window.BIT_FIREBASE = true; try { sessionStorage.setItem("bitir:v2:code", JSON.stringify("firebase")); } catch (e) {}</script>\n' +
  '<script src="/js/isbar.js"></script>\n<script src="/js/model.js"></script>\n<script src="/js/report.js"></script>\n<script src="/js/xlsx.js"></script>\n<script src="/js/bit.js"></script>\n';
['checkin', 'setup'].forEach(dir => {
  const src = fs.readFileSync(path.join(ROOT, 'public', dir, 'index.html'), 'utf8');
  fs.mkdirSync(path.join(APP, dir), {recursive: true});
  fs.writeFileSync(path.join(APP, dir, 'index.html'), afterViewport(src, HEAD, `public/${dir}/index.html`));
  const guide = rebase(fs.readFileSync(path.join(ROOT, 'public', dir, 'guide.html'), 'utf8'));
  fs.writeFileSync(path.join(APP, dir, 'guide.html'), withBar(guide, dir === 'checkin' ? 'Check-in guide' : 'Program setup guide', '/' + dir + '/', `public/${dir}/guide.html`));
});

// The functions run the same report code as the download button, load the drafts from data/, and serve the documents
fs.copyFileSync(path.join(FB, 'site', 'js', 'report.js'), path.join(FN, 'report.js'));
fs.mkdirSync(path.join(FN, 'data'), {recursive: true});
['programs.json', 'setup-seed.json'].forEach(f => fs.copyFileSync(path.join(ROOT, 'data', f), path.join(FN, 'data', f)));
fs.rmSync(path.join(FN, 'docs'), {recursive: true, force: true});
copyDir(path.join(FB, 'docs'), path.join(FN, 'docs'));
const docs = JSON.parse(fs.readFileSync(path.join(FB, 'docs', 'docs.json'), 'utf8')).docs || [];
docs.forEach(d => { if (!fs.existsSync(path.join(FB, 'docs', d.file))) throw new Error(`firebase/docs/docs.json: ${d.slug} names ${d.file}, which isn't in firebase/docs`); });

console.log(`built firebase/web (${walk(WEB).length} files: the hub at /, BiT at ${BASE}/) and firebase/functions (report.js, data/, docs/ with ${docs.length} documents)`);
