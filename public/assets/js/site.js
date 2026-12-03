/* AICT-TL public site — i18n (tet/pt/en/id), loader, parallax, dynamic content, forms */
(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const LANGS = ['tet', 'pt', 'en', 'id'];
  const LOCALE = { tet: 'pt', pt: 'pt-PT', en: 'en-GB', id: 'id-ID' };
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { /* ignore */ } },
  };

  const state = { lang: 'tet', content: null };
  const dicts = {};
  const t = (k, ...args) => String(dicts[state.lang]?.[k] ?? dicts.tet?.[k] ?? k).replace(/\{(\d+)\}/g, (_m, i) => args[i] ?? '');
  /** Pick a localised value from {tet,pt,en,id}; falls back tet → pt → en → id. */
  const L = (o) => (o && (o[state.lang] || o.tet || o.pt || o.en || o.id)) || '';

  async function api(url, opts = {}) {
    const res = await fetch(url, {
      method: opts.method || 'GET',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'aict' },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error || 'Request failed'), { status: res.status, code: data.code });
    return data;
  }

  /* ---------- tiny DOM helpers (textContent only → no XSS from CMS data) ---------- */
  const NS = 'http://www.w3.org/2000/svg';
  function h(tag, attrs = {}, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else el.setAttribute(k, v);
    }
    for (const kid of kids.flat()) if (kid != null) el.append(kid);
    return el;
  }
  function icon(name, cls = 'ico') {
    const s = document.createElementNS(NS, 'svg');
    s.setAttribute('class', cls);
    s.setAttribute('aria-hidden', 'true');
    const u = document.createElementNS(NS, 'use');
    u.setAttribute('href', '#i-' + name);
    s.append(u);
    return s;
  }
  /** Only http(s) links from CMS data are rendered as hrefs (blocks javascript:/data: URLs even if the server check is bypassed). */
  const safeUrl = (u) => (typeof u === 'string' && /^https?:\/\//i.test(u.trim()) ? u.trim() : null);
  const decode = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
  const fmtDate = (s) => {
    if (!s) return '';
    const d = new Date(s.replace(' ', 'T') + (s.includes('T') || s.includes('Z') ? '' : 'Z'));
    return isNaN(d) ? '' : d.toLocaleDateString(LOCALE[state.lang], { day: 'numeric', month: 'long', year: 'numeric' });
  };

  /* =========================================================
     i18n
     ========================================================= */
  async function loadDict(l) {
    if (dicts[l]) return;
    try {
      const r = await fetch(`/assets/i18n/${l}.json`);
      if (!r.ok) throw new Error(String(r.status));
      dicts[l] = await r.json();
    } catch { /* offline / bad file: fall back to the other language rather than leaving the loader stuck */ }
  }
  function applyI18n() {
    document.documentElement.lang = state.lang;
    document.title = t('meta.title');
    $('meta[name="description"]')?.setAttribute('content', t('meta.desc'));
    $$('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
    $$('[data-i18n-aria]').forEach((el) => el.setAttribute('aria-label', t(el.dataset.i18nAria)));
    $$('#lang button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lang === state.lang)));
  }
  let langSeq = 0;
  async function setLang(l, { persist = true } = {}) {
    if (!LANGS.includes(l)) l = 'tet';
    const seq = ++langSeq;
    await Promise.all([loadDict('tet'), loadDict(l)]);
    if (seq !== langSeq) return; // a newer language click won the race
    state.lang = l;
    if (persist) store.set('lang', l);
    applyI18n();
    renderDynamic();
    if (evModal.open && currentEvent) fillEvent(currentEvent);
  }

  /* =========================================================
     Dynamic content
     ========================================================= */
  function renderDynamic() {
    const c = state.content;
    if (!c) return;
    // one bad record must not blank the rest of the page (or leave .reveal content invisible)
    const steps = [
      () => renderPrograms(c.programs || []), () => renderNews(c.news || []), () => renderTeam(c.team || []),
      () => renderPartners(c.partners || []), () => renderEvents(c.events || []), () => renderDocuments(c.documents || []),
      () => renderContact(c.settings || {}), () => renderPortal(c.settings || {}),
    ];
    for (const step of steps) { try { step(); } catch (err) { console.error(err); } }
    initReveal();
  }

  function renderPrograms(list) {
    const box = $('#programsGrid');
    box.replaceChildren(...list.map((p, i) => h('article', { class: 'card prog reveal', style: `--d:${(i % 4) * 0.07}s` },
      p.image ? h('img', { class: 'prog-img', src: p.image, alt: '', loading: 'lazy' }) : null,
      h('div', { class: 'prog-body' },
        h('div', { class: 'ico-box' }, icon(p.icon || 'spark')),
        h('h3', { text: L(p.title) }),
        h('p', { text: L(p.description) })))));
    $('#programs').hidden = list.length === 0;
  }

  const arcPlaceholder = () => {
    const wrap = h('div', { class: 'post-ph' });
    const s = document.createElementNS(NS, 'svg');
    s.setAttribute('viewBox', '0 0 800 400');
    s.innerHTML = '<path d="M20 400A380 380 0 0 1 780 400" fill="none" stroke="url(#arcGrad)" stroke-width="60"/>'; // static markup, no user data
    wrap.append(s);
    return wrap;
  };

  function renderNews(list) {
    const grid = $('#newsGrid');
    grid.replaceChildren(...list.map((n, i) => h('a', { class: 'card post reveal', href: `/news/${encodeURIComponent(n.slug)}`, style: `--d:${(i % 3) * 0.08}s` },
      h('div', { class: 'post-media' }, n.image ? h('img', { class: 'post-img', src: n.image, alt: '', loading: 'lazy' }) : arcPlaceholder()),
      h('div', { class: 'post-body' },
        L(n.category) ? h('span', { class: 'post-cat', text: L(n.category) }) : null,
        h('time', { text: fmtDate(n.published_at) }),
        h('h3', { text: L(n.title) }),
        h('p', { text: L(n.excerpt) }),
        h('span', { class: 'more' }, t('news.read'), icon('arrow'))))));
    $('#newsEmpty').hidden = list.length > 0;
  }

  function initials(name) { return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join(''); }
  function renderTeam(list) {
    const organLabel = { assembleia: t('org.ga.t'), direcao: t('org.board.t'), fiscal: t('org.fiscal.t') };
    $('#teamGrid').replaceChildren(...list.map((m) => h('article', { class: 'card person' },
      m.photo ? h('img', { class: 'avatar', src: m.photo, alt: '', loading: 'lazy' }) : h('div', { class: 'avatar', 'aria-hidden': 'true', text: initials(m.name) }),
      h('h4', { text: m.name }),
      h('p', { text: L(m.position) }),
      h('small', { text: organLabel[m.organ] || '' }))));
    $('#teamWrap').hidden = list.length === 0;
  }

  function renderPartners(list) {
    $('#partnerRow').replaceChildren(...list.map((p) => {
      const inner = p.logo ? h('img', { src: p.logo, alt: p.name, loading: 'lazy' }) : document.createTextNode(p.name);
      return h('li', {}, safeUrl(p.url) ? h('a', { href: safeUrl(p.url), target: '_blank', rel: 'noopener noreferrer', title: p.name }, inner) : h('span', {}, inner));
    }));
    $('#partners').hidden = list.length === 0;
  }

  /** Membership application lives in the separate Member Portal app; the URL is set in Admin → Site settings. */
  function renderPortal(s) {
    const a = $('#portalBtn');
    if (safeUrl(s.portal_url)) { a.href = safeUrl(s.portal_url); $('#portalCard').hidden = false; }
    else $('#portalCard').hidden = true;
  }

  function renderContact(s) {
    const row = (ic, label, ...content) => h('li', {}, h('div', { class: 'ico-box' }, icon(ic)), h('div', {}, h('b', { text: label }), ...content));
    const items = [];
    const addr = L(s.address);
    if (addr) items.push(row('pin', t('contact.address'), h('span', { text: addr })));
    const phones = (s.phones || '').split(',').map((x) => x.trim()).filter(Boolean);
    if (phones.length) items.push(row('phone', t('contact.phone'), ...phones.flatMap((p, i) => [i ? ' · ' : '', h('a', { href: 'tel:' + p.replace(/[^+\d]/g, ''), text: p })])));
    if (s.email) items.push(row('mail', t('contact.email'), h('a', { href: 'mailto:' + s.email, text: s.email })));
    if (safeUrl(s.website)) items.push(row('globe', t('contact.web'), h('a', { href: safeUrl(s.website), target: '_blank', rel: 'noopener noreferrer', text: safeUrl(s.website).replace(/^https?:\/\//i, '') })));
    $('#contactList').replaceChildren(...items);
    const soc = [['facebook', 'fb'], ['instagram', 'ig'], ['linkedin', 'in'], ['youtube', 'yt']]
      .filter(([k]) => safeUrl(s[k])).map(([k, ic]) => h('li', {}, h('a', { href: safeUrl(s[k]), target: '_blank', rel: 'noopener noreferrer', 'aria-label': k }, icon(ic))));
    $('#socialList').replaceChildren(...soc);
    // footer: the same details, so the bottom of the page is never an empty strip
    const fc = [];
    if (addr) fc.push(h('li', {}, icon('pin'), h('span', { text: addr })));
    if (phones.length) fc.push(h('li', {}, icon('phone'), h('span', {}, ...phones.flatMap((p, i) => [i ? ' · ' : '', h('a', { href: 'tel:' + p.replace(/[^+\d]/g, ''), text: p })]))));
    if (s.email) fc.push(h('li', {}, icon('mail'), h('a', { href: 'mailto:' + s.email, text: s.email })));
    $('#footContact').replaceChildren(...fc);
    $('#footSocial').replaceChildren(...[['facebook', 'fb'], ['instagram', 'ig'], ['linkedin', 'in'], ['youtube', 'yt']]
      .filter(([k]) => safeUrl(s[k])).map(([k, ic]) => h('li', {}, h('a', { href: safeUrl(s[k]), target: '_blank', rel: 'noopener noreferrer', 'aria-label': k }, icon(ic)))));
  }


  /* =========================================================
     Agenda: cards, event dialog (deep link #event/<slug>), registration, cancel link
     ========================================================= */
  const evModal = $('#eventModal');
  let currentEvent = null;
  /** Event times are Dili wall-clock strings ('YYYY-MM-DDTHH:MM'); format them as UTC so the visitor's time zone never shifts them. */
  const dt = (s) => { const [d, tm = '00:00'] = s.split('T'); const [y, m, da] = d.split('-').map(Number); const [h, mi] = tm.split(':').map(Number); return new Date(Date.UTC(y, m - 1, da, h, mi)); };
  const evDay = (s, o) => dt(s).toLocaleDateString(LOCALE[state.lang], { timeZone: 'UTC', ...o });
  const evTime = (s) => dt(s).toLocaleTimeString(LOCALE[state.lang], { timeZone: 'UTC', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  function evWhen(e) {
    const long = { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' };
    if (!e.ends_at) return `${evDay(e.starts_at, long)} · ${evTime(e.starts_at)}`;
    if (e.ends_at.slice(0, 10) === e.starts_at.slice(0, 10)) return `${evDay(e.starts_at, long)} · ${evTime(e.starts_at)}–${evTime(e.ends_at)}`;
    return `${evDay(e.starts_at, long)} ${evTime(e.starts_at)} → ${evDay(e.ends_at, long)} ${evTime(e.ends_at)}`;
  }
  const evTag = (e) => {
    if (e.past) return null;
    if (e.registration === 'full') return h('span', { class: 'ev-tag full', text: t('event.full') });
    if (e.registration === 'closed') return h('span', { class: 'ev-tag', text: t('event.closed') });
    return h('span', { class: 'ev-tag open', text: e.spots_left != null ? t('event.spots', e.spots_left) : t('event.register') });
  };
  function evCard(e, i) {
    const meta = h('div', { class: 'ev-meta' },
      h('span', {}, icon('calendar'), evTime(e.starts_at)),
      e.location ? h('span', {}, icon('pin'), e.location) : null);
    return h('button', { class: 'card ev reveal', type: 'button', 'data-slug': e.slug, style: `--d:${(i % 3) * 0.07}s` },
      h('div', { class: 'ev-date', 'aria-hidden': 'true' }, h('b', { text: String(dt(e.starts_at).getUTCDate()) }), h('small', { text: evDay(e.starts_at, { month: 'short' }) })),
      h('div', { class: 'ev-body' }, h('h3', { text: L(e.title) }), meta, L(e.summary) ? h('p', { text: L(e.summary) }) : null, evTag(e)));
  }
  function renderEvents(list) {
    const up = list.filter((e) => !e.past), past = list.filter((e) => e.past);
    $('#eventGrid').replaceChildren(...up.map(evCard));
    $('#eventPast').replaceChildren(...past.map(evCard));
    $('#eventPastH').hidden = past.length === 0;
    $('#agenda').hidden = list.length === 0;
    $('#navAgenda').hidden = list.length === 0;
    $('#footAgenda').hidden = list.length === 0;
    if (evModal.open && currentEvent) { currentEvent = list.find((e) => e.slug === currentEvent.slug) || currentEvent; }
  }
  const evBySlug = (slug) => (state.content?.events || []).find((e) => e.slug === slug);

  function fillEvent(e) {
    currentEvent = e;
    $('#evTitle').textContent = L(e.title);
    $('#evDate').textContent = evDay(e.starts_at, { day: 'numeric', month: 'long', year: 'numeric' });
    const img = $('#evImg');
    if (e.image) { img.src = e.image; img.hidden = false; } else { img.hidden = true; img.removeAttribute('src'); }
    $('#evFacts').replaceChildren(
      ...[
        h('li', {}, icon('calendar'), h('div', {}, h('b', { text: t('event.when') }), `${evWhen(e)} · ${t('event.tz')}`)),
        e.location ? h('li', {}, icon('pin'), h('div', {}, h('b', { text: t('event.where') }), e.location)) : null,
      ].filter(Boolean)); // replaceChildren(null) would render the text "null"
    const body = L(e.details) || L(e.summary);
    $('#evBody').replaceChildren(...body.split(/\n{2,}/).filter(Boolean).map((para) => h('p', { text: para })));
    const actions = [];
    if (!e.past) actions.push(h('a', { class: 'btn btn-ghost btn-sm', href: `/api/public/events/${encodeURIComponent(e.slug)}/ics?lang=${state.lang}`, download: '' }, icon('calendar'), t('event.cal')));
    const open = e.registration === 'open' && !e.past;
    if (!open) actions.push(h('p', { class: 'ev-over', text: e.past ? t('event.over') : e.registration === 'full' ? t('event.full') : t('event.closed') }));
    $('#evActions').replaceChildren(...actions);
    $('#evForm').hidden = !open;
  }
  function openEvent(slug, { push = true } = {}) {
    const e = evBySlug(slug);
    if (!e) return;
    fillEvent(e);
    $('#evForm .form-msg').textContent = '';
    if (!evModal.open) evModal.showModal();
    if (push) history.replaceState(null, '', `#event/${encodeURIComponent(slug)}`);
  }
  $('#agenda').addEventListener('click', (ev) => { const c = ev.target.closest('.ev[data-slug]'); if (c) openEvent(c.dataset.slug); });
  $('#evClose').addEventListener('click', () => evModal.close());
  evModal.addEventListener('click', (ev) => { if (ev.target === evModal) evModal.close(); });
  evModal.addEventListener('close', () => { currentEvent = null; if (location.hash.startsWith('#event/')) history.replaceState(null, '', '#agenda'); });

  $('#evForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const form = ev.target, msg = $('.form-msg', form);
    msg.className = 'form-msg';
    if (!form.checkValidity()) { form.reportValidity(); return; }
    const btn = $('button[type=submit]', form), label = $('span', btn);
    if (btn.disabled) return; // a request is already in flight
    btn.disabled = true; label.textContent = t('form.sending');
    try {
      const body = Object.fromEntries(new FormData(form));
      body.consent = form.elements.consent.checked; body.lang = state.lang;
      const r = await api(`/api/public/events/${encodeURIComponent(currentEvent.slug)}/register`, { method: 'POST', body });
      msg.textContent = r.emailed ? t('event.ok.mail') : t('event.ok.nomail');
      msg.classList.add('ok');
      form.reset();
    } catch (err) {
      const map = { FULL: 'event.err.full', CLOSED: 'event.err.closed', CONSENT_REQUIRED: 'event.err.consent' };
      msg.textContent = t(map[err.code] || (err.status === 429 ? 'common.error' : 'form.err'));
      msg.classList.add('err');
    } finally { btn.disabled = false; label.textContent = t('event.submit'); }
  });

  /* ---- cancel link from the confirmation e-mail: #cancel/<token> ---- */
  const cnModal = $('#cancelModal');
  let cancelToken = null;
  function openCancel(token) {
    cancelToken = token;
    if (evModal.open) evModal.close();
    $('#cnNo span').textContent = t('cancel.keep');
    $('#cnMsg').textContent = ''; $('#cnMsg').className = 'form-msg';
    $('#cnText').textContent = t('cancel.text');
    $('#cnYes').hidden = false; $('#cnYes').disabled = false;
    if (!cnModal.open) cnModal.showModal();
  }
  $('#cnNo').addEventListener('click', () => cnModal.close());
  cnModal.addEventListener('close', () => { cancelToken = null; });
  $('#cnYes').addEventListener('click', async () => {
    const msg = $('#cnMsg'); msg.className = 'form-msg';
    $('#cnYes').disabled = true;
    try {
      const r = await api('/api/public/registrations/cancel', { method: 'POST', body: { token: cancelToken } });
      $('#cnText').textContent = t('cancel.done', L(r.title));
      $('#cnYes').hidden = true; cancelToken = null;
      $('#cnNo span').textContent = t('event.close');
    } catch (err) {
      msg.textContent = err.status === 404 ? t('cancel.invalid') : t('common.error'); msg.classList.add('err');
      $('#cnYes').hidden = err.status === 404;
      $('#cnYes').disabled = false;
    }
  });
  function handleCancelHash() {
    const m = location.hash.match(/^#cancel\/([\w-]{20,100})$/);
    if (!m) return false;
    history.replaceState(null, '', location.pathname + location.search + '#agenda'); // keep the secret out of the address bar
    openCancel(m[1]);
    return true;
  }

  /* =========================================================
     Documents
     ========================================================= */
  const DOC_ORDER = ['statute', 'regulation', 'report', 'form', 'other'];
  const fmtSize = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
  let docList = [], docFilter = 'all';
  function docRow(d) {
    const desc = L(d.description);
    const meta = [h('span', { class: 'post-cat', text: t('docs.cat.' + d.category) }), h('span', { text: `${d.ext.toUpperCase()} · ${fmtSize(d.size)}` })];
    const upd = fmtDate(d.updated_at);
    if (upd) meta.push(h('span', { text: t('docs.updated', upd) }));
    const p = desc ? h('p', { class: 'doc-desc', text: desc }) : null;
    const more = p ? h('button', { type: 'button', class: 'doc-more', hidden: true, text: t('docs.more') }) : null;
    if (p) more.addEventListener('click', () => { const open = p.classList.toggle('open'); more.textContent = t(open ? 'docs.less' : 'docs.more'); });
    return h('article', { class: 'doc-row reveal' },
      h('div', { class: 'doc-ft doc-ft-' + d.ext, 'aria-hidden': 'true' }, h('b', { text: d.ext.toUpperCase() })),
      h('div', { class: 'doc-main' }, h('h3', { class: 'doc-title', title: L(d.title), text: L(d.title) }), h('div', { class: 'doc-meta' }, meta), p, more),
      h('a', { class: 'doc-dl', href: d.url, download: '', 'aria-label': `${t('docs.download')}: ${L(d.title)}` }, icon('download'), t('docs.download')));
  }
  function renderDocuments(list) {
    docList = list;
    const cats = DOC_ORDER.filter((c) => list.some((d) => d.category === c));
    if (docFilter !== 'all' && !cats.includes(docFilter)) docFilter = 'all';
    const count = (c) => (c === 'all' ? list.length : list.filter((d) => d.category === c).length);
    const chips = cats.length > 1 ? h('div', { class: 'doc-filter', role: 'tablist' }, ['all', ...cats].map((c) => h('button', {
      type: 'button', role: 'tab', class: 'doc-chip' + (c === docFilter ? ' on' : ''), 'aria-selected': String(c === docFilter), 'data-cat': c,
    }, c === 'all' ? t('docs.all') : t('docs.cat.' + c), h('span', { class: 'doc-n', text: String(count(c)) })))) : null;
    const shown = docFilter === 'all' ? list : list.filter((d) => d.category === docFilter);
    $('#docGroups').replaceChildren(...[chips, h('div', { class: 'doc-rows' }, shown.map(docRow))].filter(Boolean));
    $('#documents').hidden = list.length === 0;
    $('#navDocs').hidden = list.length === 0;
    $('#footDocs').hidden = list.length === 0;
    // "show more" only where the description is actually cut off
    requestAnimationFrame(() => $$('.doc-desc').forEach((p) => { const btn = p.nextElementSibling; if (btn) btn.hidden = p.classList.contains('open') ? false : p.scrollHeight <= p.clientHeight + 2; }));
    initReveal();
  }
  $('#docGroups').addEventListener('click', (e) => {
    const chip = e.target.closest('.doc-chip');
    if (chip) { docFilter = chip.dataset.cat; renderDocuments(docList); }
  });

  /* ---------- Old news links (#news/<slug>) used to open a popup; every article now has its own page: /news/<slug> ---------- */
  function legacyNewsLink() {
    const m = location.hash.match(/^#news\/(.+)$/);
    if (!m) return false;
    location.replace('/news/' + encodeURIComponent(decode(m[1])));
    return true;
  }
  addEventListener('hashchange', () => {
    if (legacyNewsLink()) return;
    // browser back/forward away from a deep link must not leave its dialog open on a stale URL
    if (evModal.open && !location.hash.startsWith('#event/')) evModal.close();
    if (handleCancelHash()) return;
    const ev = location.hash.match(/^#event\/(.+)$/)?.[1];
    if (ev) openEvent(decode(ev), { push: false });
  });

  /* =========================================================
     Forms
     ========================================================= */
  function bindForm(form, url, okKey) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const msg = $('.form-msg', form);
      msg.className = 'form-msg';
      if (!form.checkValidity()) { form.reportValidity(); return; }
      const btn = $('button[type=submit]', form);
      const label = $('span', btn);
      const key = label.dataset.i18n;
      if (btn.disabled) return; // a request is already in flight
      btn.disabled = true;
      label.textContent = t('form.sending');
      try {
        const body = Object.fromEntries(new FormData(form));
        if (form.elements.consent) body.consent = form.elements.consent.checked;
        body.lang = state.lang;
        await api(url, { method: 'POST', body });
        msg.textContent = t(okKey);
        msg.classList.add('ok');
        form.reset();
      } catch (err) {
        msg.textContent = err.code === 'CONSENT_REQUIRED' ? t('event.err.consent') : err.status === 429 ? t('common.error') : t('form.err');
        msg.classList.add('err');
      } finally {
        btn.disabled = false;
        label.textContent = t(key);
      }
    });
  }
  bindForm($('#contactForm'), '/api/public/contact', 'contact.ok');

  /* =========================================================
     Header, theme, menu, active link
     ========================================================= */
  const header = $('#header');
  const onScrollHeader = () => header.classList.toggle('scrolled', scrollY > 12);
  addEventListener('scroll', onScrollHeader, { passive: true });
  onScrollHeader();

  $('#menuBtn').addEventListener('click', () => {
    const open = header.classList.toggle('nav-open');
    $('#menuBtn').setAttribute('aria-expanded', String(open));
  });
  $$('#nav a').forEach((a) => a.addEventListener('click', () => { header.classList.remove('nav-open'); $('#menuBtn').setAttribute('aria-expanded', 'false'); }));

  $('#themeBtn').addEventListener('click', () => {
    const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    store.set('theme', next);
  });
  $('#lang').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-lang]');
    if (b) setLang(b.dataset.lang);
  });

  const links = new Map($$('#nav a').map((a) => [a.getAttribute('href').slice(1), a]));
  const spy = new IntersectionObserver((entries) => {
    for (const en of entries) if (en.isIntersecting) { links.forEach((a) => a.classList.remove('active')); links.get(en.target.id)?.classList.add('active'); }
  }, { rootMargin: '-45% 0px -50% 0px' });
  links.forEach((_a, id) => { const s = document.getElementById(id); if (s) spy.observe(s); });

  /* ---------- Back to top (with scroll-progress ring) ---------- */
  const toTop = $('#toTop');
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
  toTop.addEventListener('click', () => {
    scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
    if (history.replaceState && location.hash) history.replaceState(null, '', location.pathname + location.search);
  });
  updateToTop();

  /* =========================================================
     Reveal-on-scroll + counters
     ========================================================= */
  const revealIO = new IntersectionObserver((entries) => {
    for (const en of entries) if (en.isIntersecting) { en.target.classList.add('in'); revealIO.unobserve(en.target); }
  }, { threshold: 0.12, rootMargin: '0px 0px -6% 0px' });
  let revealReady = false;
  function initReveal() {
    if (!revealReady) return;
    $$('.reveal:not(.in)').forEach((el) => revealIO.observe(el));
  }
  const countIO = new IntersectionObserver((entries) => {
    for (const en of entries) {
      if (!en.isIntersecting) continue;
      countIO.unobserve(en.target);
      const el = $('b', en.target);
      const to = +el.dataset.count;
      if (reduce) { el.textContent = to; continue; }
      const t0 = performance.now();
      const tick = (now) => {
        const p = Math.min(1, (now - t0) / 1400);
        el.textContent = Math.round(to * (1 - Math.pow(1 - p, 3)));
        if (p < 1) requestAnimationFrame(tick); else en.target.classList.add('done');
      };
      requestAnimationFrame(tick);
    }
  }, { threshold: 0.5 });
  $$('.stat').forEach((s) => countIO.observe(s));

  /* =========================================================
     Parallax engine (scroll + mouse depth)
     Each [data-speed] layer moves relative to its [data-px-root] section.
     ========================================================= */
  const layers = $$('[data-speed]').map((el) => ({
    el, root: el.closest('[data-px-root]'), speed: +el.dataset.speed, depth: +(el.dataset.depth || 0), rot: +(el.dataset.rot || 0),
    // data-prop="translate": use the independent `translate` property so reveal/hover `transform`s keep working
    indep: el.dataset.prop === 'translate',
  })).filter((l) => l.root);
  let mx = 0, my = 0, tmx = 0, tmy = 0, queued = false;
  function frame() {
    queued = false;
    mx += (tmx - mx) * 0.08; my += (tmy - my) * 0.08;
    const vh = innerHeight, cache = new Map();
    for (const l of layers) {
      let r = cache.get(l.root);
      if (!r) { r = l.root.getBoundingClientRect(); cache.set(l.root, r); }
      if (r.bottom < -300 || r.top > vh + 300) continue;
      const delta = r.top + r.height / 2 - vh / 2;
      const x = mx * l.depth, y = -delta * l.speed + my * l.depth;
      if (l.indep) { l.el.style.translate = `${x.toFixed(1)}px ${y.toFixed(1)}px`; continue; }
      l.el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)${l.rot ? ` rotate(${(delta * l.rot).toFixed(2)}deg)` : ''}`;
    }
    if (Math.abs(tmx - mx) > 0.002 || Math.abs(tmy - my) > 0.002) request();
  }
  function request() { if (!queued) { queued = true; requestAnimationFrame(frame); } }
  if (!reduce) {
    addEventListener('scroll', request, { passive: true });
    addEventListener('resize', request);
    $('#top').addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') return;
      tmx = (e.clientX / innerWidth - 0.5) * 2; tmy = (e.clientY / innerHeight - 0.5) * 2; request();
    });
    $('#top').addEventListener('pointerleave', () => { tmx = tmy = 0; request(); });
    request();
  }

  /* =========================================================
     Boot: language → content → loader exit
     ========================================================= */
  $('#year').textContent = new Date().getFullYear();

  async function boot() {
    if (legacyNewsLink()) return; // an old #news/<slug> link: go straight to the article page
    const qLang = new URLSearchParams(location.search).get('lang');
    const initial = LANGS.includes(qLang) ? qLang : (LANGS.includes(store.get('lang')) ? store.get('lang') : 'tet');
    const minDelay = new Promise((r) => setTimeout(r, reduce ? 200 : 2000));
    // never let slow third-party resources (web fonts) hold the loader hostage: cap the wait
    const loaded = Promise.race([
      new Promise((r) => (document.readyState === 'complete' ? r() : addEventListener('load', r, { once: true }))),
      new Promise((r) => setTimeout(r, 3200)),
    ]);
    const content = api('/api/public/content').then((c) => { state.content = c; }).catch(() => { state.content = { settings: {}, news: [], programs: [], team: [], partners: [], events: [], documents: [] }; });
    await setLang(initial, { persist: false });
    await Promise.all([content, loaded, minDelay]);
    renderDynamic();
    $('#loader').classList.add('done');
    document.documentElement.classList.remove('loading');
    const evSlug = location.hash.match(/^#event\/(.+)$/)?.[1];
    setTimeout(() => {
      revealReady = true; initReveal();
      if (!handleCancelHash() && evSlug) openEvent(decode(evSlug), { push: false });
    }, 350);
    // jump to deep-linked section after the loader (browser could not scroll while the page was locked)
    if (location.hash && !/^#(news|event|cancel)\//.test(location.hash)) setTimeout(() => document.getElementById(location.hash.slice(1))?.scrollIntoView(), 50);
  }
  boot();
})();
