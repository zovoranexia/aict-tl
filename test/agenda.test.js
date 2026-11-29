'use strict';
// Public agenda, online registration, official documents. Boots the real server with a Brevo mock and a temp data dir.
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PORT = 3800 + Math.floor(Math.random() * 90);
const BASE = `http://127.0.0.1:${PORT}`;
const ADMIN = { email: 'root@test.local', password: 'RootPass12345' };
let proc, tmp, mock; const mails = [];

function client() {
  let cookie = '';
  const call = async (method, url, body, { raw = false } = {}) => {
    const h = { 'X-Requested-With': 'aict' };
    if (cookie) h.Cookie = cookie;
    let payload = body;
    if (body !== undefined && !(body instanceof FormData)) { h['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
    const res = await fetch(BASE + url, { method, headers: h, body: payload });
    const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    if (raw) return { status: res.status, res, text: await res.text() };
    let json = null; try { json = await res.json(); } catch { /* no body */ }
    return { status: res.status, json };
  };
  return { get: (u, o) => call('GET', u, undefined, o), post: (u, b) => call('POST', u, b), put: (u, b) => call('PUT', u, b), del: (u) => call('DELETE', u), patch: (u, b) => call('PATCH', u, b) };
}
const login = async (email, password) => { const c = client(); const r = await c.post('/api/auth/login', { email, password }); assert.equal(r.status, 200, JSON.stringify(r.json)); return c; };
async function staff(root, roleKey, email) {
  const roles = (await root.get('/api/admin/roles')).json;
  await root.post('/api/admin/users', { name: roleKey, email, password: 'StaffPass12345', role_id: roles.find((r) => r.key === roleKey).id });
  const c = client();
  await c.post('/api/auth/login', { email, password: 'StaffPass12345' });
  await c.post('/api/auth/password', { current: 'StaffPass12345', next: 'StaffNewPass12345' });
  return c;
}

test.before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aict-agenda-'));
  mock = http.createServer((req, res) => {
    let b = ''; req.on('data', (c) => { b += c; });
    req.on('end', () => { const j = JSON.parse(b || '{}'); mails.push({ to: j.to?.[0]?.email, subject: j.subject, text: j.textContent, html: j.htmlContent }); res.writeHead(201, { 'content-type': 'application/json' }); res.end('{"messageId":"x"}'); });
  });
  await new Promise((r) => mock.listen(0, '127.0.0.1', r));
  proc = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'index.js')], {
    env: { ...process.env, PORT: String(PORT), DATA_DIR: path.join(tmp, 'data'), UPLOAD_DIR: path.join(tmp, 'uploads'), ADMIN_EMAIL: ADMIN.email, ADMIN_PASSWORD: ADMIN.password,
      BREVO_API_KEY: 'mock', BREVO_SENDER_EMAIL: 'no-reply@test.local', BREVO_API_URL: `http://127.0.0.1:${mock.address().port}/v3/smtp/email`, PUBLIC_URL: BASE, REGISTER_RATE_LIMIT: '500' },
    stdio: 'ignore',
  });
  for (let i = 0; i < 50; i++) { try { await fetch(BASE + '/api/public/content'); return; } catch { await new Promise((r) => setTimeout(r, 150)); } }
  throw new Error('server did not start');
});
test.after(() => { proc?.kill(); mock?.close(); try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* ignore */ } });

const future = (days, hhmm = '09:00') => new Date(Date.now() + days * 864e5).toISOString().slice(0, 10) + 'T' + hhmm;
const ev = (over = {}) => ({ title: { tet: 'Kongresu Jerál', en: 'General Congress' }, summary: { en: 'Annual congress' }, details: { en: 'Line one\n\nLine two' }, location: 'Dili Convention Centre',
  starts_at: future(10), ends_at: future(10, '17:00'), registration_open: true, capacity: 0, status: 'published', ...over });
const PDF = Buffer.concat([Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n'), Buffer.alloc(200, 0x20)]);
const upload = (bytes, name, data) => { const fd = new FormData(); fd.append('file', new Blob([bytes]), name); fd.append('data', JSON.stringify(data)); return fd; };
const reg = (over = {}) => ({ name: 'Maria da Costa', email: 'maria@example.com', phone: '+670 7000 0000', organization: 'Tech TL', lang: 'pt', consent: true, ...over });

test('events: validation, publishing and the public agenda', async () => {
  const root = await login(ADMIN.email, ADMIN.password);
  assert.equal((await root.post('/api/admin/events', ev({ starts_at: '2026-02-30T10:00' }))).status, 400, 'impossible date');
  assert.equal((await root.post('/api/admin/events', ev({ starts_at: 'tomorrow' }))).status, 400);
  assert.equal((await root.post('/api/admin/events', ev({ ends_at: future(9) }))).status, 400, 'end before start');
  assert.equal((await root.post('/api/admin/events', ev({ capacity: -3 }))).status, 400);
  assert.equal((await root.post('/api/admin/events', ev({ image: 'javascript:alert(1)' }))).status, 400);

  const draft = await root.post('/api/admin/events', ev({ status: 'draft', title: { en: 'Secret draft' } }));
  assert.equal(draft.status, 201);
  const a = await root.post('/api/admin/events', ev());
  assert.equal(a.status, 201);
  assert.match(a.json.slug, /^kongresu-jeral/);
  const c = (await client().get('/api/public/content')).json;
  assert.equal(c.events.length, 1, 'drafts are not public');
  assert.equal(c.events[0].registration, 'open');
  assert.equal(c.events[0].spots_left, null);
  assert.equal(c.events[0].past, false);
  assert.ok(!('registered' in c.events[0]), 'public listing must not expose registration counts');
  assert.equal((await client().get('/api/public/events/' + draft.json.slug)).status, 404);
  assert.equal((await client().get('/api/public/events/' + a.json.slug)).status, 200);
});

test('registration: consent, e-mail with cancel link, no probing, capacity, re-registration', async () => {
  const root = await login(ADMIN.email, ADMIN.password);
  const e = (await root.post('/api/admin/events', ev({ title: { en: 'Workshop' }, capacity: 2 }))).json;
  const pub = client();
  const url = `/api/public/events/${e.slug}/register`;

  const nc = await pub.post(url, reg({ consent: false }));
  assert.equal(nc.status, 400); assert.equal(nc.json.code, 'CONSENT_REQUIRED');
  assert.equal((await pub.post(url, reg({ email: 'nope' }))).status, 400);
  assert.equal((await pub.post(url, reg({ website: 'http://spam' }))).json.emailed, true, 'honeypot looks exactly like a real registration but stores nothing');

  const before = mails.length;
  const r1 = await pub.post(url, reg());
  assert.equal(r1.status, 201); assert.equal(r1.json.emailed, true);
  for (let i = 0; i < 40 && mails.length < before + 1; i++) await new Promise((r) => setTimeout(r, 50)); // the e-mail goes out in the background
  assert.equal(mails.length, before + 1);
  const m = mails.at(-1);
  assert.equal(m.to, 'maria@example.com');
  assert.match(m.subject, /Inscrição confirmada — Workshop/, 'sent in the registrant language');
  const link = /(http:\/\/[^\s]+#cancel\/[\w-]+)/.exec(m.text)?.[1];
  assert.ok(link, 'cancel link in the e-mail');
  assert.ok(m.html.includes('Cancelar inscrição'));

  // same e-mail again: identical answer, no second mail, no extra seat used
  const again = await pub.post(url, reg({ email: 'MARIA@example.com' }));
  assert.equal(again.status, 201); assert.equal(again.json.emailed, true, 'identical answer for an already-registered address');
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(mails.length, before + 1, 'but nothing is sent again');
  assert.equal((await pub.post(url, reg({ email: 'joao@example.com', name: 'João' }))).status, 201);
  assert.equal((await client().get('/api/public/content')).json.events.find((x) => x.slug === e.slug).registration, 'full');
  const full = await pub.post(url, reg({ email: 'third@example.com' }));
  assert.equal(full.status, 409); assert.equal(full.json.code, 'FULL');

  // cancelling frees the seat; the link works once
  const token = link.split('#cancel/')[1];
  const bad = await pub.post('/api/public/registrations/cancel', { token: 'x'.repeat(32) });
  assert.equal(bad.status, 404);
  const ok = await pub.post('/api/public/registrations/cancel', { token });
  assert.equal(ok.status, 200); assert.equal(ok.json.title.en, 'Workshop');
  assert.equal((await pub.post('/api/public/registrations/cancel', { token })).status, 404, 'single use');
  assert.equal((await client().get('/api/public/content')).json.events.find((x) => x.slug === e.slug).spots_left, 1);
  assert.equal((await pub.post(url, reg({ email: 'third@example.com', name: 'Third' }))).status, 201);
  assert.equal((await pub.post(url, reg())).status, 409, 'event is full again, so the cancelled registrant cannot silently re-enter');
  assert.equal((await root.get(`/api/admin/events`)).json.find((x) => x.id === e.id).registered, 2);
});

test('registration is closed for past events, closed events and unpublished events', async () => {
  const root = await login(ADMIN.email, ADMIN.password);
  const past = (await root.post('/api/admin/events', ev({ title: { en: 'Old' }, starts_at: future(-5), ends_at: future(-5, '17:00') }))).json;
  const closed = (await root.post('/api/admin/events', ev({ title: { en: 'Closed' }, registration_open: false }))).json;
  const draft = (await root.post('/api/admin/events', ev({ title: { en: 'Hidden' }, status: 'draft' }))).json;
  const pub = client();
  for (const e of [past, closed]) {
    const r = await pub.post(`/api/public/events/${e.slug}/register`, reg({ email: `x${e.id}@example.com` }));
    assert.equal(r.status, 409); assert.equal(r.json.code, 'CLOSED');
  }
  assert.equal((await pub.post(`/api/public/events/${draft.slug}/register`, reg())).status, 404);
  const c = (await pub.get('/api/public/content')).json;
  assert.ok(c.events.find((x) => x.slug === past.slug)?.past, 'recent past events stay listed (flagged)');
});

test('calendar file (.ics) is valid, escaped and in UTC', async () => {
  const root = await login(ADMIN.email, ADMIN.password);
  const e = (await root.post('/api/admin/events', ev({ title: { en: 'Talk; with, commas', tet: 'Konversa' }, starts_at: '2030-03-05T09:30', ends_at: '2030-03-05T11:00', location: 'Room 1, Level 2' }))).json;
  const r = await client().get(`/api/public/events/${e.slug}/ics?lang=en`, { raw: true });
  assert.equal(r.status, 200);
  assert.match(r.res.headers.get('content-type'), /text\/calendar/);
  assert.match(r.text, /BEGIN:VCALENDAR[\s\S]*BEGIN:VEVENT/);
  assert.match(r.text, /DTSTART:20300305T003000Z/, 'Dili 09:30 = 00:30 UTC');
  assert.match(r.text, /DTEND:20300305T020000Z/);
  assert.match(r.text, /SUMMARY:Talk\\; with\\, commas/);
  assert.match(r.text, /LOCATION:Room 1\\, Level 2/);
  assert.ok(r.text.includes('\r\n'));
  const noEnd = (await root.post('/api/admin/events', ev({ title: { en: 'No end' }, starts_at: '2030-03-05T23:00', ends_at: '' }))).json;
  assert.match((await client().get(`/api/public/events/${noEnd.slug}/ics`, { raw: true })).text, /DTEND:20300305T160000Z/, 'defaults to two hours');
});

test('registrations: RBAC, CSV export is formula-safe and audited, admin can cancel/delete', async () => {
  const root = await login(ADMIN.email, ADMIN.password);
  const e = (await root.post('/api/admin/events', ev({ title: { en: 'CSV event' } }))).json;
  await client().post(`/api/public/events/${e.slug}/register`, reg({ name: '=HYPERLINK("http://evil","x")', email: 'csv@example.com' }));
  const officer = await staff(root, 'membership_officer', 'officer@test.local');
  const editor = await staff(root, 'editor', 'editor@test.local');
  const viewer = await staff(root, 'viewer', 'viewer@test.local');

  const list = await officer.get(`/api/admin/events/${e.id}/registrations`);
  assert.equal(list.status, 200); assert.equal(list.json.rows.length, 1);
  assert.ok(!('cancel_hash' in list.json.rows[0]), 'cancel token hash never leaves the server');
  assert.equal((await editor.get(`/api/admin/events/${e.id}/registrations`)).status, 403, 'editors manage content, not attendee data');
  assert.equal((await viewer.get(`/api/admin/events/${e.id}/registrations`)).status, 403);
  assert.equal((await viewer.post('/api/admin/events', ev())).status, 403);
  assert.equal((await editor.post('/api/admin/events', ev({ title: { en: 'By editor' } }))).status, 201);

  const csv = await officer.get(`/api/admin/events/${e.id}/registrations.csv`, { raw: true });
  assert.equal(csv.status, 200);
  assert.match(csv.res.headers.get('content-disposition'), /attachment/);
  assert.ok(csv.text.includes('"\'=HYPERLINK(""http://evil"",""x"")"') || csv.text.includes("'=HYPERLINK"), 'formula neutralised');
  assert.equal((await editor.get(`/api/admin/events/${e.id}/registrations.csv`, { raw: true })).status, 403);
  const log = (await root.get('/api/admin/audit?limit=100')).json;
  assert.ok(log.some((l) => l.action === 'registrations.export'));

  const id = list.json.rows[0].id;
  assert.equal((await officer.patch(`/api/admin/registrations/${id}`, { status: 'cancelled' })).status, 200);
  assert.equal((await officer.get(`/api/admin/events/${e.id}/registrations`)).json.rows[0].status, 'cancelled');
  assert.equal((await officer.del(`/api/admin/registrations/${id}`)).status, 200);
  assert.equal((await officer.get(`/api/admin/events/${e.id}/registrations`)).json.rows.length, 0);
  // deleting an event removes its registrations
  assert.equal((await root.del(`/api/admin/events/${e.id}`)).status, 200);
});

test('documents: type sniffing, size limit, draft hidden, attachment download, replace and delete', async () => {
  const root = await login(ADMIN.email, ADMIN.password);
  const meta = { title: { tet: 'Estatutu', en: 'Statutes' }, description: { en: 'Official statutes' }, category: 'statute', status: 'draft', sort_order: 1 };

  assert.equal((await root.post('/api/admin/documents', upload(Buffer.from('MZ\x90\x00 not a pdf'), 'evil.pdf', meta))).status, 400, 'extension and mime are ignored; content decides');
  assert.equal((await root.post('/api/admin/documents', upload(Buffer.from('<html><script>alert(1)</script>'), 'page.pdf', meta))).status, 400);
  assert.equal((await root.post('/api/admin/documents', new FormData())).status, 400, 'a file is required');
  const big = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(15 * 1024 * 1024 + 10, 1)]);
  assert.equal((await root.post('/api/admin/documents', upload(big, 'big.pdf', meta))).status, 413);

  const made = await root.post('/api/admin/documents', upload(PDF, 'Estatutu AICT-TL.pdf', meta));
  assert.equal(made.status, 201);
  const id = made.json.id;
  const adminList = (await root.get('/api/admin/documents')).json;
  assert.equal(adminList[0].filename, 'Estatutu AICT-TL.pdf'); assert.equal(adminList[0].ext, 'pdf');
  assert.ok(!('stored_name' in adminList[0]), 'server-side file name is never exposed');

  const pub = client();
  assert.equal((await pub.get('/api/public/content')).json.documents.length, 0, 'draft is hidden');
  assert.equal((await pub.get(`/api/public/documents/${id}/file`, { raw: true })).status, 404);

  const metaOnly = new FormData(); metaOnly.append('data', JSON.stringify({ ...meta, status: 'published' }));
  assert.equal((await root.put(`/api/admin/documents/${id}`, metaOnly)).status, 200, 'metadata-only update keeps the file');
  const listed = (await pub.get('/api/public/content')).json.documents;
  assert.equal(listed.length, 1); assert.equal(listed[0].title.en, 'Statutes'); assert.ok(!('stored_name' in listed[0]));
  const dl = await pub.get(listed[0].url, { raw: true });
  assert.equal(dl.status, 200);
  assert.equal(dl.res.headers.get('content-type'), 'application/pdf');
  assert.match(dl.res.headers.get('content-disposition'), /^attachment; filename="Estatutu AICT-TL\.pdf"/);
  assert.equal(dl.res.headers.get('x-content-type-options'), 'nosniff');
  assert.ok(dl.text.startsWith('%PDF-'));
  assert.equal((await root.get('/api/admin/documents')).json[0].downloads, 1);

  // a Word file is recognised by its zip structure; replacing removes the old file
  const docx = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('....[Content_Types].xml word/document.xml....')]);
  assert.equal((await root.put(`/api/admin/documents/${id}`, upload(docx, 'Regulamentu.docx', { ...meta, status: 'published' }))).status, 200);
  const after = (await root.get('/api/admin/documents')).json[0];
  assert.equal(after.ext, 'docx'); assert.equal(after.filename, 'Regulamentu.docx');
  const dl2 = await pub.get(`/api/public/documents/${id}/file`, { raw: true });
  assert.match(dl2.res.headers.get('content-type'), /wordprocessingml/);
  const stored = fs.readdirSync(path.join(tmp, 'uploads', 'docs'));
  assert.equal(stored.length, 1, 'old file removed when replaced');
  assert.ok(!fs.readdirSync(path.join(tmp, 'uploads')).some((f) => f.endsWith('.pdf') || f.endsWith('.docx')), 'documents are not in the statically served folder');

  const viewer = await staff(root, 'viewer', 'docviewer@test.local');
  assert.equal((await viewer.get('/api/admin/documents')).status, 200);
  assert.equal((await viewer.post('/api/admin/documents', upload(PDF, 'x.pdf', meta))).status, 403);
  assert.equal((await viewer.del(`/api/admin/documents/${id}`)).status, 403);
  assert.equal((await root.del(`/api/admin/documents/${id}`)).status, 200);
  assert.equal(fs.readdirSync(path.join(tmp, 'uploads', 'docs')).length, 0);
  assert.equal((await pub.get(`/api/public/documents/${id}/file`, { raw: true })).status, 404);
});

test('dashboard stats include the agenda for those who may see it', async () => {
  const root = await login(ADMIN.email, ADMIN.password);
  const s = (await root.get('/api/admin/stats')).json;
  assert.ok(s.events.upcoming >= 1);
  assert.equal(typeof s.events.registrations, 'number');
});
