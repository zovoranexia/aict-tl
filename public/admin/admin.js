/* AICT-TL admin dashboard — vanilla SPA. All rendering uses textContent (no innerHTML with data).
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
  const fmt = (s) => { if (!s) return '—'; const d = new Date(s.replace(' ', 'T') + 'Z'); return isNaN(d) ? s : d.toLocaleString(I18N.locale, { dateStyle: 'medium', timeStyle: 'short' }); };
  const fmtD = (s) => { if (!s) return '—'; const d = new Date(s.replace(' ', 'T') + 'Z'); return isNaN(d) ? s : d.toLocaleDateString(I18N.locale, { dateStyle: 'medium' }); };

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
  function i18nField(label, value = {}, { multiline = false, rows = 4 } = {}) {
    const vals = { tet: '', pt: '', en: '', id: '', ...(value || {}) };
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
      { label: 'Status', render: (r) => badge(r.status, r.status === 'published' ? 'ok' : 'warn') },
      { label: 'Published', render: (r) => fmtD(r.published_at) },
    ],
    openForm(row, reload) {
      const f = {
        title: i18nField('Title', row?.title),
        excerpt: i18nField('Excerpt (shown on the card)', row?.excerpt, { multiline: true, rows: 2 }),
        body: i18nField('Body (blank line = new paragraph; plain text)', row?.body, { multiline: true, rows: 10 }),
        image: imageField('Cover image', row?.image),
        status: selectField('Status', [['draft', 'Draft'], ['published', 'Published']], row?.status || 'draft'),
      };
      if (!can('news.publish')) { f.status.input.disabled = true; f.status.el.append(h('small', { class: 'muted', text: 'You need the news.publish permission to change this.' })); }
      formDialog(row ? 'Edit news' : 'New news', f, async (v) => {
        await api(row ? `/admin/news/${row.id}` : '/admin/news', { method: row ? 'PUT' : 'POST', body: v });
        toast('Saved'); reload();
      }, { wide: true });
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
  const fmtEv = (s) => (s ? s.replace('T', ' ') : '—');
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
        starts_at: textField('Starts (Dili time)', row?.starts_at, { type: 'datetime-local', required: true }),
        ends_at: textField('Ends (optional)', row?.ends_at, { type: 'datetime-local' }),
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
    ['Content', [['news', 'news', 'News'], ['events', 'cal', 'Events'], ['documents', 'doc', 'Documents'], ['programs', 'prog', 'Programs'], ['team', 'team', 'Organs & Team'], ['partners', 'partner', 'Partners']]],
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
    let key = location.hash.replace(/^#\//, '') || 'dashboard';
    let v = Object.hasOwn(views, key) ? views[key] : null;
    if (!v || (v.perm && !can(v.perm))) { key = 'dashboard'; v = views.dashboard; if (!can('dashboard.view')) { key = 'profile'; v = views.profile; } }
    document.querySelectorAll('#sideNav a').forEach((a) => a.classList.toggle('active', a.dataset.view === key));
    $('#pageTitle').textContent = v.title;
    document.title = `${v.title} · AICT-TL Admin`;
    $('#app').classList.remove('nav-open');
    // fresh container per navigation: a slow render from an earlier route can only write into its own, detached, view
    const root = h('section', { id: 'view', class: 'view', tabindex: '-1' });
    $('#view').replaceWith(root);
    try { await v.render(root); } catch (e) { root.replaceChildren(h('div', { class: 'card empty', text: e.message })); }
  }

  function showAuth(mode) {
    state.user = mode === 'password' ? state.user : null;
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
  addEventListener('hashchange', route);
  document.addEventListener('i18n:change', () => { if (state.user) route(); });

  (async function init() {
    await I18N.ready;
    try {
      const { user } = await api('/auth/me');
      if (user.mustChangePassword) { state.user = user; showAuth('password'); } else enterApp(user);
    } catch { showAuth('login'); }
  })();
})();
