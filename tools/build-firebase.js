// Builds the Firebase site and functions from the same sources Vercel serves, so there is one copy of each page.
//   firebase/web/            the site: firebase/site/* (home, What changed, admin, shared scripts) plus the check-in
//                            and setup pages from public/, with the Firebase script added to their <head>
//   firebase/functions/      gets report.js and the two draft files it needs
// Runs before every `firebase deploy` (see firebase/firebase.json). Run it by hand to check: node tools/build-firebase.js
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..'), FB = path.join(ROOT, 'firebase'), WEB = path.join(FB, 'web');

const copyDir = (from, to) => {
  fs.mkdirSync(to, {recursive: true});
  fs.readdirSync(from, {withFileTypes: true}).forEach(d => {
    const a = path.join(from, d.name), b = path.join(to, d.name);
    if (d.isDirectory()) copyDir(a, b); else fs.copyFileSync(a, b);
  });
};
fs.rmSync(WEB, {recursive: true, force: true});
copyDir(path.join(FB, 'site'), WEB);

// The two pages: their own code decides how to save. This marks them as the Firebase build and loads the script that
// signs people in and answers their /api calls from Firestore. It has to come before the page's own script.
const HEAD = '<script>window.BIT_FIREBASE = true; try { sessionStorage.setItem("bitir:v2:code", JSON.stringify("firebase")); } catch (e) {}</script>\n' +
  '<script src="/js/report.js"></script>\n<script src="/js/xlsx.js"></script>\n<script src="/js/bit.js"></script>\n';
['checkin', 'setup'].forEach(dir => {
  const src = fs.readFileSync(path.join(ROOT, 'public', dir, 'index.html'), 'utf8');
  const at = src.indexOf('<meta name="viewport"');
  if (at < 0) throw new Error(`public/${dir}/index.html: no viewport meta to put the Firebase script after`);
  const end = src.indexOf('>', at) + 1;
  fs.mkdirSync(path.join(WEB, dir), {recursive: true});
  fs.writeFileSync(path.join(WEB, dir, 'index.html'), src.slice(0, end) + '\n' + HEAD + src.slice(end));
  fs.copyFileSync(path.join(ROOT, 'public', dir, 'guide.html'), path.join(WEB, dir, 'guide.html'));
});
// Old links from before the home page
fs.copyFileSync(path.join(ROOT, 'public', 'guide.html'), path.join(WEB, 'guide.html'));

// The functions run the same report code as the download button, and load the drafts from these files
const FN = path.join(FB, 'functions');
fs.copyFileSync(path.join(FB, 'site', 'js', 'report.js'), path.join(FN, 'report.js'));
fs.mkdirSync(path.join(FN, 'data'), {recursive: true});
['programs.json', 'setup-seed.json'].forEach(f => fs.copyFileSync(path.join(ROOT, 'data', f), path.join(FN, 'data', f)));

const count = dir => fs.readdirSync(dir, {withFileTypes: true}).reduce((n, d) => n + (d.isDirectory() ? count(path.join(dir, d.name)) : 1), 0);
console.log(`built firebase/web (${count(WEB)} files) and firebase/functions (report.js, data/)`);
