/* ui.js: what the home, What changed and admin pages share: the top bar, times in Tulsa's time zone, and one change
 * drawn as a row (who, when, which program, what, was and now, what else it touches, a link back to it). */
(function () {
  'use strict';
  const UI = window.BITUI = {};
  const TZ = 'America/Chicago';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  UI.esc = esc;
  UI.$ = s => document.querySelector(s);

  const fmt = (o) => new Intl.DateTimeFormat('en-US', Object.assign({timeZone: TZ}, o));
  const dayKey = d => fmt({year: 'numeric', month: '2-digit', day: '2-digit'}).format(d);
  UI.time = iso => { const d = new Date(iso); return isNaN(d) ? '' : fmt({hour: 'numeric', minute: '2-digit'}).format(d).toLowerCase().replace(' ', ' '); };
  UI.dayKey = iso => { const d = new Date(iso); return isNaN(d) ? '' : dayKey(d); };
  UI.dayLabel = iso => {
    const d = new Date(iso); if (isNaN(d)) return 'Undated';
    const k = dayKey(d), today = dayKey(new Date()), yest = dayKey(new Date(Date.now() - 864e5));
    if (k === today) return 'Today';
    if (k === yest) return 'Yesterday';
    return fmt({weekday: 'long', month: 'short', day: 'numeric', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric'}).format(d);
  };
  UI.when = iso => {
    const d = new Date(iso); if (!iso || isNaN(d)) return '';
    const l = UI.dayLabel(iso);
    return (l === 'Today' || l === 'Yesterday' ? l.toLowerCase() : fmt({month: 'short', day: 'numeric'}).format(d)) + ' at ' + UI.time(iso);
  };
  UI.ago = iso => {
    const s = (Date.now() - new Date(iso)) / 1000;
    if (!iso || isNaN(s)) return '';
    if (s < 60) return 'just now';
    if (s < 3600) return Math.round(s / 60) + ' min ago';
    if (s < 86400) return Math.round(s / 3600) + ' h ago';
    return UI.when(iso);
  };

  /* ------------------------------------------------------------ the top bar */
  // The IS bar (js/isbar.js) across the top: where you are, BiT's pages, who's signed in. here: BiT's path for this page
  // ("/changes/"), or opt.hub on the hub's own pages. opt.section and opt.page name the trail when it isn't one of BiT's pages.
  UI.top = (el, here, opt) => {
    opt = opt || {};
    const m = window.BIT && BIT.me && BIT.me.role ? BIT.me : null;
    const me = m && {name: m.name, role: m.role, roleName: BIT.roleName(m.role)};
    if (el) { el.innerHTML = ''; el.hidden = true; }
    const o = opt.hub && !opt.section ? {me, admin: !!(m && m.role === 'admin')} : {
      section: opt.section || 'bit', page: opt.page !== undefined ? opt.page : ISBAR.PAGES[here], here: opt.here || (here && here !== '/' ? here : null),
      me, admin: !!(m && m.role === 'admin')
    };
    const bar = ISBAR.mount(o, {onSignOut: () => BIT.signOut()});
    if (window.BIT && BIT.watchNew && BIT.me) { BIT.watchNew(); BIT.paintNew(); }
    return bar;
  };

  /* ------------------------------------------------------------ one change */
  const APP = {checkin: 'Check-in', setup: 'Program setup', site: 'Site'};
  const KIND = {edit: 'Edit', answer: 'BiT’s answer', add: 'Added', remove: 'Removed', final: 'Final answer', draft: 'Draft', import: 'Import', comment: 'Comment'};
  UI.APP = APP; UI.KIND = KIND;
  UI.linkFor = c => {
    const U = p => (window.BIT && BIT.url ? BIT.url(p) : p);
    if (c.app === 'checkin' && c.programId) return U('/checkin/#') + (c.programId === '_portfolio' ? 'portfolio' : encodeURIComponent(c.programId) + (c.phase && c.phase !== 'intake' ? '/' + c.phase : ''));
    if (c.app === 'setup' && c.programId) return U('/setup/#') + encodeURIComponent(c.programId);
    return '';
  };
  // Put back: which changes a form can undo, and the link that asks it to. A field's value or BiT's answer, on either
  // version; on the check-in also a step, rule or entry added (put back: take it out) or removed (put back: bring it
  // back, when the change kept it whole).
  UI.canPutBack = c => {
    if (!c || !c._id || !c.programId || c.programId === '_portfolio' || !c.key) return false;
    const k = c.kind || 'edit';
    if (c.app === 'checkin') return k === 'edit' || k === 'answer' || k === 'add' || (k === 'remove' && !!c.item);
    if (c.app === 'setup') return (k === 'edit' && String(c.key).indexOf('|') > 0) || (k === 'answer' && /^(ans|cmt):/.test(c.key));
    return false;
  };
  UI.putBackLink = c => { const l = UI.linkFor(c), i = l.indexOf('#'); return i < 0 ? '' : l.slice(0, i) + '?putback=' + encodeURIComponent(c._id) + l.slice(i); };
  const LONG = 160;
  // One value, shortened when long, with "Show all"
  function val(v, cls, empty) {
    const s = String(v == null ? '' : v);
    if (!s) return `<span class="${cls} none">${empty}</span>`;
    if (s.length <= LONG) return `<span class="${cls}">${esc(s)}</span>`;
    return `<span class="${cls}"><span data-short>${esc(s.slice(0, LONG))}… </span><span data-long hidden>${esc(s)} </span><button type="button" class="more" data-more>Show all</button></span>`;
  }
  function itemHTML(c, opt) {
    const kind = c.kind || 'edit', aff = (c.affects || []).filter(Boolean);
    const showDiff = (kind === 'edit' || kind === 'answer') && (c.from || c.to);
    const empty = kind === 'answer' ? '(no answer)' : '(blank)';
    const long = String(c.from || '').length + String(c.to || '').length > 70;
    return `<li class="${opt.isNew && opt.isNew(c) ? 'new' : ''}">
      <div class="what">${esc(c.what || '')}${kind !== 'edit' ? ` <span class="chip k-${esc(kind)}">${esc(KIND[kind] || kind)}</span>` : ''}${c.putBackOf ? ' <span class="chip k-putback">Put back</span>' : ''}</div>
      ${showDiff ? `<div class="diff${long ? ' stack' : ''}">${val(c.from, 'was', empty)}<span class="arr" aria-label="changed to">→</span>${val(c.to, 'now', empty)}</div>` : ''}
      ${!showDiff && c.to && kind !== 'add' && kind !== 'remove' ? `<div class="detail">${esc(c.to)}</div>` : ''}
      ${aff.length ? `<div class="aff">Also used by ${aff.slice(0, 8).map(a => `<span class="chip">${esc(a)}</span>`).join('')}${aff.length > 8 ? `<span>and ${aff.length - 8} more</span>` : ''}</div>` : ''}
      ${opt.putBack && UI.canPutBack(c) ? `<a class="pb" href="${esc(UI.putBackLink(c))}" title="Open it and put back what was there before">${kind === 'add' ? 'Take it out' : kind === 'remove' ? 'Bring it back' : 'Put back'}</a>` : ''}
    </li>`;
  }
  // A burst: one person's edits to one program (and phase), each within half an hour of the next. Shown as one block.
  const sameBurst = (a, b) => a.byEmail === b.byEmail && (a.app || '') === (b.app || '') && (a.programId || '') === (b.programId || '') && (a.where || '') === (b.where || '') && Math.abs(new Date(a.at) - new Date(b.at)) <= 30 * 60e3;
  function burstHTML(list, opt) {
    const c = list[0], link = UI.linkFor(c), first = list[list.length - 1];
    const t = opt.full ? UI.when(c.at).replace(' at ', ', ') : UI.time(c.at);
    const span = list.length > 1 && UI.time(first.at) !== UI.time(c.at) ? `${UI.time(first.at)} to ${UI.time(c.at)}` : UI.when(c.at);
    return `<article class="ch${opt.isNew && list.some(opt.isNew) ? ' has-new' : ''}">
      <time datetime="${esc(c.at)}" title="${esc(span)}">${esc(t)}</time>
      <div class="body">
        <div class="meta"><b>${esc(c.by || c.byEmail || 'Someone')}</b><span class="chip ${esc(c.app || 'site')}">${esc(APP[c.app] || c.app || 'Site')}</span>${c.programName ? `<span class="prog">${esc(c.programName)}</span>` : ''}${c.where && c.app === 'checkin' ? `<span>· ${esc(c.where)}</span>` : ''}${list.length > 1 ? `<span class="n">· ${list.length} changes</span>` : ''}</div>
        <ul class="items">${list.map(x => itemHTML(x, opt)).join('')}</ul>
      </div>
      ${link ? `<a class="go" href="${esc(link)}">Open <span aria-hidden="true">→</span></a>` : '<span></span>'}
    </article>`;
  }
  UI.bursts = list => { const out = []; list.forEach(c => { const b = out[out.length - 1]; if (b && sameBurst(b[b.length - 1], c)) b.push(c); else out.push([c]); }); return out; };
  UI.changeHTML = (c, opt) => burstHTML([c], opt || {});
  UI.burstsHTML = (list, opt) => UI.bursts(list).map(b => burstHTML(b, opt || {})).join('');
  // "Show all" on a long value
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-more]'); if (!b) return;
    const box = b.parentElement, open = box.querySelector('[data-long]').hidden;
    box.querySelector('[data-long]').hidden = !open; box.querySelector('[data-short]').hidden = open; b.textContent = open ? 'Show less' : 'Show all';
  });
  UI.feedHTML = (list, opt) => {
    opt = opt || {};
    if (opt.noDays) return UI.burstsHTML(list, opt);
    const days = [];
    list.forEach(c => { const d = UI.dayLabel(c.at), last = days[days.length - 1]; if (last && last.d === d) last.l.push(c); else days.push({d, l: [c]}); });
    return days.map(x => `<h3 class="day">${esc(x.d)}</h3>` + UI.burstsHTML(x.l, opt)).join('');
  };

  UI.copyBtn = (btn, text) => btn.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(text()); btn.textContent = 'Copied'; setTimeout(() => { btn.textContent = 'Copy'; }, 1600); }
    catch (e) { const c = btn.parentElement.querySelector('code'); if (c) { const r = document.createRange(); r.selectNodeContents(c); const s = getSelection(); s.removeAllRanges(); s.addRange(r); } }
  });
  UI.errText = e => {
    const m = (e && (e.message || e.code)) || String(e || '');
    return m.replace(/^functions\/[a-z-]+:?\s*/i, '').replace(/^FirebaseError:\s*/, '') || 'Something went wrong.';
  };
})();
