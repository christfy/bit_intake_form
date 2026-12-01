// Builds a single self-contained preview of the check-in (drafts embedded, nothing sent anywhere)
// for a private Claude artifact or for opening straight from disk. Also refreshes the two guides beside their pages:
// guide/bit-checkin-guide.html -> public/checkin/guide.html, guide/bit-setup-guide.html -> public/setup/guide.html.
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
let html = fs.readFileSync(path.join(ROOT, 'public', 'checkin', 'index.html'), 'utf8');
const data = fs.readFileSync(path.join(ROOT, 'data', 'programs.json'), 'utf8');
const seed = `<script id="seed" type="application/json">${JSON.stringify(JSON.parse(data)).replace(/</g, '\\u003c')}</script>\n`;
const i = html.indexOf('<script>\n(() => {');
if (i < 0) throw new Error('app script not found');
html = html.slice(0, i) + seed + html.slice(i);
// The artifact host adds its own document skeleton, charset and viewport.
const forArtifact = process.argv.includes('--artifact');
if (forArtifact) {
  html = html
    .replace(/<!doctype html>\s*/i, '')
    .replace(/<html[^>]*>\s*/i, '').replace(/<\/html>\s*$/i, '')
    .replace(/<head>\s*/i, '').replace(/<\/head>\s*/i, '')
    .replace(/<meta charset="utf-8">\s*/i, '')
    .replace(/<meta name="viewport"[^>]*>\s*/i, '')
    .replace(/<body>\s*/i, '').replace(/<\/body>\s*/i, '');
}
const out = path.join(ROOT, 'dist', forArtifact ? 'bit-intake-review.html' : 'bit-intake-review-offline.html');
fs.mkdirSync(path.dirname(out), {recursive: true});
fs.writeFileSync(out, html);
console.log('wrote', out, (html.length / 1024).toFixed(1) + 'KB');

// The guides live in guide/ as artifact pages (no skeleton). Vercel serves a copy beside each page, which needs its own.
const wrap = guide => '<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">\n' +
  guide.replace(/(<\/style>)/, '$1\n</head>\n<body>') + '\n</body>\n</html>\n';
[['bit-checkin-guide.html', ['checkin', 'guide.html']], ['bit-setup-guide.html', ['setup', 'guide.html']]].forEach(([src, dest]) => {
  const from = path.join(ROOT, 'guide', src);
  if (!fs.existsSync(from)) return;
  const to = path.join(ROOT, 'public', ...dest);
  fs.writeFileSync(to, wrap(fs.readFileSync(from, 'utf8')));
  console.log('wrote', to);
});
// The old address of the check-in guide, from before the home page
fs.writeFileSync(path.join(ROOT, 'public', 'guide.html'), '<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<title>BiT Check-in Guide</title>\n<meta http-equiv="refresh" content="0; url=/checkin/guide.html">\n<meta name="robots" content="noindex,nofollow">\n</head>\n<body>\n<p>The guide moved to <a href="/checkin/guide.html">/checkin/guide.html</a>.</p>\n</body>\n</html>\n');
console.log('wrote', path.join(ROOT, 'public', 'guide.html'), '(redirect)');
