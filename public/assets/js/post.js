/* AICT-TL — single news article page (/news/<slug>). The server fills the <head>; this renders the article. */
(() => {
  'use strict';
  const LANGS = ['tet', 'pt', 'en', 'id'];
  const LOCALE = { tet: 'pt', pt: 'pt-PT', en: 'en-GB', id: 'id-ID' };
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const el = (tag, attrs = {}, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) { if (v == null || v === false) continue; if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else e.setAttribute(k, v); }
    for (const kid of kids.flat()) if (kid != null && kid !== false) e.append(kid);
    return e;
  };
  const icon = (n) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('class', 'ico'); s.setAttribute('aria-hidden', 'true'); const u = document.createElementNS('http://www.w3.org/2000/svg', 'use'); u.setAttribute('href', '#i-' + n); s.append(u); return s; };

  document.documentElement.classList.remove('loading'); // boot.js locks scrolling for the home-page loader; this page has none
  const slug = decodeURIComponent(location.pathname.replace(/^\/news\//, '').replace(/\/+$/, ''));
  let lang = 'tet';
  try { const s = localStorage.getItem('lang'); if (LANGS.includes(s)) lang = s; } catch { /* storage blocked */ }
  const qLang = new URLSearchParams(location.search).get('lang'); if (LANGS.includes(qLang)) lang = qLang;
  const dicts = {};
  const t = (k) => String(dicts[lang]?.[k] ?? dicts.tet?.[k] ?? k);
  const L = (o) => (o && (o[lang] || o.tet || o.pt || o.en || o.id)) || '';
  let post = null, others = [], notFound = false, copyTimer = null;

  async function loadDict(l) {
    if (dicts[l]) return;
    try { const r = await fetch(`/assets/i18n/${l}.json`); if (r.ok) dicts[l] = await r.json(); } catch { /* fall back to Tetum */ }
  }
  const fmtDate = (s) => {
    if (!s) return '';
    const d = new Date(s.replace(' ', 'T') + (s.includes('T') || s.includes('Z') ? '' : 'Z'));
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(LOCALE[lang], { day: 'numeric', month: 'long', year: 'numeric' });
  };

  function applyStatic() {
    document.documentElement.lang = lang;
    $$('[data-i18n]').forEach((n) => { n.textContent = t(n.dataset.i18n); });
    $$('[data-i18n-aria]').forEach((n) => n.setAttribute('aria-label', t(n.dataset.i18nAria)));
    $$('#lang button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lang === lang)));
  }

  function shareBar(title) {
    const url = location.origin + location.pathname;
    const enc = encodeURIComponent;
    const a = (href, ic, label) => el('a', { class: 'pp-share-b', href, target: '_blank', rel: 'noopener noreferrer', 'aria-label': label, title: label }, icon(ic));
    const copy = el('button', { type: 'button', class: 'pp-share-b', title: t('post.copy'), 'aria-label': t('post.copy') }, icon('link'));
    copy.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(url); } catch {
        const ta = el('textarea', { 'aria-hidden': 'true' }); ta.value = url; document.body.append(ta); ta.select(); try { document.execCommand('copy'); } catch { /* ignore */ } ta.remove();
      }
      const note = $('#ppCopied'); note.textContent = t('post.copied'); clearTimeout(copyTimer); copyTimer = setTimeout(() => { note.textContent = ''; }, 2200);
    });
    return el('div', { class: 'pp-share' }, el('b', { text: t('post.share') }),
      a(`https://www.facebook.com/sharer/sharer.php?u=${enc(url)}`, 'fb', 'Facebook'),
      a(`https://wa.me/?text=${enc(title + ' ' + url)}`, 'chat', 'WhatsApp'),
      a(`mailto:?subject=${enc(title)}&body=${enc(url)}`, 'mail', 'Email'),
      copy, el('span', { class: 'pp-copied', id: 'ppCopied', role: 'status' }));
  }

  function renderPost() {
    const root = $('#post');
    if (notFound || !post) {
      root.replaceChildren(el('div', { class: 'pp-missing' }, el('h1', { text: t('post.missing') }), el('a', { class: 'btn btn-primary', href: '/#news' }, el('span', { text: t('post.back') }), icon('arrow'))));
      $('#ppMore').hidden = true;
      return;
    }
    const title = L(post.title);
    document.title = `${title} · AICT-TL`;
    const body = el('div', { class: post.body_format === 'html' ? 'rt pp-body' : 'rt-plain pp-body' });
    if (post.body_format === 'html') body.innerHTML = L(post.body); // sanitised on the server (allow-list); the page CSP also blocks scripts
    else L(post.body).split(/\n{2,}/).filter(Boolean).forEach((p) => body.append(el('p', { text: p })));
    root.replaceChildren(...[
      el('header', { class: 'pp-head' },
        el('div', { class: 'pp-meta' }, L(post.category) ? el('span', { class: 'post-cat', text: L(post.category) }) : null, el('time', { text: fmtDate(post.published_at) })),
        el('h1', { text: title })),
      // the cover image is for cards and link previews only: pictures inside the text are the article's own
      body, shareBar(title),
    ].filter(Boolean));
  }

  function renderMore() {
    const list = others.filter((n) => n.slug !== slug).slice(0, 3);
    $('#ppMore').hidden = !list.length || notFound;
    $('#ppGrid').replaceChildren(...list.map((n) => el('a', { class: 'card post pp-card', href: `/news/${encodeURIComponent(n.slug)}` },
      n.image ? el('div', { class: 'post-media' }, el('img', { class: 'post-img', src: n.image, alt: '', loading: 'lazy' })) : el('div', { class: 'post-media pp-ph', 'aria-hidden': 'true' }),
      el('div', { class: 'post-body' },
        L(n.category) ? el('span', { class: 'post-cat', text: L(n.category) }) : null,
        el('time', { text: fmtDate(n.published_at) }),
        el('h3', { text: L(n.title) }),
        el('span', { class: 'more' }, t('news.read'), icon('arrow'))))));
  }

  async function setLang(l) {
    lang = LANGS.includes(l) ? l : 'tet';
    try { localStorage.setItem('lang', lang); } catch { /* ignore */ }
    await Promise.all([loadDict('tet'), loadDict(lang)]);
    applyStatic(); renderPost(); renderMore();
  }

  $('#lang').addEventListener('click', (e) => { const b = e.target.closest('button[data-lang]'); if (b) setLang(b.dataset.lang); });
  $('#themeBtn').addEventListener('click', () => {
    const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem('theme', next); } catch { /* ignore */ }
  });
  const header = $('#header');
  $('#menuBtn').addEventListener('click', () => { const open = header.classList.toggle('nav-open'); $('#menuBtn').setAttribute('aria-expanded', String(open)); });
  $('#year').textContent = new Date().getFullYear();

  /* back to top, with a scroll-progress ring (same behaviour as the home page) */
  const toTop = $('#toTop');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let ttQueued = false;
  function updateToTop() {
    ttQueued = false;
    const max = document.documentElement.scrollHeight - innerHeight;
    toTop.style.setProperty('--p', max > 0 ? Math.min(1, scrollY / max).toFixed(3) : 0);
    const show = scrollY > innerHeight * 0.6;
    toTop.classList.toggle('show', show);
    toTop.hidden = false;
    toTop.inert = !show; // invisible button: out of the tab order and the accessibility tree
  }
  addEventListener('scroll', () => { if (!ttQueued) { ttQueued = true; requestAnimationFrame(updateToTop); } }, { passive: true });
  toTop.addEventListener('click', () => scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' }));
  updateToTop();

  (async () => {
    await Promise.all([loadDict('tet'), loadDict(lang)]);
    applyStatic();
    const [p, c] = await Promise.all([
      fetch('/api/public/news/' + encodeURIComponent(slug)).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      fetch('/api/public/content').then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ]);
    post = p; notFound = !p; others = (c && c.news) || [];
    renderPost(); renderMore();
  })();
})();
