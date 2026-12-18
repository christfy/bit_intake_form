/* The IS bar: one strip across the top of every page on the site, so you can always tell where you are and get back.
 *   left    IS Hub / Build in Tulsa / this page   (each step back is a link)
 *   middle  BiT's pages, with this one marked     (on BiT's pages, its forms, documents and guides)
 *   right   who's signed in, and Sign out
 * Self-contained: it draws with the page's own colour tokens when it has them (--sh-* on the site, the forms and the
 * handbooks; --ink, --sheet … on the guides), so it follows each page's light or dark theme, and falls back to light.
 * Used in the browser (window.ISBAR) and by tools/build-firebase.js, which bakes it into the guides (module.exports).
 *
 *   ISBAR.html({section, page, here, me, admin, signOut, mode})
 *     section  'bit', or nothing on the hub itself
 *     page     the current page's name (the last step), or nothing on a section's home
 *     here     which of the section's links is this page ('/checkin/', '/#handbooks' …)
 *     admin    show Admin (on a section's pages, and on the hub)
 *     me       {name, role, roleName} when someone is signed in
 *     mode     'sticky' (default), 'flow' (scrolls away with the page) or 'inhead' (inside a page's own sticky header)
 *   ISBAR.mount(opts, {into, before, onSignOut}) draws it into the page, replacing any bar already there.
 */
(function (G) {
  'use strict';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const base = () => String((G && G.BIT_BASE) || '/bit').replace(/\/+$/, '');
  const SECTIONS = {
    bit: {
      title: 'Build in Tulsa', short: 'BiT', home: () => base() + '/',
      links: admin => [['/#handbooks', 'Handbooks'], ['/checkin/', 'Check-in'], ['/setup/', 'Program setup'], ['/changes/', 'What changed'], ['/suggestions/', 'Suggestions'], ['/versions/', 'Versions'], ['/lists/', 'Option lists'], ['/guide/', 'Guide']].concat(admin ? [['/admin/', 'Admin']] : [])
    }
  };
  // BiT's page names, for the last step of the trail
  const PAGES = {'/checkin/': 'Check-in form', '/setup/': 'Program setup', '/changes/': 'What changed', '/suggestions/': 'Suggestions', '/versions/': 'Versions', '/lists/': 'Option lists', '/guide/': 'Guide', '/admin/': 'Admin'};

  function html(o) {
    o = o || {};
    const sec = o.section && SECTIONS[o.section], mode = o.mode || 'sticky';
    const sep = '<span class="isb-sep" aria-hidden="true">/</span>';
    const atHub = !sec, atHome = sec && !o.page;
    const crumbs = [
      atHub ? `<span class="isb-home isb-cur"><i class="isb-mark" aria-hidden="true">IS</i><span class="isb-l">IS Hub</span></span>`
            : `<a class="isb-home" href="/" title="IS Hub: everything the Integrated Strategies team keeps"><i class="isb-mark" aria-hidden="true">IS</i><span class="isb-l">IS Hub</span></a>`
    ];
    if (sec) crumbs.push(sep, atHome ? `<span class="isb-cur"><span class="isb-l">${esc(sec.title)}</span><span class="isb-s">${esc(sec.short)}</span></span>`
                                     : `<a href="${esc(sec.home())}"><span class="isb-l">${esc(sec.title)}</span><span class="isb-s">${esc(sec.short)}</span></a>`);
    if (sec && o.page) crumbs.push(sep, `<span class="isb-cur isb-page" title="${esc(o.page)}">${esc(o.page)}</span>`);
    // On a section's pages: that section's pages. On the hub: each section, and Admin for admins (it lives under BiT for now).
    const list = sec ? sec.links(o.admin).map(([h, t]) => [base() + h, t, h === o.here])
      : Object.keys(SECTIONS).map(k => [SECTIONS[k].home(), SECTIONS[k].title, false]).concat(o.admin ? [[base() + '/admin/', 'Admin', false]] : []);
    const links = list.length && (sec || o.me) ? `<div class="isb-links" aria-label="${esc(sec ? sec.title + ' pages' : 'Sections')}">${list.map(([h, t, cur]) =>
      `<a href="${esc(h)}"${cur ? ' aria-current="page"' : ''}>${esc(t)}</a>`).join('')}</div>` : '';
    const me = o.me;
    const who = me && me.name ? `<div class="isb-who"><b>${esc(me.name)}</b>${me.role && me.role !== 'editor' ? `<span class="isb-role">${esc(me.roleName || me.role)}</span>` : ''}${o.signOut === false ? '' : '<a href="/?signout=1" data-isbar-signout>Sign out</a>'}</div>` : '';
    return `<div class="isbar isb-${mode}" id="isbar" role="navigation" aria-label="Where you are"><div class="isb-in">` +
      `<div class="isb-crumbs">${crumbs.join('')}</div>${links}${who}</div></div>`;
  }

  const CSS = `
.isbar{--isb-bg:var(--sh-sheet,var(--sheet,#fff));--isb-ink:var(--sh-ink,var(--ink,#141d27));--isb-ink2:var(--sh-ink-2,var(--ink2,#44515e));--isb-ink3:var(--sh-ink-3,var(--ink3,#5c6875));--isb-rule:var(--sh-rule,var(--rule,#d7dde4));--isb-hover:var(--sh-sheet-3,var(--sheet3,#e7ebf0));--isb-acc:var(--sh-accent-ink,var(--acc-ink,#2347a6));--isb-acc-soft:var(--sh-accent-soft,var(--acc-soft,#e3e9fa));--isb-font:var(--sh-f-body,var(--f-body,"DM Sans",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif));--isb-display:var(--sh-f-display,var(--f-display,"Archivo","DM Sans",system-ui,sans-serif));
  display:block;position:sticky;top:0;z-index:70;margin:0;background:var(--isb-bg);border-bottom:1px solid var(--isb-rule);color:var(--isb-ink2);font:500 13px/1.3 var(--isb-font);padding-top:env(safe-area-inset-top,0px);text-align:left;-webkit-text-size-adjust:100%}
.isbar *{box-sizing:border-box;margin:0}
.isbar.isb-flow{position:relative;top:auto;z-index:60}
.isbar.isb-inhead{position:relative;top:auto;z-index:auto;padding-top:0;background:transparent}
.isbar .isb-in{display:flex;flex-wrap:wrap;align-items:center;gap:0 14px;min-height:46px;max-width:var(--isb-max,none);margin:0 auto;padding-left:max(16px,env(safe-area-inset-left,0px));padding-right:max(16px,env(safe-area-inset-right,0px))}
.isbar .isb-crumbs{display:flex;align-items:center;gap:1px;min-width:0;flex:0 1 auto;white-space:nowrap}
.isbar .isb-crumbs a,.isbar .isb-cur{display:inline-flex;align-items:center;gap:8px;padding:6px 8px;border-radius:8px;color:var(--isb-ink2);font-weight:600;text-decoration:none;min-width:0}
.isbar .isb-crumbs a:hover{background:var(--isb-hover);color:var(--isb-ink)}
.isbar .isb-crumbs a:focus-visible,.isbar .isb-links a:focus-visible,.isbar .isb-who a:focus-visible{outline:2px solid var(--isb-acc);outline-offset:1px}
.isbar .isb-cur{color:var(--isb-ink);font-weight:700}
.isbar .isb-page{display:block;overflow:hidden;text-overflow:ellipsis;max-width:34ch}
.isbar .isb-home{margin-left:-8px}
.isbar .isb-home .isb-l{color:inherit}
.isbar .isb-mark{width:24px;height:24px;border-radius:7px;background:var(--isb-ink);color:var(--isb-bg);font:800 10.5px/1 var(--isb-display);letter-spacing:.02em;font-style:normal;display:inline-flex;align-items:center;justify-content:center;flex:none}
.isbar .isb-sep{color:var(--isb-ink3);opacity:.6;padding:0 1px;font-weight:400}
.isbar .isb-s{display:none}
/* the section's pages: a row of their own under the trail, so nothing is cut short however many there are */
.isbar .isb-links{order:3;flex:1 1 100%;display:flex;align-items:center;gap:2px;min-width:0;overflow-x:auto;scrollbar-width:none;margin:0 -9px;padding:0 0 6px}
.isbar .isb-crumbs{min-height:46px}
.isbar .isb-links::-webkit-scrollbar{display:none}
.isbar .isb-links a{padding:6px 9px;border-radius:7px;color:var(--isb-ink2);font-weight:600;white-space:nowrap;text-decoration:none}
.isbar .isb-links a:hover{background:var(--isb-hover);color:var(--isb-ink)}
.isbar .isb-links a[aria-current=page]{background:var(--isb-acc-soft);color:var(--isb-acc)}
.isbar .isb-n{display:inline-flex;align-items:center;justify-content:center;min-width:18px;height:18px;margin-left:6px;padding:0 5px;border-radius:999px;background:var(--isb-acc);color:var(--isb-bg);font-size:11px;font-weight:750;line-height:1;vertical-align:1px}
.isbar .isb-here{margin-left:auto;display:flex;align-items:center;gap:0;padding:3px 10px 3px 4px;border-radius:999px;background:var(--isb-acc-soft);color:var(--isb-acc);font-size:12.5px;font-weight:650;white-space:nowrap;flex:none}
.isbar .isb-here + .isb-who{margin-left:12px}
.isbar .isb-av{--h:210;width:24px;height:24px;border-radius:50%;margin-right:-6px;border:2px solid var(--isb-bg);background:hsl(var(--h) 55% 42%);color:#fff;font-size:10px;font-weight:750;display:inline-flex;align-items:center;justify-content:center;letter-spacing:.02em}
.isbar .isb-here-t{margin-left:12px}
.isbar .isb-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.isbar .isb-who{margin-left:auto;display:flex;align-items:center;gap:8px;white-space:nowrap;color:var(--isb-ink3);flex:none}
.isbar .isb-who b{color:var(--isb-ink2);font-weight:650}
.isbar .isb-role{font-size:11px;font-weight:700;padding:2px 8px;border-radius:999px;background:var(--isb-acc-soft);color:var(--isb-acc)}
.isbar .isb-who a{color:var(--isb-ink3);text-decoration:underline;text-underline-offset:3px;padding:6px 2px;font-weight:500}
.isbar .isb-who a:hover{color:var(--isb-ink)}
@media (max-width:1040px){
  .isbar .isb-in{column-gap:10px}
  .isbar .isb-links{margin-right:-16px;padding-right:16px}
}
@media (max-width:640px){
  .isbar .isb-crumbs{min-height:44px}
  .isbar .isb-l{display:none}
  .isbar .isb-s{display:inline}
  .isbar .isb-home .isb-l{display:none}
  .isbar .isb-who b{display:none}
  .isbar .isb-here-t{display:none}
  .isbar .isb-here{padding:3px 10px 3px 4px}
  .isbar .isb-crumbs{flex:1 1 0}                 /* the trail gives way first: the page's name shortens, Sign out stays on the line */
  .isbar .isb-page{max-width:none}
}
@media print{.isbar{display:none}}`;

  function mount(o, at) {
    at = at || {};
    const d = G.document;
    if (!d.getElementById('isbar-css')) { const st = d.createElement('style'); st.id = 'isbar-css'; st.textContent = CSS; d.head.appendChild(st); }
    const old = d.getElementById('isbar'); if (old) old.remove();
    const box = d.createElement('div'); box.innerHTML = html(o);
    const bar = box.firstElementChild;
    const into = at.into || d.body;
    into.insertBefore(bar, at.before !== undefined ? at.before : into.firstChild);
    const so = bar.querySelector('[data-isbar-signout]');
    if (so && at.onSignOut) so.addEventListener('click', e => { e.preventDefault(); at.onSignOut(); });
    // On a phone the links scroll sideways: bring the page you're on into view
    const row = bar.querySelector('.isb-links'), cur = row && row.querySelector('[aria-current]');
    if (cur && cur.offsetLeft + cur.offsetWidth > row.clientWidth) row.scrollLeft = cur.offsetLeft - 24;
    return bar;
  }

  const ISBAR = {html, CSS, mount, PAGES, SECTIONS, esc};
  if (G && G.document) G.ISBAR = ISBAR;
  if (typeof module === 'object' && module.exports) module.exports = ISBAR;
})(typeof window !== 'undefined' ? window : globalThis);
