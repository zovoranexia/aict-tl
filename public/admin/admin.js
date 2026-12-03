/* AICT-TL admin dashboard — vanilla SPA. Rendering uses textContent; the only innerHTML is the news editor, which only ever receives output of cleanHtml().
   The server enforces RBAC on every call; the UI only hides what the user cannot do. */
(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const LANGS = [['tet', 'TET'], ['pt', 'PT'], ['en', 'EN'], ['id', 'ID']];
  const NS = 'http://www.w3.org/2000/svg';
  const state = { user: null, cache: {} };
  const can = (p) => state.user?.permissions.includes(p);

  /* ---------------- helpers ---------------- */
  function h(tag, attrs = {}, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'value') el.value = v;
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, v);
    }
    for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid);
    return el;
  }
  const icon = (n) => { const s = document.createElementNS(NS, 'svg'); s.setAttribute('class', 'i'); s.setAttribute('aria-hidden', 'true'); const u = document.createElementNS(NS, 'use'); u.setAttribute('href', '#a-' + n); s.append(u); return s; };
  const btn = (label, cls, onclick, ic) => h('button', { class: 'btn ' + cls, type: 'button', onclick, ...(!label && ic === 'trash' ? { 'aria-label': 'Delete', title: 'Delete' } : {}) }, ic ? icon(ic) : null, label);
  const pick = (o) => (o && (o.tet || o.pt || o.en || o.id)) || '';
  const loc = (o) => (o && (o[I18N.lang] || pick(o))) || ''; // a name in the dashboard's current language
  // dates are always day/month/year and times 24-hour, whatever the browser's regional settings say
  const p2 = (n) => String(n).padStart(2, '0');
  const dmy = (d) => `${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()}`;
  const hm = (d) => `${p2(d.getHours())}:${p2(d.getMinutes())}`;
  const fmt = (s) => { if (!s) return '—'; const d = new Date(s.replace(' ', 'T') + 'Z'); return isNaN(d) ? s : `${dmy(d)}, ${hm(d)}`; };
  const fmtD = (s) => { if (!s) return '—'; const d = new Date(s.replace(' ', 'T') + 'Z'); return isNaN(d) ? s : dmy(d); };

  function toast(msg, err = false) {
    const t = h('div', { class: 'toast' + (err ? ' err' : ''), text: msg });
    $('#toasts').append(t);
    setTimeout(() => t.remove(), err ? 5500 : 3000);
  }

  async function api(path, { method = 'GET', body, form } = {}) {
    const opts = { method, headers: { 'X-Requested-With': 'aict' }, credentials: 'same-origin' };
    if (form) opts.body = form;
    else if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
    const res = await fetch('/api' + path, opts);
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && !path.startsWith('/auth/login')) { showAuth('login'); throw new Error('Session expired — please sign in again'); }
    if (res.status === 403 && data.code === 'PASSWORD_CHANGE') { showAuth('password'); throw new Error(data.error); }
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
  }
  const guard = (fn) => async (...a) => { try { return await fn(...a); } catch (e) { toast(e.message, true); } };

  /* ---------------- dialog ---------------- */
  const dlg = $('#dlg');
  function openDialog(title, body, { footer, wide } = {}) {
    const x = h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Close', onclick: () => dlg.close() }, icon('x'));
    // (replaceChildren(null) would insert the text "null")
    $('#dlgIn').replaceChildren(...[h('div', { class: 'dlg-h' }, h('h2', { id: 'dlgTitle', text: title }), x), body, footer].filter(Boolean));
    dlg.style.width = wide ? 'min(860px, calc(100% - 24px))' : '';
    if (!dlg.open) dlg.showModal();
    return dlg;
  }
  const closeDialog = () => dlg.open && dlg.close();
  function confirmBox(message, label = 'Delete') {
    return new Promise((resolve) => {
      const done = (v) => { dlg.removeEventListener('close', onClose); closeDialog(); resolve(v); };
      const onClose = () => resolve(false);
      openDialog('Please confirm', h('p', { text: message }), {
        footer: h('div', { class: 'dlg-f' }, btn('Cancel', '', () => done(false)), btn(label, 'primary', () => done(true))),
      });
      dlg.addEventListener('close', onClose, { once: true });
    });
  }

  /* ---------------- form fields ---------------- */
  /* A shared language switch for a whole form (used by the full-page news editor): the fields hide their own
     tabs, follow `active`, and report which languages they have text in so the bar can show the green dots. */
  function langSync(initial = LANGS[0][0]) {
    const s = { active: initial, subs: [], probes: [], bumpers: [] };
    s.on = (f) => s.subs.push(f);
    s.reg = (has) => s.probes.push(has);
    s.set = (l) => { s.active = l; s.subs.forEach((f) => f(l)); };
    s.has = (l) => s.probes.some((p) => p(l));
    let t = null;
    s.bump = () => { clearTimeout(t); t = setTimeout(() => s.bumpers.forEach((f) => f()), 300); }; // debounced: cheap while typing
    return s;
  }
  function langBar(sync) {
    const bar = h('div', { class: 'i18n-tabs post-langs', role: 'tablist' });
    const btns = {};
    const paint = () => { for (const [l] of LANGS) { btns[l].classList.toggle('on', l === sync.active); btns[l].setAttribute('aria-selected', String(l === sync.active)); btns[l].classList.toggle('filled', l !== sync.active && sync.has(l)); } };
    LANGS.forEach(([l, name]) => { btns[l] = h('button', { type: 'button', role: 'tab', text: name, onclick: () => { sync.set(l); paint(); } }); bar.append(btns[l]); });
    sync.bumpers.push(paint);
    return { el: bar, paint };
  }
  function i18nField(label, value = {}, { multiline = false, rows = 4, sync, cls } = {}) {
    const vals = { tet: '', pt: '', en: '', id: '', ...(value || {}) };
    if (sync) {
      const inputs = {};
      const wrapS = h('div', { class: 'field' }, h('span', { text: label }));
      LANGS.forEach(([l, name]) => {
        const el = multiline ? h('textarea', { rows, 'aria-label': `${label} (${name})` }) : h('input', { type: 'text', 'aria-label': `${label} (${name})`, class: cls });
        el.value = vals[l]; el.hidden = l !== sync.active;
        el.addEventListener('input', () => sync.bump());
        inputs[l] = el; wrapS.append(el);
      });
      sync.on((l) => { for (const [k] of LANGS) inputs[k].hidden = k !== l; });
      sync.reg((l) => !!inputs[l].value.trim());
      return { el: wrapS, get: () => Object.fromEntries(LANGS.map(([l]) => [l, inputs[l].value])) };
    }
    const inputs = {};
    const tabs = h('div', { class: 'i18n-tabs', role: 'tablist' });
    const box = h('div', { class: 'i18n' }, tabs);
    const wrap = h('div', {}, h('span', { class: 'lbl', text: label }), box);
    LANGS.forEach(([l, name], idx) => {
      const el = multiline ? h('textarea', { rows, 'aria-label': `${label} (${name})` }) : h('input', { type: 'text', 'aria-label': `${label} (${name})` });
      el.value = vals[l];
      el.hidden = idx !== 0;
      inputs[l] = el;
      const b = h('button', { type: 'button', role: 'tab', 'aria-selected': idx === 0 ? 'true' : 'false', class: idx === 0 ? 'on' : '', text: name, onclick: () => {
        LANGS.forEach(([k]) => { inputs[k].hidden = k !== l; });
        [...tabs.children].forEach((c) => { c.classList.toggle('on', c === b); c.setAttribute('aria-selected', String(c === b)); });
        inputs[l].focus();
      } });
      const mark = () => b.classList.toggle('filled', !!el.value.trim());
      el.addEventListener('input', mark); mark();
      tabs.append(b); box.append(el);
    });
    return { el: wrap, get: () => Object.fromEntries(LANGS.map(([l]) => [l, inputs[l].value])) };
  }
  /* ---------------- rich-text editor (news body) ----------------
     A small contenteditable editor. Whatever it holds is passed through cleanHtml() (a DOM allow-list that
     mirrors server/richtext.js) when loaded, pasted and read back; the server re-sanitises on save. */
  const RT_ALIAS = { b: 'strong', i: 'em', strike: 's', del: 's', ins: 'u', h1: 'h2', h5: 'h4', h6: 'h4', div: 'p', section: 'p', article: 'p', header: 'p', footer: 'p', main: 'p', figure: 'p', figcaption: 'p', pre: 'p', center: 'p', table: 'p', thead: 'p', tbody: 'p', tfoot: 'p', tr: 'p', td: 'p', th: 'p', dd: 'p', dt: 'p' };
  const RT_KEEP = new Set(['p', 'h2', 'h3', 'h4', 'blockquote', 'ul', 'ol', 'li', 'hr', 'br', 'strong', 'em', 'u', 's', 'a', 'img']);
  const RT_DROP = new Set(['script', 'style', 'iframe', 'object', 'embed', 'svg', 'math', 'noscript', 'template', 'textarea', 'select', 'head', 'title', 'link', 'meta']);
  const rtHref = (v) => { const s = String(v || '').replace(/[\u0000-\u001f\u007f-\u009f\s]+/g, ''); return s.length <= 2000 && /^(?:https?:\/\/[^"'<>`]+|mailto:[^"'<>`]+|tel:[+\d().-]+|\/(?!\/)[^"'<>`]*|#[\w-]+)$/i.test(s) ? s : ''; };
  const rtSrc = (v) => { const s = String(v || '').trim(); return s.length <= 500 && (/^\/uploads\/[\w.-]+$/.test(s) || /^https:\/\/[^\s"'<>`]+$/i.test(s)) ? s : ''; };
  function cleanHtml(html) {
    const doc = new DOMParser().parseFromString('<!doctype html><body>' + html, 'text/html'); // inert: nothing runs or loads
    const out = document.createElement('div');
    const walk = (src, dst) => {
      for (const n of src.childNodes) {
        if (n.nodeType === 3) { dst.append(document.createTextNode(n.nodeValue)); continue; }
        if (n.nodeType !== 1) continue;
        const raw = n.tagName.toLowerCase();
        if (RT_DROP.has(raw)) continue;
        const tag = RT_ALIAS[raw] || raw;
        if (!RT_KEEP.has(tag)) { walk(n, dst); continue; }
        const el = document.createElement(tag);
        if (tag === 'a') { const href = rtHref(n.getAttribute('href')); if (!href) { walk(n, dst); continue; } el.setAttribute('href', href); if (/^https?:/i.test(href)) { el.setAttribute('target', '_blank'); el.setAttribute('rel', 'noopener noreferrer'); } }
        if (tag === 'img') { const src2 = rtSrc(n.getAttribute('src')); if (!src2) continue; el.setAttribute('src', src2); el.setAttribute('alt', (n.getAttribute('alt') || '').slice(0, 300)); const pl = /\bimg-(left|center|right)\b/.exec(n.getAttribute('class') || ''); if (pl) el.className = 'img-' + pl[1]; }
        if (/^(p|h2|h3|h4|blockquote)$/.test(tag)) {
          const a = /\bta-(center|right|justify)\b/.exec(n.getAttribute('class') || '') || /text-align\s*:\s*(center|right|justify)/i.exec(n.getAttribute('style') || '') || /^(center|right|justify)$/i.exec(n.getAttribute('align') || '');
          if (a) el.className = 'ta-' + a[1].toLowerCase();
        }
        walk(n, el);
        if (/^(p|h2|h3|h4|blockquote|li)$/.test(tag) && !el.textContent.trim() && !el.querySelector('img,hr,ul,ol')) continue; // drop empty blocks
        dst.append(el);
      }
    };
    walk(doc.body, out);
    return out.innerHTML;
  }
  function textToHtml(text) {
    const box = document.createElement('div');
    for (const para of String(text || '').split(/\n{2,}/).map((s) => s.trim()).filter(Boolean)) {
      const p = document.createElement('p');
      para.split('\n').forEach((line, i) => { if (i) p.append(document.createElement('br')); p.append(document.createTextNode(line)); });
      box.append(p);
    }
    return box.innerHTML;
  }
  const rtEmpty = (html) => !/<img\b/.test(html) && html.replace(/<[^>]*>/g, '').replace(/&nbsp;|\s/g, '') === '';
  const ED_ICONS = {
    ul: '<path d="M8 6h13M8 12h13M8 18h13"/><circle cx="3.5" cy="6" r="1"/><circle cx="3.5" cy="12" r="1"/><circle cx="3.5" cy="18" r="1"/>',
    ol: '<path d="M10 6h11M10 12h11M10 18h11M4 6h1v4M4 10h2M6 18H4c0-1 2-2 2-3s-1-1.5-2-1"/>',
    quote: '<path d="M3 21c3 0 7-1 7-8V5c0-1.25-.76-2-2-2H4c-1.25 0-2 .75-2 2v6c0 1.25.75 2 2 2h4M15 21c3 0 7-1 7-8V5c0-1.25-.76-2-2-2h-4c-1.25 0-2 .75-2 2v6c0 1.25.75 2 2 2h4"/>',
    link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
    unlink: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71M3 3l18 18"/>',
    image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/>',
    hr: '<path d="M3 12h18"/>',
    imgleft: '<rect x="3" y="4" width="9" height="8" rx="1"/><path d="M15 5h6M15 9h6M3 16h18M3 20h18"/>',
    imgright: '<rect x="12" y="4" width="9" height="8" rx="1"/><path d="M3 5h6M3 9h6M3 16h18M3 20h18"/>',
    imgcenter: '<rect x="7" y="4" width="10" height="8" rx="1"/><path d="M3 16h18M3 20h18"/>',
    imgnone: '<rect x="3" y="4" width="10" height="8" rx="1"/><path d="M3 16h18M3 20h18"/>',
    pencil: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    undo: '<path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/>',
    redo: '<path d="M21 7v6h-6"/><path d="M3 17a9 9 0 0 1 9-9 9 9 0 0 1 6 2.3L21 13"/>',
    left: '<path d="M3 6h18M3 12h12M3 18h16"/>', center: '<path d="M3 6h18M7 12h10M5 18h14"/>', right: '<path d="M3 6h18M9 12h12M5 18h16"/>', full: '<path d="M3 6h18M3 12h18M3 18h18"/>',
    clear: '<path d="m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21"/><path d="M22 21H7"/><path d="m5 11 9 9"/>',
  };
  function edIcon(name) {
    const s = document.createElementNS(NS, 'svg');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'ed-i'); s.setAttribute('aria-hidden', 'true');
    s.innerHTML = ED_ICONS[name]; // static strings above, never user data
    return s;
  }
  function richI18nField(label, value = {}, format = 'html', { sync } = {}) {
    const vals = { tet: '', pt: '', en: '', id: '', ...(value || {}) };
    const areas = {}, codes = {}, panes = {}, tabBtns = {};
    let active = sync ? sync.active : LANGS[0][0], codeMode = false, saved = null;
    const area = () => areas[active];

    const tabs = h('div', { class: 'i18n-tabs', role: 'tablist' });
    const modeVisual = h('button', { type: 'button', class: 'rte-mode on', text: 'Visual' });
    const modeCode = h('button', { type: 'button', class: 'rte-mode', text: 'Code' });
    const count = h('span', { class: 'rte-count' });
    const stack = h('div', { class: 'rte-stack' });
    const tools = h('div', { class: 'rte-tools', role: 'toolbar', 'aria-label': 'Format' });
    const box = h('div', { class: 'i18n rte' }, sync ? null : tabs, tools, stack, h('div', { class: 'rte-foot' }, count));
    const wrap = h('div', {}, h('span', { class: 'lbl', text: label }), box);

    const inArea = () => { const s = getSelection(); return s && s.rangeCount && area().contains(s.anchorNode) ? s : null; };
    const remember = () => { const s = inArea(); if (s) saved = s.getRangeAt(0).cloneRange(); };
    const restore = () => { area().focus(); if (saved) { const s = getSelection(); s.removeAllRanges(); s.addRange(saved); } };
    const isEmpty = (l) => rtEmpty(codeMode ? cleanHtml(codes[l].value) : cleanHtml(areas[l].innerHTML));
    function refresh() {
      const text = codeMode ? codes[active].value.replace(/<[^>]*>/g, ' ') : area().textContent;
      const n = (text.match(/\S+/g) || []).length;
      count.textContent = `Word count: ${n}`;
      if (tabBtns[active]) tabBtns[active].classList.toggle('filled', !isEmpty(active));
      if (sync) sync.bump();
      area().classList.toggle('is-empty', !area().textContent.trim() && !area().querySelector('img'));
    }
    function cmd(name, arg) {
      if (codeMode) return;
      area().focus();
      document.execCommand(name, false, arg);
      remember(); refresh(); syncState();
    }

    /* ---- panes (one per language) ---- */
    LANGS.forEach(([l, name], idx) => {
      const a = h('div', { class: 'rte-area', contenteditable: 'true', role: 'textbox', 'aria-multiline': 'true', 'aria-label': `${label} (${name})` });
      a.innerHTML = (format === 'text' ? textToHtml(vals[l]) : cleanHtml(vals[l])) || '<p><br></p>'; // cleaned DOM output only
      const c = h('textarea', { class: 'rte-code', spellcheck: 'false', rows: 14, hidden: true, 'aria-label': `HTML (${name})` });
      a.addEventListener('input', () => { refresh(); remember(); });
      a.addEventListener('keyup', () => { remember(); syncState(); });
      a.addEventListener('mouseup', () => { remember(); syncState(); });
      a.addEventListener('focus', () => { try { document.execCommand('defaultParagraphSeparator', false, 'p'); } catch { /* ignore */ } });
      a.addEventListener('keydown', (e) => { hideBar(); if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openLink(); } });
      a.addEventListener('click', (e) => { const img = e.target.closest && e.target.closest('img'); if (img && a.contains(img)) selectImg(img); else hideBar(); });
      a.addEventListener('paste', (e) => {
        e.preventDefault();
        const dt = e.clipboardData; if (!dt) return;
        const html = dt.getData('text/html');
        const clean = html ? cleanHtml(html) : textToHtml(dt.getData('text/plain'));
        if (clean) document.execCommand('insertHTML', false, clean);
      });
      a.addEventListener('drop', (e) => { if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) e.preventDefault(); });
      c.addEventListener('input', refresh);
      const pane = h('div', { class: 'rte-pane', hidden: l !== active }, a, h('div', { class: 'rte-ph', 'aria-hidden': 'true', text: 'Write the article here…' }), c); // real text node so the dashboard translator can translate it
      areas[l] = a; codes[l] = c; panes[l] = pane; stack.append(pane);
      if (sync) return; // the shared language bar does the switching
      const b = h('button', { type: 'button', role: 'tab', 'aria-selected': idx === 0 ? 'true' : 'false', class: idx === 0 ? 'on' : '', text: name, onclick: () => {
        switchTo(l);
        [...tabs.querySelectorAll('[role=tab]')].forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-selected', String(x === b)); });
        (codeMode ? codes[l] : areas[l]).focus();
      } });
      tabBtns[l] = b; tabs.append(b);
    });
    function switchTo(l) {
      hideBar(); remember(); active = l; saved = null;
      for (const [k] of LANGS) panes[k].hidden = k !== l;
      refresh(); syncState();
    }
    function markAll() { for (const [l] of LANGS) if (tabBtns[l]) tabBtns[l].classList.toggle('filled', !isEmpty(l)); }
    if (sync) { sync.on(switchTo); sync.reg((l) => !isEmpty(l)); }
    else tabs.append(h('span', { class: 'sp' }), modeVisual, modeCode);

    /* ---- Visual / Code ---- */
    const pretty = (s) => s.replace(/(<\/(?:p|h[234]|li|ul|ol|blockquote)>|<hr>)/g, '$1\n').trim();
    function setMode(code) {
      if (code === codeMode) return;
      hideBar();
      for (const [l] of LANGS) {
        if (code) { codes[l].value = pretty(cleanHtml(areas[l].innerHTML)); }
        else { areas[l].innerHTML = cleanHtml(codes[l].value) || '<p><br></p>'; }
        areas[l].hidden = code; codes[l].hidden = !code;
      }
      codeMode = code;
      modeVisual.classList.toggle('on', !code); modeCode.classList.toggle('on', code);
      tools.classList.toggle('off', code);
      tools.querySelectorAll('button,select').forEach((x) => { if (!x.dataset.keep) x.disabled = code || x.dataset.locked === '1'; });
      (code ? codes[active] : areas[active]).focus(); refresh();
    }
    modeVisual.addEventListener('click', () => setMode(false));
    modeCode.addEventListener('click', () => setMode(true));

    /* ---- toolbar ---- */
    const stateBtns = [];
    const keepFocus = (e) => { if (e.target.closest('button')) e.preventDefault(); }; // keep the selection while clicking
    tools.addEventListener('mousedown', keepFocus);
    const fmtSel = h('select', { class: 'rte-sel', 'aria-label': 'Paragraph format', title: 'Paragraph format' },
      [['p', 'Paragraph'], ['h2', 'Heading 2'], ['h3', 'Heading 3'], ['h4', 'Heading 4']].map(([v, t]) => h('option', { value: v, text: t })));
    fmtSel.addEventListener('change', () => { restore(); cmd('formatBlock', '<' + fmtSel.value + '>'); });
    tools.append(fmtSel);
    function tool(title, content, run, stateCmd, locked) {
      const b = h('button', { type: 'button', class: 'rte-b', title, 'aria-label': title, onclick: run }, content);
      if (stateCmd) stateBtns.push([b, stateCmd]);
      if (locked) b.dataset.locked = '1';
      tools.append(b); return b;
    }
    const sep = () => tools.append(h('span', { class: 'rte-sep', 'aria-hidden': 'true' }));
    sep();
    tool('Bold', h('b', { text: 'B' }), () => cmd('bold'), 'bold');
    tool('Italic', h('i', { text: 'I' }), () => cmd('italic'), 'italic');
    tool('Underline', h('u', { text: 'U' }), () => cmd('underline'), 'underline');
    tool('Strikethrough', h('s', { text: 'S' }), () => cmd('strikeThrough'), 'strikeThrough');
    sep();
    tool('Bulleted list', edIcon('ul'), () => cmd('insertUnorderedList'), 'insertUnorderedList');
    tool('Numbered list', edIcon('ol'), () => cmd('insertOrderedList'), 'insertOrderedList');
    const quoteBtn = tool('Quote', edIcon('quote'), () => cmd('formatBlock', document.queryCommandValue('formatBlock') === 'blockquote' ? '<p>' : '<blockquote>'));
    sep();
    tool('Align left', edIcon('left'), () => cmd('justifyLeft'), 'justifyLeft');
    tool('Align center', edIcon('center'), () => cmd('justifyCenter'), 'justifyCenter');
    tool('Align right', edIcon('right'), () => cmd('justifyRight'), 'justifyRight');
    tool('Justify', edIcon('full'), () => cmd('justifyFull'), 'justifyFull');
    sep();
    tool('Insert link', edIcon('link'), () => openLink());
    tool('Remove link', edIcon('unlink'), () => cmd('unlink'));
    const imgBtn = tool('Insert image', edIcon('image'), () => fileIn.click(), null, !can('media.upload'));
    imgBtn.disabled = !can('media.upload');
    tool('Horizontal line', edIcon('hr'), () => cmd('insertHorizontalRule'));
    sep();
    tool('Clear formatting', edIcon('clear'), () => cmd('removeFormat'));
    tool('Undo', edIcon('undo'), () => cmd('undo'));
    tool('Redo', edIcon('redo'), () => cmd('redo'));

    function syncState() {
      if (codeMode || !inArea()) return;
      for (const [b, c] of stateBtns) { let on = false; try { on = document.queryCommandState(c); } catch { /* ignore */ } b.classList.toggle('on', on); }
      let v = ''; try { v = document.queryCommandValue('formatBlock').toLowerCase().replace(/[<>]/g, ''); } catch { /* ignore */ }
      fmtSel.value = ['p', 'h2', 'h3', 'h4'].includes(v) ? v : 'p';
      quoteBtn.classList.toggle('on', v === 'blockquote');
    }
    document.addEventListener('selectionchange', () => { if (box.isConnected && inArea()) syncState(); });

    /* ---- link popover ---- */
    const urlIn = h('input', { type: 'text', inputmode: 'url', placeholder: 'https://…', 'aria-label': 'Link address (URL)' });
    const linkPop = h('div', { class: 'rte-pop', hidden: true }, h('label', {}, h('span', { text: 'Link address (URL)' }), urlIn),
      btn('Apply', 'sm primary', () => applyLink()), btn('Cancel', 'sm', () => { linkPop.hidden = true; restore(); }));
    function openLink() {
      if (codeMode) return;
      remember();
      const s = inArea(); const a = s && s.anchorNode && (s.anchorNode.nodeType === 1 ? s.anchorNode : s.anchorNode.parentElement)?.closest('a');
      urlIn.value = a ? a.getAttribute('href') || '' : '';
      linkPop.hidden = false; urlIn.focus(); urlIn.select();
    }
    function applyLink() {
      let u = urlIn.value.trim();
      if (u && !/^([a-z][a-z0-9+.-]*:|\/|#)/i.test(u)) u = 'https://' + u;
      const href = rtHref(u);
      if (!href) { toast('Enter a valid link: https://…, mailto: or a path starting with /', true); urlIn.focus(); return; }
      linkPop.hidden = true; restore();
      if (saved && saved.collapsed) document.execCommand('insertHTML', false, `<a href="${href.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}">${href.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</a>`);
      else document.execCommand('createLink', false, href);
      remember(); refresh();
    }
    urlIn.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); applyLink(); }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); linkPop.hidden = true; restore(); }
    });

    /* ---- image popover (upload, then ask for the alternative text) ---- */
    const fileIn = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', hidden: true });
    const altIn = h('input', { type: 'text', maxlength: 300, 'aria-label': 'Alternative text (describe the image)' });
    const prev = h('img', { class: 'thumb', alt: '' });
    let pendingUrl = '', editingAlt = false;
    const imgOk = btn('Insert', 'sm primary', () => insertImage());
    const imgPop = h('div', { class: 'rte-pop', hidden: true }, prev, h('label', {}, h('span', { text: 'Alternative text (describe the image)' }), altIn),
      imgOk, btn('Cancel', 'sm', () => { imgPop.hidden = true; editingAlt = false; imgOk.textContent = 'Insert'; restore(); }));
    function insertImage() {
      if (editingAlt && selImg) { // changing the alt text of a picture already in the article
        selImg.setAttribute('alt', altIn.value.trim().slice(0, 300)); imgPop.hidden = true; editingAlt = false; imgOk.textContent = 'Insert'; picChanged(); return;
      }
      imgPop.hidden = true; restore();
      const alt = altIn.value.trim().replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
      document.execCommand('insertHTML', false, `<img src="${pendingUrl}" alt="${alt}">`);
      remember(); refresh();
    }
    fileIn.addEventListener('change', guard(async () => {
      const f = fileIn.files[0]; if (!f) return;
      remember();
      const fd = new FormData(); fd.append('file', f);
      imgBtn.disabled = true;
      try {
        const r = await api('/admin/upload', { method: 'POST', form: fd });
        pendingUrl = r.url; editingAlt = false; imgOk.textContent = 'Insert'; prev.src = r.url; altIn.value = ''; imgPop.hidden = false; altIn.focus();
      } finally { imgBtn.disabled = !can('media.upload'); fileIn.value = ''; }
    }));
    altIn.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); insertImage(); }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); imgPop.hidden = true; restore(); }
    });
    /* ---- picture toolbar: click a picture to place it left / centre / right, edit its alt text, or remove it ---- */
    let selImg = null;
    const placeOf = (img) => (/\bimg-(left|center|right)\b/.exec(img.className) || [])[1] || '';
    const pBtn = (title, ic, run) => h('button', { type: 'button', class: 'rte-b', title, 'aria-label': title, onclick: run }, edIcon(ic));
    const placeBtns = {
      left: pBtn('Align image left', 'imgleft', () => placePic('left')),
      center: pBtn('Align image center', 'imgcenter', () => placePic('center')),
      right: pBtn('Align image right', 'imgright', () => placePic('right')),
      none: pBtn('No alignment', 'imgnone', () => placePic('')),
    };
    const imgBar = h('div', { class: 'rte-imgbar', role: 'toolbar', 'aria-label': 'Image', hidden: true }, Object.values(placeBtns), h('span', { class: 'rte-sep', 'aria-hidden': 'true' }),
      pBtn('Edit alt text', 'pencil', () => { if (!selImg) return; editingAlt = true; prev.src = selImg.getAttribute('src'); altIn.value = selImg.getAttribute('alt') || ''; imgOk.textContent = 'Apply'; imgPop.hidden = false; altIn.focus(); }),
      pBtn('Remove image', 'x', () => { if (!selImg) return; const g = selImg; hideBar(); g.remove(); area().dispatchEvent(new Event('input', { bubbles: true })); }));
    imgBar.addEventListener('mousedown', (e) => e.preventDefault());
    function placePic(p) {
      if (!selImg) return;
      selImg.classList.remove('img-left', 'img-center', 'img-right');
      if (p) selImg.classList.add('img-' + p);
      picChanged();
    }
    function picChanged() { area().dispatchEvent(new Event('input', { bubbles: true })); posBar(); }
    function selectImg(img) { hideBar(); selImg = img; img.classList.add('is-sel'); posBar(); }
    function hideBar() { if (selImg) selImg.classList.remove('is-sel'); selImg = null; imgBar.hidden = true; imgOk.textContent = 'Insert'; editingAlt = false; }
    function posBar() {
      if (!selImg || !selImg.isConnected) { hideBar(); return; }
      const pane = panes[active];
      if (imgBar.parentNode !== pane) pane.append(imgBar);
      imgBar.hidden = false;
      const r = selImg.getBoundingClientRect(), p = pane.getBoundingClientRect();
      const w = imgBar.offsetWidth, hh = imgBar.offsetHeight;
      let top = r.top - p.top - hh - 6;
      if (top < 0) top = r.top - p.top + 8; // a picture at the very top: float the bar over it
      const left = Math.max(4, Math.min(r.left - p.left + r.width / 2 - w / 2, p.width - w - 4));
      imgBar.style.top = top + 'px'; imgBar.style.left = left + 'px';
      for (const [k, b] of Object.entries(placeBtns)) b.classList.toggle('on', placeOf(selImg) === k || (k === 'none' && !placeOf(selImg)));
    }

    if (sync) { modeVisual.dataset.keep = '1'; modeCode.dataset.keep = '1'; tools.append(h('span', { class: 'sp' }), modeVisual, modeCode); }
    tools.after(linkPop, imgPop, fileIn);
    refresh(); markAll();

    return {
      el: wrap,
      get: () => Object.fromEntries(LANGS.map(([l]) => {
        const html = cleanHtml(codeMode ? codes[l].value : areas[l].innerHTML);
        return [l, rtEmpty(html) ? '' : html];
      })),
    };
  }
  /* Date + time entry that always reads DD / MM / YYYY and 24-hour HH : mm (the native picker follows the browser's region). */
  function dateTimeInput() {
    const mk = (min, max, w, ph, label) => h('input', { type: 'number', class: 'dt-n', min, max, step: 1, inputmode: 'numeric', placeholder: ph, 'aria-label': label, style: `width:${w}` });
    const D = mk(1, 31, '3.4rem', 'DD', 'Day'), M = mk(1, 12, '3.4rem', 'MM', 'Month'), Y = mk(2000, 2100, '4.8rem', 'YYYY', 'Year'), H = mk(0, 23, '3.4rem', 'HH', 'Hour'), I = mk(0, 59, '3.4rem', 'mm', 'Minute');
    const sep = (t) => h('span', { class: 'dt-sep', 'aria-hidden': 'true', text: t });
    const el = h('div', { class: 'dt-row' }, D, sep('/'), M, sep('/'), Y, h('span', { class: 'dt-gap' }), H, sep(':'), I);
    return {
      el,
      set(str) { // 'YYYY-MM-DDTHH:MM' (an empty or unreadable value clears the fields)
        const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/.exec(str || '');
        [D, M, Y, H, I].forEach((i) => { i.value = ''; });
        if (m) { Y.value = m[1]; M.value = m[2]; D.value = m[3]; H.value = m[4]; I.value = m[5]; }
      },
      value() { // 'YYYY-MM-DDTHH:MM', '' when everything is empty, null when it is not a real date and time
        const v = [D, M, Y, H, I].map((i) => i.value.trim());
        if (v.every((x) => !x)) return '';
        if (v.some((x) => !/^\d+$/.test(x))) return null;
        const [d, mo, yr, hr, mi] = v.map(Number);
        const t = new Date(yr, mo - 1, d, hr, mi);
        if (yr < 2000 || yr > 2100 || hr > 23 || mi > 59 || t.getFullYear() !== yr || t.getMonth() !== mo - 1 || t.getDate() !== d) return null;
        return `${yr}-${p2(mo)}-${p2(d)}T${p2(hr)}:${p2(mi)}`;
      },
    };
  }
  function dateTimeField(label, value = '', { required } = {}) {
    const dt = dateTimeInput(); dt.set(value);
    return { el: h('div', { class: 'field' }, h('span', { text: label }), dt.el), get() { const v = dt.value(); if (v === null || (required && !v)) throw new Error('Enter a valid date and time'); return v; } };
  }
  function textField(label, value = '', { type = 'text', required, max, help, name } = {}) {
    const input = h('input', { type, required, maxlength: max, name });
    input.value = value ?? '';
    return { el: h('label', { class: 'field' }, h('span', { text: label }), input, help ? h('small', { class: 'muted', text: help }) : null), get: () => (type === 'number' ? Number(input.value || 0) : input.value), input };
  }
  function selectField(label, options, value) {
    const s = h('select', {}, options.map(([v, t]) => h('option', { value: v, text: t })));
    s.value = value ?? options[0][0];
    return { el: h('label', { class: 'field' }, h('span', { text: label }), s), get: () => s.value, input: s };
  }
  function checkField(label, value = true) {
    const c = h('input', { type: 'checkbox' }); c.checked = !!value;
    return { el: h('label', { class: 'check' }, c, label), get: () => c.checked };
  }
  function textareaField(label, value = '', rows = 4) {
    const t = h('textarea', { rows }); t.value = value;
    return { el: h('label', { class: 'field' }, h('span', { text: label }), t), get: () => t.value };
  }
  function imageField(label, value = '') {
    let url = value || '';
    const img = h('img', { class: 'thumb', alt: '', hidden: !url, src: url || null });
    const file = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', hidden: true });
    const clear = btn('Remove', 'sm', () => { url = ''; img.hidden = true; img.removeAttribute('src'); clear.hidden = true; });
    clear.hidden = !url;
    const up = btn(can('media.upload') ? 'Upload image' : 'No upload permission', 'sm', () => file.click(), 'upload');
    up.disabled = !can('media.upload');
    file.addEventListener('change', guard(async () => {
      const f = file.files[0]; if (!f) return;
      const fd = new FormData(); fd.append('file', f);
      up.disabled = true;
      try { const r = await api('/admin/upload', { method: 'POST', form: fd }); url = r.url; img.src = url; img.hidden = false; clear.hidden = false; toast('Image uploaded'); }
      finally { up.disabled = !can('media.upload'); file.value = ''; }
    }));
    return { el: h('div', {}, h('span', { class: 'lbl', text: label }), h('div', { class: 'imgpick' }, img, up, clear, file)), get: () => url };
  }

  function fileField(label, { accept, help } = {}) {
    const input = h('input', { type: 'file', accept });
    return { el: h('label', { class: 'field' }, h('span', { text: label }), input, help ? h('small', { class: 'muted', text: help }) : null), get: () => input.files[0] || null, input };
  }

  /** Modal form: fields = { key: fieldObj }, onSave(values) must return a promise */
  function formDialog(title, fields, onSave, { wide, extra } = {}) {
    const form = h('form', { novalidate: true }, Object.values(fields).map((f) => f.el), extra || null);
    const msg = h('p', { class: 'msg err', role: 'alert' });
    const save = h('button', { class: 'btn primary', type: 'submit', text: 'Save' });
    const foot = h('div', { class: 'dlg-f' }, btn('Cancel', '', closeDialog), save);
    form.append(msg, foot);
    form.addEventListener('submit', async (e) => {
      e.preventDefault(); msg.textContent = ''; save.disabled = true;
      try {
        const values = Object.fromEntries(Object.entries(fields).map(([k, f]) => [k, f.get()]));
        await onSave(values);
        closeDialog();
      } catch (err) { msg.textContent = err.message; } finally { save.disabled = false; }
    });
    openDialog(title, form, { wide });
  }

  /* ---------------- table ---------------- */
  function table(cols, rows, { onRow, rowClass } = {}) {
    if (!rows.length) return h('div', { class: 'empty', text: 'Nothing here yet.' });
    const head = h('tr', {}, cols.map((c) => h('th', { text: c.label })));
    const body = rows.map((r) => {
      const tr = h('tr', { class: rowClass ? rowClass(r) : '' }, cols.map((c) => {
        const v = c.render(r);
        const td = h('td', { class: c.act ? 'act' : '' });
        td.append(v instanceof Node ? v : document.createTextNode(v ?? ''));
        return td;
      }));
      return tr;
    });
    return h('div', { class: 'tbl-wrap' }, h('table', {}, h('thead', {}, head), h('tbody', {}, body)));
  }
  const badge = (text, kind = '') => h('span', { class: 'badge ' + kind, text });
  const toolbar = (...items) => h('div', { class: 'toolbar' }, ...items);

  /* =========================================================
     VIEWS
     ========================================================= */
  const views = {};

  /* ---- Dashboard ---- */
  views.dashboard = {
    title: 'Dashboard', perm: 'dashboard.view',
    async render(root) {
      const s = await api('/admin/stats');
      const k = (label, value, sub) => h('div', { class: 'card kpi' }, h('small', { text: label }), h('b', { translate: 'no', text: String(value) }), h('span', { text: sub || '' }));
      const kpis = h('div', { class: 'kpis' });
      if (s.applications) kpis.append(k('Pending applications', s.applications.pending, `${s.applications.approved} approved · ${s.applications.rejected} rejected`));
      if (s.messages) kpis.append(k('Unread messages', s.messages.unread, `${s.messages.total} total`));
      if (s.news) kpis.append(k('News', s.news.published, `${s.news.total - s.news.published} drafts`));
      if (s.events) kpis.append(k('Upcoming events', s.events.upcoming, s.events.registrations != null ? `${s.events.registrations} registrations` : ''));
      if (s.programs != null) kpis.append(k('Active programs', s.programs));
      if (s.team != null) kpis.append(k('Team members', s.team));
      if (s.users != null) kpis.append(k('Active users', s.users));

      root.append(h('p', { class: 'muted', text: `Welcome back, ${state.user.name}.` }), kpis);

      const grid = h('div', { class: 'grid2' });
      if (s.weekly) {
        const days = [];
        for (let i = 6; i >= 0; i--) { const d = new Date(Date.now() - i * 864e5); days.push(d.toISOString().slice(0, 10)); }
        const map = Object.fromEntries(s.weekly.map((w) => [w.d, w.n]));
        const max = Math.max(1, ...days.map((d) => map[d] || 0));
        grid.append(h('div', { class: 'card pad' }, h('h2', { text: 'Inbound activity — last 7 days' }),
          h('div', { class: 'bars' }, days.map((d) => {
            const n = map[d] || 0;
            const bar = h('i'); bar.style.height = Math.max(3, (n / max) * 120) + 'px';
            return h('div', { class: 'bar', title: `${d}: ${n}` }, h('em', { text: String(n) }), bar, h('span', { text: new Date(d + 'T00:00:00').toLocaleDateString(I18N.locale, { weekday: 'short' }) }));
          })),
          h('p', { class: 'sub', text: 'Contact messages + membership applications' })));
      }
      const side = h('div', {});
      if (s.recentApplications) side.append(h('div', { class: 'card pad', style: 'margin-bottom:1.2rem' }, h('h2', { text: 'Latest applications' }),
        s.recentApplications.length ? h('ul', { class: 'list' }, s.recentApplications.map((a) => h('li', {}, h('a', { href: '#/applications', translate: 'no', text: a.name }), badge(a.status, a.status === 'approved' ? 'ok' : a.status === 'rejected' ? 'bad' : 'warn')))) : h('p', { class: 'muted', text: 'No applications yet.' })));
      if (s.recentMessages) side.append(h('div', { class: 'card pad' }, h('h2', { text: 'Latest messages' }),
        s.recentMessages.length ? h('ul', { class: 'list' }, s.recentMessages.map((m) => h('li', {}, h('a', { href: '#/messages', translate: 'no', text: m.subject || m.name }), h('span', { class: 'sub', text: fmtD(m.created_at) })))) : h('p', { class: 'muted', text: 'No messages yet.' })));
      grid.append(side);
      root.append(grid);
    },
  };

  /* ---- Generic content resources ---- */
  function resourceView({ key, title, perm, columns, openForm, sortHint, extraActions }) {
    views[key] = {
      title, perm: perm + '.read',
      async render(root) {
        const load = async () => {
          const rows = await api('/admin/' + key);
          const q = search.value.trim().toLowerCase();
          const shown = q ? rows.filter((r) => JSON.stringify(r).toLowerCase().includes(q)) : rows;
          holder.replaceChildren(card(table([...columns, {
            label: '', act: true, render: (r) => h('span', {},
              extraActions ? extraActions(r, load) : null,
              can(perm + '.write') ? btn('Edit', 'sm', () => openForm(r, load), 'edit') : null,
              can(perm + '.delete') ? btn('', 'sm danger', guard(async () => { if (await confirmBox('Delete this item permanently?')) { await api(`/admin/${key}/${r.id}`, { method: 'DELETE' }); toast('Deleted'); load(); } }), 'trash') : null),
          }], shown)));
        };
        const search = h('input', { type: 'search', placeholder: 'Search…', 'aria-label': 'Search', oninput: () => load().catch(() => {}) });
        const holder = h('div');
        root.append(toolbar(search, h('span', { class: 'sp' }), sortHint ? h('span', { class: 'sub', text: sortHint }) : null, can(perm + '.write') ? btn('New', 'primary', () => openForm(null, load), 'plus') : null), holder);
        await load();
      },
    };
  }
  const card = (...k) => h('div', { class: 'card' }, ...k);
  const thumbCell = (src) => (src ? h('img', { class: 'thumb', src, alt: '' }) : h('span', { class: 'thumb', style: 'display:block' }));

  // News
  resourceView({
    key: 'news', title: 'News', perm: 'news',
    columns: [
      { label: '', render: (r) => thumbCell(r.image) },
      { label: 'Title', render: (r) => h('div', {}, h('b', { translate: 'no', text: pick(r.title) }), h('div', { class: 'sub', translate: 'no', text: '/' + r.slug })) },
      { label: 'Category', render: (r) => (r.category ? h('span', { translate: 'no', text: loc(r.category) }) : h('span', { class: 'muted', text: '—' })) },
      { label: 'Status', render: (r) => (isScheduled(r) ? badge('Scheduled', 'warn') : badge(r.status, r.status === 'published' ? 'ok' : 'warn')) },
      { label: 'Published', render: (r) => (r.status === 'published' ? fmtD(r.published_at) : '—') },
    ],
    openForm(row) { location.hash = row ? '#/news/' + row.id : '#/news/new'; }, // news has its own full-page editor
  });
  const newsList = views.news.render;
  views.news.render = (root, args = []) => (args[0] ? newsEditor(root, args[0]) : newsList(root));

  // "published" with a date still in the future = scheduled: the site shows it only once that time has come
  const utcDate = (s) => (s ? new Date(s.replace(' ', 'T') + 'Z') : null);
  const isScheduled = (r) => r.status === 'published' && !!r.published_at && utcDate(r.published_at) > new Date();

  /* Full-page news editor: content on the left, publishing + details on the right (like a blog CMS). */
  async function newsEditor(root, arg) {
    if (!can('news.write')) { location.hash = '#/news'; return; }
    let row = null;
    if (arg !== 'new') {
      row = (await api('/admin/news')).find((r) => String(r.id) === arg);
      if (!row) { location.hash = '#/news'; return; }
    }
    const sync = langSync(LANGS.some(([l]) => l === I18N.lang) ? I18N.lang : LANGS[0][0]); // start in the dashboard's own language
    const f = {
      title: i18nField('Title', row?.title, { sync, cls: 'post-title' }),
      excerpt: i18nField('Excerpt (shown on the card)', row?.excerpt, { multiline: true, rows: 3, sync }),
      body: richI18nField('Body', row?.body, row?.body_format || 'html', { sync }),
      image: imageField('Cover image', row?.image),
    };
    const status = selectField('Status', [['draft', 'Draft'], ['published', 'Published']], row?.status || 'draft');
    const cats = await api('/admin/news-categories').catch(() => []); // the editor still opens if categories are unavailable
    const catSel = h('select', {}, h('option', { value: '', text: 'No category' }), cats.map((c) => h('option', { value: String(c.id), translate: 'no', text: loc(c.name) })));
    catSel.value = row ? (row.category_id ? String(row.category_id) : '') : (cats[0] ? String(cats[0].id) : '');
    const category = { el: h('label', { class: 'field' }, h('span', { text: 'Category' }), catSel, h('a', { class: 'muted post-managecat', href: '#/news-categories', text: 'Manage categories' })), get: () => catSel.value };
    const bar = langBar(sync);
    const pad = (...k) => h('div', { class: 'card pad' }, ...k);
    const canPublish = can('news.publish');
    // editing something that is already live is a publishing act: without the permission the save is refused by the server too
    const locked = !canPublish && row?.status === 'published';
    if (!canPublish) status.input.disabled = true;

    const badgeHolder = h('div', { class: 'post-state' });
    // publish date: empty = "immediately"; a future date schedules the article
    let when = utcDate(row?.published_at);
    const whenBox = h('div', { class: 'post-when' });
    const whenPanel = h('div', { class: 'post-when-panel', hidden: true });
    const whenInput = dateTimeInput();
    const toLocalInput = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}T${p2(d.getHours())}:${p2(d.getMinutes())}`;
    const fmtWhen = (d) => `${dmy(d)}, ${hm(d)}`;
    whenPanel.append(whenInput.el,
      h('div', { class: 'post-when-btns' },
        btn('OK', 'sm primary', () => { const v = whenInput.value(); if (!v) { toast('Enter a valid date and time', true); return; } when = new Date(v); dirty = true; whenPanel.hidden = true; paint(); }),
        btn('Cancel', 'sm', () => { whenPanel.hidden = true; }),
        btn('Publish immediately', 'sm', () => { when = null; dirty = true; whenPanel.hidden = true; paint(); })));
    const note = h('p', { class: 'muted post-note' });
    const msg = h('p', { class: 'msg err', role: 'alert' });
    const saveBtn = h('button', { type: 'button', class: 'btn primary save' });
    const addr = h('div', { class: 'post-addr' });
    const setTitle = () => { const t = row ? 'Edit news' : 'New news'; $('#pageTitle').textContent = t; document.title = `${t} · AICT-TL Admin`; };
    function paint() {
      const pub = status.get() === 'published';
      const live = row?.status === 'published';
      const future = !!when && when > new Date();
      badgeHolder.replaceChildren(row && isScheduled(row) ? badge('Scheduled', 'warn') : badge(row?.status || 'draft', live ? 'ok' : 'warn'));
      const label = live && !future ? 'Published on:' : ((live || pub) && future ? 'Scheduled for:' : 'Publish:');
      const editBtn = h('button', { type: 'button', class: 'linkbtn', disabled: !canPublish, text: 'Edit', onclick: () => { whenInput.set(toLocalInput(when || new Date())); whenPanel.hidden = !whenPanel.hidden; } });
      whenBox.replaceChildren(h('span', { class: 'post-when-l', text: label }), ' ', when ? h('b', { translate: 'no', text: fmtWhen(when) }) : h('b', { text: 'immediately' }), h('span', { class: 'sp' }), editBtn);
      whenPanel.querySelector('.btn:last-child').hidden = live; // "publish immediately" only makes sense before it is live
      saveBtn.textContent = !pub ? 'Save draft' : (live ? 'Update' : (future ? 'Schedule' : 'Publish'));
      saveBtn.disabled = locked;
      note.textContent = locked || !canPublish ? 'You need the news.publish permission to change this.'
        : (pub ? (future ? 'It will appear on the website at the chosen date and time.' : 'Visible to everyone on the website.') : 'Drafts are visible to staff only.');
      addr.replaceChildren(...(row ? [h('span', { class: 'lbl', text: 'Address' }), h('code', { translate: 'no', text: '/news/' + row.slug }),
        row.status === 'published' ? h('a', { class: 'btn sm', href: '/news/' + row.slug, target: '_blank', rel: 'noopener', text: 'View on website' }) : null] : []));
      setTitle();
    }
    status.input.addEventListener('change', paint);

    let dirty = false;
    root.addEventListener('input', () => { dirty = true; });
    root.addEventListener('change', () => { dirty = true; });
    root.addEventListener('click', (e) => { if (e.target.closest('.imgpick')) dirty = true; });
    state.leave = () => dirty;

    saveBtn.addEventListener('click', async () => {
      msg.textContent = ''; saveBtn.disabled = true;
      try {
        const v = { title: f.title.get(), excerpt: f.excerpt.get(), body: f.body.get(), image: f.image.get(), category_id: category.get(), status: status.get(), published_at: when ? when.toISOString() : '' };
        const wasNew = !row;
        row = await api(row ? `/admin/news/${row.id}` : '/admin/news', { method: row ? 'PUT' : 'POST', body: v });
        when = utcDate(row.published_at);
        dirty = false; toast('Saved');
        if (wasNew) setHash('#/news/' + row.id); // the page now edits the saved article (no reload, nothing is lost)
      } catch (e) { msg.textContent = e.message; }
      paint();
    });

    // picking another dashboard language at the top also switches the editor's language tab
    const follow = (e) => {
      if (!root.isConnected) { document.removeEventListener('i18n:change', follow); return; }
      if (LANGS.some(([l]) => l === e.detail.lang)) { sync.set(e.detail.lang); bar.paint(); }
    };
    document.addEventListener('i18n:change', follow);
    root.style.setProperty('--topbar-h', ($('.top')?.offsetHeight || 64) + 'px');
    paint(); bar.paint();
    root.append(h('div', { class: 'post-ed' },
      h('a', { class: 'post-back', href: '#/news' }, '← ', h('span', { text: 'Back to news' })),
      h('div', { class: 'post-grid' },
        pad(bar.el, h('p', { class: 'post-hint', text: 'Write in at least one language. A language left empty shows the text of another language (Tetum first).' }), f.title.el, f.excerpt.el, f.body.el),
        h('aside', { class: 'post-side' },
          pad(h('h3', { class: 'side-h', text: 'Publishing' }), badgeHolder, status.el, whenBox, whenPanel, saveBtn, msg, note),
          pad(h('h3', { class: 'side-h', text: 'Details' }), category.el, f.image.el, addr)))));
  }

  // News categories
  resourceView({
    key: 'news-categories', title: 'News categories', perm: 'news', sortHint: 'Ordered by "Sort order"',
    columns: [
      { label: '#', render: (r) => String(r.sort_order) },
      { label: 'Name', render: (r) => h('div', {}, h('b', { translate: 'no', text: loc(r.name) }), h('div', { class: 'sub', translate: 'no', text: '/' + r.slug })) },
    ],
    openForm(row, reload) {
      const f = { name: i18nField('Name', row?.name), sort_order: textField('Sort order', row?.sort_order ?? 0, { type: 'number' }) };
      formDialog(row ? 'Edit category' : 'New category', f, async (v) => {
        await api(row ? `/admin/news-categories/${row.id}` : '/admin/news-categories', { method: row ? 'PUT' : 'POST', body: v });
        toast('Saved'); reload();
      });
    },
  });

  // Programs
  const ICONS = ['school', 'flask', 'scale', 'handshake', 'spark', 'globe', 'shield', 'code', 'users', 'wifi'];
  resourceView({
    key: 'programs', title: 'Programs', perm: 'programs', sortHint: 'Ordered by "Sort order"',
    columns: [
      { label: '#', render: (r) => String(r.sort_order) },
      { label: 'Program', render: (r) => h('div', {}, h('b', { text: pick(r.title) }), h('div', { class: 'sub', text: pick(r.description).slice(0, 90) })) }, // seeded programs have dictionary entries on purpose
      { label: 'Icon', render: (r) => r.icon },
      { label: 'Visible', render: (r) => badge(r.active ? 'Yes' : 'Hidden', r.active ? 'ok' : '') },
    ],
    openForm(row, reload) {
      const f = {
        title: i18nField('Title', row?.title),
        description: i18nField('Description', row?.description, { multiline: true, rows: 3 }),
        icon: selectField('Icon', ICONS.map((i) => [i, i]), row?.icon || 'spark'),
        image: imageField('Image (optional)', row?.image),
        sort_order: textField('Sort order', row?.sort_order ?? 0, { type: 'number' }),
        active: checkField('Visible on website', row ? row.active : true),
      };
      formDialog(row ? 'Edit program' : 'New program', f, async (v) => { await api(row ? `/admin/programs/${row.id}` : '/admin/programs', { method: row ? 'PUT' : 'POST', body: v }); toast('Saved'); reload(); });
    },
  });

  // Team
  const ORGANS = [['direcao', 'Direção (Board)'], ['fiscal', 'Conselho Fiscal'], ['assembleia', 'Assembleia Geral']];
  resourceView({
    key: 'team', title: 'Organs & Team', perm: 'team',
    columns: [
      { label: '', render: (r) => thumbCell(r.photo) },
      { label: 'Name', render: (r) => h('div', {}, h('b', { translate: 'no', text: r.name }), h('div', { class: 'sub', translate: 'no', text: pick(r.position) })) },
      { label: 'Organ', render: (r) => (ORGANS.find((o) => o[0] === r.organ) || [])[1] || r.organ },
      { label: '#', render: (r) => String(r.sort_order) },
      { label: 'Visible', render: (r) => badge(r.active ? 'Yes' : 'Hidden', r.active ? 'ok' : '') },
    ],
    openForm(row, reload) {
      const f = {
        name: textField('Full name', row?.name, { required: true, max: 120 }),
        position: i18nField('Position', row?.position),
        organ: selectField('Organ', ORGANS, row?.organ || 'direcao'),
        photo: imageField('Photo (optional)', row?.photo),
        sort_order: textField('Sort order', row?.sort_order ?? 0, { type: 'number' }),
        active: checkField('Visible on website', row ? row.active : true),
      };
      formDialog(row ? 'Edit member' : 'New member', f, async (v) => { await api(row ? `/admin/team/${row.id}` : '/admin/team', { method: row ? 'PUT' : 'POST', body: v }); toast('Saved'); reload(); });
    },
  });

  // Partners
  resourceView({
    key: 'partners', title: 'Partners', perm: 'partners',
    columns: [
      { label: '', render: (r) => thumbCell(r.logo) },
      { label: 'Name', render: (r) => h('div', {}, h('b', { translate: 'no', text: r.name }), h('div', { class: 'sub', translate: 'no', text: r.url })) },
      { label: '#', render: (r) => String(r.sort_order) },
      { label: 'Visible', render: (r) => badge(r.active ? 'Yes' : 'Hidden', r.active ? 'ok' : '') },
    ],
    openForm(row, reload) {
      const f = {
        name: textField('Name', row?.name, { required: true, max: 120 }),
        url: textField('Website (https://…)', row?.url, { max: 300 }),
        logo: imageField('Logo', row?.logo),
        sort_order: textField('Sort order', row?.sort_order ?? 0, { type: 'number' }),
        active: checkField('Visible on website', row ? row.active : true),
      };
      formDialog(row ? 'Edit partner' : 'New partner', f, async (v) => { await api(row ? `/admin/partners/${row.id}` : '/admin/partners', { method: row ? 'PUT' : 'POST', body: v }); toast('Saved'); reload(); });
    },
  });


  // Events (agenda) + registrations
  const fmtEv = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/.exec(s || ''); return m ? `${m[3]}/${m[2]}/${m[1]}, ${m[4]}:${m[5]}` : (s || '—'); };
  resourceView({
    key: 'events', title: 'Events', perm: 'events', sortHint: 'Newest first · times are Dili time (UTC+9)',
    columns: [
      { label: '', render: (r) => thumbCell(r.image) },
      { label: 'Event', render: (r) => h('div', {}, h('b', { translate: 'no', text: pick(r.title) }), h('div', { class: 'sub', translate: 'no', text: r.location || '—' })) },
      { label: 'Starts', render: (r) => fmtEv(r.starts_at) },
      { label: 'Status', render: (r) => badge(r.status, r.status === 'published' ? 'ok' : 'warn') },
      { label: 'Registered', render: (r) => (r.registration_open ? `${r.registered}${r.capacity ? ' / ' + r.capacity : ''}` : 'Closed') },
    ],
    extraActions: (r) => (can('registrations.read') ? btn('Registrations', 'sm', () => openRegistrations(r), 'user') : null),
    openForm(row, reload) {
      const f = {
        title: i18nField('Title', row?.title),
        summary: i18nField('Summary (shown on the card)', row?.summary, { multiline: true, rows: 2 }),
        details: i18nField('Details (blank line = new paragraph; plain text)', row?.details, { multiline: true, rows: 7 }),
        location: textField('Venue', row?.location, { max: 200 }),
        starts_at: dateTimeField('Starts (Dili time)', row?.starts_at, { required: true }),
        ends_at: dateTimeField('Ends (optional)', row?.ends_at),
        image: imageField('Cover image (optional)', row?.image),
        registration_open: checkField('Open for online registration', row ? row.registration_open : false),
        capacity: textField('Capacity', row?.capacity ?? 0, { type: 'number', help: '0 = unlimited. When full, the website shows “Event full”.' }),
        status: selectField('Status', [['draft', 'Draft (hidden)'], ['published', 'Published']], row?.status || 'draft'),
      };
      formDialog(row ? 'Edit event' : 'New event', f, async (v) => {
        await api(row ? `/admin/events/${row.id}` : '/admin/events', { method: row ? 'PUT' : 'POST', body: v });
        toast('Saved'); reload(); refreshBadges();
      }, { wide: true });
    },
  });
  const openRegistrations = guard(async (ev) => {
    const draw = async () => {
      const { rows, event } = await api(`/admin/events/${ev.id}/registrations`);
      const confirmed = rows.filter((r) => r.status === 'confirmed').length;
      const body = h('div', {},
        h('p', { class: 'muted', text: (event.capacity ? `${confirmed} confirmed of ${event.capacity} places · ${rows.length - confirmed} cancelled` : `${confirmed} confirmed · ${rows.length - confirmed} cancelled`) }),
        can('registrations.manage') ? toolbar(h('span', { class: 'sp' }), h('a', { class: 'btn', href: `/api/admin/events/${ev.id}/registrations.csv`, download: '' }, icon('upload'), 'Export CSV')) : null,
        card(table([
          { label: 'Person', render: (r) => h('div', {}, h('b', { translate: 'no', text: r.name }), h('div', { class: 'sub', translate: 'no', text: r.email + (r.organization ? ' · ' + r.organization : '') })) },
          { label: 'Phone', render: (r) => r.phone || '—' },
          { label: 'Status', render: (r) => badge(r.status, r.status === 'confirmed' ? 'ok' : '') },
          { label: 'Registered', render: (r) => fmt(r.created_at) },
          { label: '', act: true, render: (r) => (can('registrations.manage') ? h('span', {},
            r.status === 'confirmed' ? btn('Cancel', 'sm', guard(async () => { if (await confirmBox(`Cancel the registration of ${r.name}?`, 'Cancel registration')) { await api('/admin/registrations/' + r.id, { method: 'PATCH', body: { status: 'cancelled' } }); toast('Registration cancelled'); openRegistrations(ev); } })) : null,
            btn('', 'sm danger', guard(async () => { if (await confirmBox(`Delete the registration of ${r.name} permanently?`)) { await api('/admin/registrations/' + r.id, { method: 'DELETE' }); toast('Deleted'); openRegistrations(ev); } }), 'trash')) : '') },
        ], rows)));
      openDialog(`Registrations — ${pick(ev.title)}`, body, { wide: true });
    };
    await draw();
  });

  // Official documents
  const DOC_CATS = [['statute', 'Statutes'], ['regulation', 'Regulations'], ['report', 'Reports'], ['form', 'Forms'], ['other', 'Other']];
  const fmtBytes = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');
  resourceView({
    key: 'documents', title: 'Documents', perm: 'documents', sortHint: 'Ordered by "Sort order"',
    columns: [
      { label: '#', render: (r) => String(r.sort_order) },
      { label: 'Document', render: (r) => h('div', {}, h('b', { translate: 'no', text: pick(r.title) }), h('div', { class: 'sub', text: `${r.filename} · ${fmtBytes(r.size)}` })) },
      { label: 'Category', render: (r) => (DOC_CATS.find((c) => c[0] === r.category) || [])[1] || r.category },
      { label: 'Status', render: (r) => badge(r.status, r.status === 'published' ? 'ok' : 'warn') },
      { label: 'Downloads', render: (r) => String(r.downloads) },
    ],
    openForm(row, reload) {
      const f = {
        title: i18nField('Title', row?.title),
        description: i18nField('Description (optional)', row?.description, { multiline: true, rows: 2 }),
        category: selectField('Category', DOC_CATS, row?.category || 'other'),
        file: fileField(row ? 'Replace file (optional)' : 'File', { accept: '.pdf,.docx,.xlsx', help: row ? `Current: ${row.filename}. PDF, Word (.docx) or Excel (.xlsx), up to 15 MB.` : 'PDF, Word (.docx) or Excel (.xlsx), up to 15 MB.' }),
        sort_order: textField('Sort order', row?.sort_order ?? 0, { type: 'number' }),
        status: selectField('Status', [['draft', 'Draft (hidden)'], ['published', 'Published']], row?.status || 'draft'),
      };
      formDialog(row ? 'Edit document' : 'New document', f, async (v) => {
        const { file, ...meta } = v;
        const fd = new FormData();
        fd.append('data', JSON.stringify(meta));
        if (file) fd.append('file', file);
        await api(row ? `/admin/documents/${row.id}` : '/admin/documents', { method: row ? 'PUT' : 'POST', form: fd });
        toast('Saved'); reload();
      }, { wide: true });
    },
  });

  /* ---- Messages ---- */
  views.messages = {
    title: 'Messages', perm: 'messages.read',
    async render(root) {
      const load = async () => {
        const rows = await api('/admin/messages');
        holder.replaceChildren(card(table([
          { label: 'From', render: (r) => h('div', {}, h('b', { translate: 'no', text: r.name }), h('div', { class: 'sub', translate: 'no', text: r.email })) },
          { label: 'Subject', render: (r) => (r.subject ? h('span', { translate: 'no', text: r.subject }) : '(no subject)') },
          { label: 'Language', render: (r) => r.lang.toUpperCase() },
          { label: 'Received', render: (r) => fmt(r.created_at) },
          { label: '', act: true, render: (r) => h('span', {}, btn('Open', 'sm', () => open(r), 'mail'),
            can('messages.manage') ? btn('', 'sm danger', guard(async () => { if (await confirmBox('Delete this message?')) { await api('/admin/messages/' + r.id, { method: 'DELETE' }); load(); refreshBadges(); } }), 'trash') : null) },
        ], rows, { rowClass: (r) => (r.is_read ? '' : 'unread') })));
      };
      const open = guard(async (r) => {
        const body = h('div', {}, h('dl', { class: 'kv' }, h('dt', { text: 'Name' }), h('dd', { translate: 'no', text: r.name }), h('dt', { text: 'Email' }), h('dd', {}, h('a', { href: 'mailto:' + r.email, text: r.email })), h('dt', { text: 'Subject' }), h('dd', { translate: 'no', text: r.subject || '—' }), h('dt', { text: 'Received' }), h('dd', { text: fmt(r.created_at) })),
          h('div', { class: 'bodytxt', translate: 'no', text: r.message }));
        openDialog('Message', body, { footer: h('div', { class: 'dlg-f' }, h('a', { class: 'btn primary', href: 'mailto:' + encodeURIComponent(r.email).replace('%40', '@') + '?subject=' + encodeURIComponent('Re: ' + (r.subject || '')), text: 'Reply by email' }), btn('Close', '', closeDialog)) });
        if (!r.is_read && can('messages.manage')) { await api('/admin/messages/' + r.id, { method: 'PATCH', body: { is_read: true } }); load(); refreshBadges(); }
      });
      const holder = h('div');
      root.append(holder);
      await load();
    },
  };

  /* ---- Membership applications ---- */
  views.applications = {
    title: 'Membership applications', perm: 'applications.read',
    async render(root) {
      const kind = { pending: 'warn', approved: 'ok', rejected: 'bad' };
      const load = async () => {
        const rows = await api('/admin/applications');
        holder.replaceChildren(card(table([
          { label: 'Applicant', render: (r) => h('div', {}, h('b', { translate: 'no', text: r.name }), h('div', { class: 'sub', translate: 'no', text: r.email + (r.organization ? ' · ' + r.organization : '') })) },
          { label: 'Category', render: (r) => (r.category === 'honorario' ? 'Honorary' : 'Full member') },
          { label: 'Status', render: (r) => badge(r.status, kind[r.status]) },
          { label: 'Received', render: (r) => fmt(r.created_at) },
          { label: '', act: true, render: (r) => h('span', {}, btn('Review', 'sm', () => review(r), 'apps'),
            can('applications.delete') ? btn('', 'sm danger', guard(async () => { if (await confirmBox('Delete this application?')) { await api('/admin/applications/' + r.id, { method: 'DELETE' }); load(); refreshBadges(); } }), 'trash') : null) },
        ], rows)));
      };
      const review = (r) => {
        const note = textareaField('Internal note (optional)', r.note || '', 3);
        const setStatus = guard(async (status) => { await api('/admin/applications/' + r.id, { method: 'PATCH', body: { status, note: note.get() } }); toast(`Application ${status}`); closeDialog(); load(); refreshBadges(); });
        const body = h('div', {}, h('dl', { class: 'kv' },
          h('dt', { text: 'Name' }), h('dd', { translate: 'no', text: r.name }), h('dt', { text: 'Email' }), h('dd', {}, h('a', { href: 'mailto:' + r.email, text: r.email })),
          h('dt', { text: 'Phone' }), h('dd', { translate: 'no', text: r.phone || '—' }), h('dt', { text: 'Organization' }), h('dd', { translate: 'no', text: r.organization || '—' }),
          h('dt', { text: 'Category' }), h('dd', { text: r.category === 'honorario' ? 'Honorary member' : 'Full member' }),
          h('dt', { text: 'Status' }), h('dd', {}, badge(r.status, kind[r.status])),
          h('dt', { text: 'Reviewed by' }), h('dd', { translate: 'no', text: r.reviewer || '—' })),
          h('span', { class: 'lbl', text: 'Motivation' }), h('div', { class: 'bodytxt', translate: 'no', text: r.motivation }), note.el);
        openDialog('Application', body, { footer: h('div', { class: 'dlg-f' }, btn('Close', '', closeDialog),
          can('applications.review') ? [btn('Reject', 'danger', () => setStatus('rejected')), btn('Approve', 'primary', () => setStatus('approved'), 'apps')] : null) });
      };
      const holder = h('div');
      root.append(h('p', { class: 'muted', text: 'Per the statutes, admission needs a Board proposal and General Assembly approval — use “Approve” to record that decision.' }), holder);
      await load();
    },
  };

  /* ---- Users ---- */
  views.users = {
    title: 'Users', perm: 'users.read',
    async render(root) {
      const roles = can('roles.read') ? await api('/admin/roles') : [];
      const load = async () => {
        const rows = await api('/admin/users');
        holder.replaceChildren(card(table([
          { label: 'User', render: (r) => h('div', {}, h('b', { translate: 'no', text: r.name }), h('div', { class: 'sub', translate: 'no', text: r.email })) },
          { label: 'Role', render: (r) => badge(r.role_name) },
          { label: 'Status', render: (r) => badge(r.active ? 'Active' : 'Disabled', r.active ? 'ok' : 'bad') },
          { label: 'Last login', render: (r) => fmt(r.last_login) },
          { label: '', act: true, render: (r) => (can('users.manage') ? h('span', {}, btn('Edit', 'sm', () => form(r), 'edit'),
            r.id !== state.user.id ? btn('', 'sm danger', guard(async () => { if (await confirmBox(`Delete user ${r.email}?`)) { await api('/admin/users/' + r.id, { method: 'DELETE' }); toast('User deleted'); load(); } }), 'trash') : null) : '') },
        ], rows)));
      };
      const form = (row) => {
        const f = {
          name: textField('Full name', row?.name, { required: true, max: 120 }),
          email: textField('Email', row?.email, { type: 'email', required: true }),
          ...(roles.length ? { role_id: selectField('Role', roles.map((r) => [r.id, r.name]), row?.role_id) } : {}), // no roles.read: the role stays as it is
          password: textField(row ? 'Reset password (leave blank to keep)' : 'Initial password', '', { type: 'password', help: 'Min 10 chars, letters + numbers. The user must change it at first sign-in.' }),
          ...(row ? { active: checkField('Account active', row.active) } : {}),
        };
        if (row && row.id === state.user.id && f.role_id) { f.role_id.input.disabled = true; }
        formDialog(row ? 'Edit user' : 'New user', f, async (v) => {
          const body = { ...v };
          if (v.role_id != null) body.role_id = Number(v.role_id);
          if (row && !body.password) delete body.password;
          if (row && row.id === state.user.id) delete body.role_id;
          await api(row ? '/admin/users/' + row.id : '/admin/users', { method: row ? 'PUT' : 'POST', body });
          toast('Saved'); load();
        });
      };
      const holder = h('div');
      root.append(toolbar(h('span', { class: 'sp' }), can('users.manage') ? btn('New user', 'primary', () => form(null), 'plus') : null), holder);
      await load();
    },
  };

  /* ---- Roles & permissions ---- */
  views.roles = {
    title: 'Roles & permissions', perm: 'roles.read',
    async render(root) {
      const [roles, perms] = await Promise.all([api('/admin/roles'), api('/admin/permissions')]);
      const groups = [...new Set(perms.map((p) => p.grp))];
      const isSuper = state.user.role === 'super_admin';
      let sel = roles.find((r) => r.id === views.roles.keep) || roles[0]; // stay on the same role after a save/reload
      const list = h('div', { class: 'card role-list' });
      const detail = h('div', { class: 'card pad' });

      const drawList = () => list.replaceChildren(...roles.map((r) => h('button', { type: 'button', class: 'role-item' + (r === sel ? ' on' : ''), onclick: () => { sel = r; drawList(); drawDetail(); } },
        h('b', {}, r.name, h('span', { class: 'sub', text: r.user_count === 1 ? `${r.user_count} user` : `${r.user_count} users` })), h('small', { text: r.description || (r.is_system ? 'System role' : 'Custom role') }))));

      const drawDetail = () => {
        const locked = sel.key === 'super_admin' || !can('roles.manage') || (!isSuper && sel.key === state.user.role);
        const boxes = {};
        const nameIn = h('input', { type: 'text', value: sel.name, disabled: locked || !!sel.is_system, maxlength: 60 });
        const descIn = h('input', { type: 'text', value: sel.description || '', disabled: locked, maxlength: 200 });
        const body = groups.map((g) => h('div', { class: 'perm-grp' }, h('h3', { text: g }), h('div', { class: 'perm-grid' }, perms.filter((p) => p.grp === g).map((p) => {
          const cb = h('input', { type: 'checkbox' });
          cb.checked = sel.permissions.includes(p.key);
          const grantable = isSuper || state.user.permissions.includes(p.key);
          cb.disabled = locked || !grantable;
          boxes[p.key] = cb;
          return h('label', { class: 'perm' + (cb.disabled ? ' off' : '') }, cb, h('span', {}, p.description, h('code', { text: p.key })));
        }))));
        const msg = h('p', { class: 'msg err' });
        const actions = h('div', { class: 'toolbar' }, h('span', { class: 'sp' }),
          can('roles.manage') && !sel.is_system ? btn('Delete role', 'danger', guard(async () => { if (await confirmBox(`Delete role “${sel.name}”?`)) { await api('/admin/roles/' + sel.id, { method: 'DELETE' }); toast('Role deleted'); views.roles.reload(); } }), 'trash') : null,
          !locked ? btn('Save changes', 'primary', async () => {
            try {
              await api('/admin/roles/' + sel.id, { method: 'PUT', body: { name: nameIn.value, description: descIn.value, permissions: Object.keys(boxes).filter((k) => boxes[k].checked) } });
              toast('Role saved'); views.roles.reload();
            } catch (e) { msg.textContent = e.message; }
          }) : null);
        detail.replaceChildren(
          h('div', { class: 'row2' }, h('label', { class: 'field' }, h('span', { text: 'Role name' }), nameIn), h('label', { class: 'field' }, h('span', { text: 'Description' }), descIn)),
          sel.key === 'super_admin' ? h('p', { class: 'muted', text: 'Super Admin always holds every permission and cannot be modified.' }) : (!can('roles.manage') ? h('p', { class: 'muted', text: 'You have read-only access to roles.' }) : (locked ? h('p', { class: 'muted', text: 'You cannot edit your own role.' }) : null)),
          ...body, msg, actions);
      };

      views.roles.reload = () => { views.roles.keep = sel.id; root.replaceChildren(); views.roles.render(root).catch((e) => toast(e.message, true)); };
      root.append(toolbar(h('span', { class: 'sp' }), can('roles.manage') ? btn('New role', 'primary', () => {
        const f = { name: textField('Role name', '', { required: true, max: 60 }), description: textField('Description', '', { max: 200 }) };
        formDialog('New role', f, async (v) => { await api('/admin/roles', { method: 'POST', body: { ...v, permissions: [] } }); toast('Role created — now tick its permissions'); views.roles.reload(); });
      }, 'plus') : null), h('div', { class: 'roles' }, list, detail));
      drawList(); drawDetail();
    },
  };

  /* ---- Settings ---- */
  views.settings = {
    title: 'Site settings', perm: 'settings.read',
    async render(root) {
      const s = await api('/admin/settings');
      const f = {
        address: i18nField('Address', s.address, { multiline: true, rows: 2 }),
        phones: textField('Phone numbers', s.phones, { help: 'Separate several numbers with commas.' }),
        email: textField('Public email', s.email, { type: 'email', help: 'Shown on the website only if filled.' }),
        website: textField('Website', s.website),
        portal_url: textField('Member Portal URL', s.portal_url, { help: 'Where the “Open Member Portal” button on the landing page points (e.g. https://member.aict.tl). Leave blank to hide the button.' }),
        facebook: textField('Facebook URL', s.facebook), instagram: textField('Instagram URL', s.instagram),
        linkedin: textField('LinkedIn URL', s.linkedin), youtube: textField('YouTube URL', s.youtube),
      };
      const msg = h('p', { class: 'msg' });
      const form = h('form', { class: 'card pad', novalidate: true }, Object.values(f).map((x) => x.el), msg,
        can('settings.write') ? h('button', { class: 'btn primary', type: 'submit', text: 'Save settings' }) : h('p', { class: 'muted', text: 'Read-only.' }));
      if (!can('settings.write')) form.querySelectorAll('input,textarea').forEach((i) => { i.disabled = true; });
      form.addEventListener('submit', async (e) => {
        e.preventDefault(); msg.className = 'msg';
        try { await api('/admin/settings', { method: 'PUT', body: Object.fromEntries(Object.entries(f).map(([k, x]) => [k, x.get()])) }); msg.textContent = 'Saved.'; msg.classList.add('ok'); toast('Settings saved'); }
        catch (err) { msg.textContent = err.message; msg.classList.add('err'); }
      });
      root.append(h('div', { style: 'max-width:760px' }, form));
    },
  };

  /* ---- Audit ---- */
  views.audit = {
    title: 'Audit log', perm: 'audit.read',
    async render(root) {
      let offset = 0, rows = [];
      const holder = h('div');
      const more = btn('Load more', '', guard(async () => { offset += 100; await load(true); }));
      const search = h('input', { type: 'search', placeholder: 'Filter (action, user, entity)…', oninput: () => draw() });
      const draw = () => {
        const q = search.value.trim().toLowerCase();
        const shown = q ? rows.filter((r) => `${r.action} ${r.user_email} ${r.entity} ${r.detail}`.toLowerCase().includes(q)) : rows;
        holder.replaceChildren(card(table([
          { label: 'When', render: (r) => fmt(r.created_at) },
          { label: 'User', render: (r) => r.user_email || '—' },
          { label: 'Action', render: (r) => badge(r.action, r.action.includes('failed') ? 'bad' : r.action.includes('delete') ? 'warn' : '') },
          { label: 'Entity', render: (r) => (r.entity ? `${r.entity}${r.entity_id ? ' #' + r.entity_id : ''}` : '') },
          { label: 'Detail', render: (r) => h('span', { translate: 'no', text: r.detail }) },
          { label: 'IP', render: (r) => r.ip },
        ], shown)));
      };
      const load = async (append) => { const r = await api(`/admin/audit?limit=100&offset=${offset}`); rows = append ? rows.concat(r) : r; more.hidden = r.length < 100; draw(); };
      root.append(toolbar(search, h('span', { class: 'sp' })), holder, h('div', { class: 'toolbar' }, more));
      await load(false);
    },
  };

  /* ---- Profile ---- */
  views.profile = {
    title: 'My account',
    async render(root) {
      const u = state.user;
      const f = { current: textField('Current password', '', { type: 'password', required: true }), next: textField('New password', '', { type: 'password', required: true, help: 'At least 10 characters, with letters and numbers.' }) };
      const msg = h('p', { class: 'msg' });
      const form = h('form', { novalidate: true }, f.current.el, f.next.el, msg, h('button', { class: 'btn primary', type: 'submit', text: 'Change password' }));
      form.addEventListener('submit', async (e) => {
        e.preventDefault(); msg.className = 'msg';
        try { await api('/auth/password', { method: 'POST', body: { current: f.current.get(), next: f.next.get() } }); msg.textContent = 'Password updated.'; msg.classList.add('ok'); form.reset(); }
        catch (err) { msg.textContent = err.message; msg.classList.add('err'); }
      });
      root.append(h('div', { style: 'max-width:520px;display:grid;gap:1.2rem' },
        h('div', { class: 'card pad' }, h('h2', { text: 'Profile' }), h('dl', { class: 'kv' }, h('dt', { text: 'Name' }), h('dd', { translate: 'no', text: u.name }), h('dt', { text: 'Email' }), h('dd', { translate: 'no', text: u.email }), h('dt', { text: 'Role' }), h('dd', {}, badge(u.roleName)), h('dt', { text: 'Permissions' }), h('dd', { text: `${u.permissions.length} granted` }))),
        h('div', { class: 'card pad' }, h('h2', { text: 'Change password' }), form)));
    },
  };

  /* =========================================================
     Shell: nav, router, auth
     ========================================================= */
  const NAV = [
    ['Overview', [['dashboard', 'dash', 'Dashboard']]],
    ['Content', [['news', 'news', 'News'], ['news-categories', 'news', 'News categories'], ['events', 'cal', 'Events'], ['documents', 'doc', 'Documents'], ['programs', 'prog', 'Programs'], ['team', 'team', 'Organs & Team'], ['partners', 'partner', 'Partners']]],
    ['Community', [['applications', 'apps', 'Applications'], ['messages', 'mail', 'Messages']]],
    ['Administration', [['users', 'user', 'Users'], ['roles', 'shield', 'Roles & permissions'], ['settings', 'gear', 'Site settings'], ['audit', 'audit', 'Audit log']]],
  ];

  function buildNav() {
    const nav = $('#sideNav');
    nav.replaceChildren();
    for (const [grp, items] of NAV) {
      const allowed = items.filter(([k]) => !views[k].perm || can(views[k].perm));
      if (!allowed.length) continue;
      nav.append(h('div', { class: 'grp', text: grp }));
      for (const [k, ic, label] of allowed) nav.append(h('a', { href: '#/' + k, 'data-view': k }, icon(ic), h('span', { text: label }), h('span', { class: 'count', 'data-badge': k, hidden: true })));
    }
  }
  async function refreshBadges() {
    try {
      if (!can('dashboard.view')) return;
      const s = await api('/admin/stats');
      const set = (k, n) => { const el = document.querySelector(`[data-badge="${k}"]`); if (el) { el.textContent = n; el.hidden = !n; } };
      set('messages', s.messages?.unread || 0); set('applications', s.applications?.pending || 0);
    } catch { /* non-critical */ }
  }

  async function route() {
    if (!state.user) return;
    const parts = location.hash.replace(/^#\//, '').split('/');
    let key = parts[0] || 'dashboard';
    const args = parts.slice(1);
    let v = Object.hasOwn(views, key) ? views[key] : null;
    if (!v || (v.perm && !can(v.perm))) { key = 'dashboard'; v = views.dashboard; if (!can('dashboard.view')) { key = 'profile'; v = views.profile; } }
    document.querySelectorAll('#sideNav a').forEach((a) => a.classList.toggle('active', a.dataset.view === key));
    $('#pageTitle').textContent = v.title;
    document.title = `${v.title} · AICT-TL Admin`;
    $('#app').classList.remove('nav-open');
    // fresh container per navigation: a slow render from an earlier route can only write into its own, detached, view
    const root = h('section', { id: 'view', class: 'view', tabindex: '-1' });
    $('#view').replaceWith(root);
    state.leave = null; // a page with unsaved work sets this while it is open
    try { await v.render(root, args); } catch (e) { root.replaceChildren(h('div', { class: 'card empty', text: e.message })); }
  }

  function showAuth(mode) {
    state.user = mode === 'password' ? state.user : null;
    state.leave = null;
    closeDialog(); // a modal left open would sit on top of (and block) the sign-in form
    if (mode === 'login') $('#view').replaceChildren();
    $('#app').hidden = true; $('#auth').hidden = false;
    $('#loginForm').hidden = mode !== 'login'; $('#pwForm').hidden = mode !== 'password';
    $('#authTitle').textContent = mode === 'login' ? 'Admin sign in' : 'Set a new password';
    $('#authSub').textContent = mode === 'login' ? 'Use your AICT-TL staff account.' : 'For security, you must choose a new password before continuing.';
    (mode === 'login' ? $('#loginForm [name=email]') : $('#pwForm [name=current]')).focus();
  }
  function enterApp(user) {
    state.user = user;
    $('#auth').hidden = true; $('#app').hidden = false;
    $('#userName').textContent = user.name; $('#userRole').textContent = user.roleName;
    $('#userAv').textContent = user.name.split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() || '').join('');
    buildNav(); route(); refreshBadges();
  }

  $('#loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = $('#loginMsg'), sb = $('button[type=submit]', e.target);
    if (sb.disabled) return;
    msg.textContent = ''; sb.disabled = true;
    const fd = Object.fromEntries(new FormData(e.target));
    try {
      const { user } = await api('/auth/login', { method: 'POST', body: fd });
      e.target.reset();
      if (user.mustChangePassword) { state.user = user; showAuth('password'); } else enterApp(user);
    } catch (err) { msg.textContent = err.message; } finally { sb.disabled = false; }
  });
  $('#pwForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = $('#pwMsg'), sb = $('button[type=submit]', e.target);
    if (sb.disabled) return;
    msg.textContent = ''; sb.disabled = true;
    try {
      await api('/auth/password', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) });
      e.target.reset();
      const { user } = await api('/auth/me');
      enterApp(user);
      toast('Password updated');
    } catch (err) { msg.textContent = err.message; } finally { sb.disabled = false; }
  });
  $('#logoutBtn').addEventListener('click', async () => { try { await api('/auth/logout', { method: 'POST' }); } catch { /* ignore */ } state.user = null; location.hash = ''; showAuth('login'); });
  $('#userBtn').addEventListener('click', () => { location.hash = '#/profile'; });
  $('#menuBtn').addEventListener('click', () => $('#app').classList.toggle('nav-open'));
  $('#scrim').addEventListener('click', () => $('#app').classList.remove('nav-open'));
  $('#sideNav').addEventListener('click', (e) => { if (e.target.closest('a')) $('#app').classList.remove('nav-open'); }); // also when the link points at the current view
  $('#themeBtn').addEventListener('click', () => {
    const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem('admin-theme', next); } catch { /* ignore */ }
  });
  // leaving a page with unsaved work asks first; `lastHash` lets us step back if the user stays
  let lastHash = location.hash, reverting = false;
  function setHash(h) { history.replaceState(null, '', h); lastHash = h; }
  addEventListener('hashchange', async () => {
    if (reverting) { reverting = false; return; }
    if (state.leave && state.leave()) {
      if (!(await confirmBox('You have unsaved changes. Leave this page?', 'Leave'))) { reverting = true; location.hash = lastHash; return; }
    }
    lastHash = location.hash; route();
  });
  addEventListener('beforeunload', (e) => { if (state.leave && state.leave()) { e.preventDefault(); e.returnValue = ''; } });
  document.addEventListener('i18n:change', () => { if (state.user) route(); });

  (async function init() {
    await I18N.ready;
    try {
      const { user } = await api('/auth/me');
      if (user.mustChangePassword) { state.user = user; showAuth('password'); } else enterApp(user);
    } catch { showAuth('login'); }
  })();
})();
