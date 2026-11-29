'use strict';
// Regression tests from the server code review: RBAC edge cases, upload/doc handling, stats, ICS, e-mail link base.
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ADMIN = { email: 'root@test.local', password: 'RootPass12345' };
const servers = [];

async function boot(extraEnv = {}) {
  const port = 3700 + Math.floor(Math.random() * 90);
  const base = `http://127.0.0.1:${port}`;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aict-review-'));
  const proc = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'index.js')], {
    env: { ...process.env, PORT: String(port), DATA_DIR: path.join(tmp, 'data'), UPLOAD_DIR: path.join(tmp, 'uploads'), ADMIN_EMAIL: ADMIN.email, ADMIN_PASSWORD: ADMIN.password, ...extraEnv },
    stdio: 'ignore',
  });
  servers.push({ proc, tmp });
  for (let i = 0; i < 60; i++) { try { await fetch(base + '/api/public/content'); return { base, tmp, port }; } catch { await new Promise((r) => setTimeout(r, 150)); } }
  throw new Error('server did not start');
}
test.after(() => { for (const s of servers) { s.proc.kill(); try { fs.rmSync(s.tmp, { recursive: true, force: true }); } catch { /* ignore */ } } });

function client(base) {
  let cookie = '';
  const call = async (method, url, body, { raw = false } = {}) => {
    const h = { 'X-Requested-With': 'aict' };
    if (cookie) h.Cookie = cookie;
    let payload = body;
    if (body !== undefined && !(body instanceof FormData)) { h['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
    const res = await fetch(base + url, { method, headers: h, body: payload });
    const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    if (raw) return { status: res.status, res, text: await res.text() };
    let json = null; try { json = await res.json(); } catch { /* no body */ }
    return { status: res.status, json };
  };
  return { get: (u, o) => call('GET', u, undefined, o), post: (u, b) => call('POST', u, b), put: (u, b) => call('PUT', u, b), del: (u) => call('DELETE', u), patch: (u, b) => call('PATCH', u, b) };
}
const login = async (base, email, password) => { const c = client(base); const r = await c.post('/api/auth/login', { email, password }); assert.equal(r.status, 200, JSON.stringify(r.json)); return c; };
async function staff(base, root, roleKey, email) {
  const roles = (await root.get('/api/admin/roles')).json;
  const mk = await root.post('/api/admin/users', { name: roleKey, email, password: 'StaffPass12345', role_id: roles.find((r) => r.key === roleKey).id });
  assert.equal(mk.status, 201, JSON.stringify(mk.json));
  const c = client(base);
  await c.post('/api/auth/login', { email, password: 'StaffPass12345' });
  await c.post('/api/auth/password', { current: 'StaffPass12345', next: 'StaffNewPass12345' });
  return { c, id: mk.json.id };
}
const day = (n, hhmm = '09:00') => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10) + 'T' + hhmm;
const ev = (over = {}) => ({ title: { en: 'Review event' }, starts_at: day(10), ends_at: day(10, '17:00'), registration_open: true, capacity: 0, status: 'published', ...over });
const PDF = Buffer.concat([Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF\n'), Buffer.alloc(200, 0x20)]);

test('review: access control edge cases', async () => {
  const { base } = await boot();
  const root = await login(base, ADMIN.email, ADMIN.password);

  // a custom role with users.manage must not be able to take over a MORE powerful (non-super) account
  const pmRole = await root.post('/api/admin/roles', { name: 'People Mgr', permissions: ['dashboard.view', 'users.read', 'users.manage', 'roles.read'] });
  assert.equal(pmRole.status, 201);
  const pm = await staff(base, root, 'people_mgr', 'pm@test.local');
  const adm = await staff(base, root, 'admin', 'adm@test.local');
  assert.equal((await pm.c.put('/api/admin/users/' + adm.id, { password: 'HijackPass12345' })).status, 403, 'password reset of a stronger role');
  assert.equal((await pm.c.put('/api/admin/users/' + adm.id, { active: false })).status, 403);
  assert.equal((await pm.c.del('/api/admin/users/' + adm.id)).status, 403);
  // ...but may still manage users whose role is not stronger than theirs
  assert.equal((await root.post('/api/admin/roles', { name: 'Dash Only', permissions: ['dashboard.view'] })).status, 201);
  const weak = await staff(base, root, 'dash_only', 'v@test.local');
  assert.equal((await pm.c.put('/api/admin/users/' + weak.id, { name: 'Renamed' })).status, 200);

  // a deactivated super admin can be deleted even though only one active super admin remains
  const roles = (await root.get('/api/admin/roles')).json;
  const mk = await root.post('/api/admin/users', { name: 'S2', email: 's2@test.local', password: 'SuperTwoPass123', role_id: roles.find((r) => r.key === 'super_admin').id });
  assert.equal(mk.status, 201);
  assert.equal((await root.put('/api/admin/users/' + mk.json.id, { active: false })).status, 200);
  assert.equal((await root.del('/api/admin/users/' + mk.json.id)).status, 200);

  // contributors may not edit an article that is already live (that would bypass the editor's review)
  const contrib = await staff(base, root, 'contributor', 'c@test.local');
  const art = { title: { tet: 'Notísia' }, body: { tet: 'Testu' }, status: 'draft' };
  const made = await contrib.c.post('/api/admin/news', art);
  assert.equal(made.status, 201);
  assert.equal((await contrib.c.put('/api/admin/news/' + made.json.id, { ...art, body: { tet: 'Draft edit' } })).status, 200, 'drafts stay editable');
  assert.equal((await root.put('/api/admin/news/' + made.json.id, { ...art, status: 'published' })).status, 200);
  assert.equal((await contrib.c.put('/api/admin/news/' + made.json.id, { ...art, body: { tet: 'Live edit' }, status: 'published' })).status, 403);
  assert.equal((await contrib.c.put('/api/admin/news/' + made.json.id, { ...art, status: 'draft' })).status, 403);

  // audit paging: a negative limit used to mean "no limit" in SQLite
  const one = (await root.get('/api/admin/audit?limit=-1')).json;
  assert.equal(one.length, 1);
  assert.equal((await root.get('/api/admin/audit?limit=0')).json.length, 1);
});

test('review: uploads, documents and the static folder', async () => {
  const { base, tmp } = await boot();
  const root = await login(base, ADMIN.email, ADMIN.password);

  // malformed multipart requests are client errors, not 500s
  const wrongField = new FormData(); wrongField.append('image', new Blob([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])]), 'x.png');
  assert.equal((await root.post('/api/admin/upload', wrongField)).status, 400);
  const manyFields = new FormData(); manyFields.append('file', new Blob([PDF]), 'a.pdf');
  for (let i = 0; i < 6; i++) manyFields.append('f' + i, 'x');
  assert.equal((await root.post('/api/admin/documents', manyFields)).status, 400);

  // documents are only reachable through the API, never through /uploads
  const fd = new FormData(); fd.append('file', new Blob([PDF]), 'Doc.pdf');
  fd.append('data', JSON.stringify({ title: { en: 'Secret' }, category: 'other', status: 'draft' }));
  const made = await root.post('/api/admin/documents', fd);
  assert.equal(made.status, 201);
  const stored = fs.readdirSync(path.join(tmp, 'uploads', 'docs'))[0];
  assert.ok(stored);
  for (const p of [`/uploads/docs/${stored}`, `/uploads/DOCS/${stored}`, `/uploads/%64ocs/${stored}`, `/uploads//docs/${stored}`]) {
    const r = await fetch(base + p);
    assert.equal(r.status, 404, p);
    assert.ok(!(await r.text()).startsWith('%PDF'), p);
  }
});

test('review: ICS cannot be injected with bare carriage returns; stats count running multi-day events', async () => {
  const { base } = await boot({ REGISTER_RATE_LIMIT: '500' });
  const root = await login(base, ADMIN.email, ADMIN.password);
  const e = (await root.post('/api/admin/events', ev({ title: { en: 'Line\rATTENDEE:mailto:evil@example.com' }, location: 'Hall\rX-INJECT:1' }))).json;
  const ics = await client(base).get(`/api/public/events/${e.slug}/ics?lang=en`, { raw: true });
  assert.equal(ics.status, 200);
  assert.ok(!/\r(?!\n)/.test(ics.text), 'no bare CR');
  assert.ok(!/^(ATTENDEE|X-INJECT)/m.test(ics.text), 'no injected properties');

  // an event that started yesterday and ends tomorrow is still "upcoming": its registrations must be counted too
  const multi = (await root.post('/api/admin/events', ev({ title: { en: 'Multi day' }, starts_at: day(5), ends_at: day(6) }))).json;
  const r = await client(base).post(`/api/public/events/${multi.slug}/register`, { name: 'Ana', email: 'ana@example.com', consent: true });
  assert.equal(r.status, 201);
  assert.equal((await root.put('/api/admin/events/' + multi.id, ev({ title: { en: 'Multi day' }, starts_at: day(-1), ends_at: day(1) }))).status, 200);
  const s = (await root.get('/api/admin/stats')).json;
  assert.equal(s.events.registrations, 1);

  // "weekly" activity must not leak message counts to someone without messages.read
  await client(base).post('/api/public/contact', { name: 'Ana', email: 'ana@example.com', message: 'Hello there team', consent: true });
  await client(base).post('/api/public/membership', { name: 'Jose', email: 'jose@example.com', motivation: 'I want to join the association', consent: true });
  const role = await root.post('/api/admin/roles', { name: 'Apps only', permissions: ['dashboard.view', 'applications.read'] });
  assert.equal(role.status, 201);
  const only = await staff(base, root, 'apps_only', 'apps@test.local');
  const w = (await only.c.get('/api/admin/stats')).json.weekly;
  assert.equal(w.reduce((n, x) => n + x.n, 0), 1);
  assert.equal((await root.get('/api/admin/stats')).json.weekly.reduce((n, x) => n + x.n, 0), 2);
});

test('review: in production the cancel link is not built from the Host header', async () => {
  const mails = [];
  const mock = http.createServer((req, res) => {
    let b = ''; req.on('data', (c) => { b += c; });
    req.on('end', () => { mails.push(JSON.parse(b || '{}')); res.writeHead(201, { 'content-type': 'application/json' }); res.end('{"messageId":"x"}'); });
  });
  await new Promise((r) => mock.listen(0, '127.0.0.1', r));
  try {
    const { base, port } = await boot({ NODE_ENV: 'production', REGISTER_RATE_LIMIT: '500', BREVO_API_KEY: 'mock', BREVO_SENDER_EMAIL: 'no-reply@test.local',
      BREVO_API_URL: `http://127.0.0.1:${mock.address().port}/v3/smtp/email`, PUBLIC_URL: '' });
    const root = await login(base, ADMIN.email, ADMIN.password);
    const e = (await root.post('/api/admin/events', ev())).json;
    const body = JSON.stringify({ name: 'Ana', email: 'ana@example.com', consent: true, lang: 'en' });
    const status = await new Promise((resolve, reject) => {
      const rq = http.request({ host: '127.0.0.1', port, method: 'POST', path: `/api/public/events/${e.slug}/register`,
        headers: { Host: 'evil.example', 'X-Requested-With': 'aict', 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
      rq.on('error', reject); rq.end(body);
    });
    assert.equal(status, 201);
    for (let i = 0; i < 40 && mails.length < 1; i++) await new Promise((r) => setTimeout(r, 50)); // sent in the background
    assert.equal(mails.length, 1);
    assert.ok(!mails[0].textContent.includes('evil.example'), mails[0].textContent);
    assert.match(mails[0].textContent, /https:\/\/ict\.org\.tl\/#cancel\//);
  } finally { mock.close(); }
});
