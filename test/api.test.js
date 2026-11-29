'use strict';
// Integration tests: boots the real server on a temp data dir and exercises API + RBAC.
// Run with:  npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PORT = 3900 + Math.floor(Math.random() * 90);
const BASE = `http://127.0.0.1:${PORT}`;
const ADMIN = { email: 'root@test.local', password: 'RootPass12345' };
let proc, tmp;

/** minimal cookie-jar client */
function client() {
  let cookie = '';
  const call = async (method, url, body, { csrf = true, headers = {} } = {}) => {
    const h = { ...headers };
    if (csrf) h['X-Requested-With'] = 'aict';
    if (cookie) h.Cookie = cookie;
    let payload = body;
    if (body !== undefined && !(body instanceof FormData)) { h['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
    const res = await fetch(BASE + url, { method, headers: h, body: payload });
    const sc = res.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    let json = null; try { json = await res.json(); } catch { /* no body */ }
    return { status: res.status, json };
  };
  return { get: (u) => call('GET', u), post: (u, b, o) => call('POST', u, b, o), put: (u, b) => call('PUT', u, b), del: (u) => call('DELETE', u), patch: (u, b) => call('PATCH', u, b) };
}

test.before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aict-test-'));
  proc = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'index.js')], {
    env: { ...process.env, PORT: String(PORT), DATA_DIR: path.join(tmp, 'data'), UPLOAD_DIR: path.join(tmp, 'uploads'), ADMIN_EMAIL: ADMIN.email, ADMIN_PASSWORD: ADMIN.password },
    stdio: 'ignore',
  });
  for (let i = 0; i < 50; i++) { try { await fetch(BASE + '/api/public/content'); return; } catch { await new Promise((r) => setTimeout(r, 150)); } }
  throw new Error('server did not start');
});
test.after(() => { proc?.kill(); try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* ignore */ } });

const login = async (email, password) => { const c = client(); const r = await c.post('/api/auth/login', { email, password }); assert.equal(r.status, 200, `login ${email}: ${JSON.stringify(r.json)}`); return c; };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

test('public content is served with seeded programs & contact settings', async () => {
  const r = await client().get('/api/public/content');
  assert.equal(r.status, 200);
  assert.equal(r.json.programs.length, 4);
  assert.equal(typeof r.json.programs[0].title.tet, 'string');
  assert.match(r.json.settings.phones, /7725 2675/);
});

test('state-changing requests need the CSRF header', async () => {
  const r = await client().post('/api/public/contact', { name: 'A', email: 'a@b.co', message: 'hello there' }, { csrf: false });
  assert.equal(r.status, 403);
});

test('contact + membership forms validate and store; honeypot is silently dropped', async () => {
  const c = client();
  assert.equal((await c.post('/api/public/contact', { name: 'Ana', email: 'bad', message: 'hello there', consent: true })).status, 400);
  assert.equal((await c.post('/api/public/contact', { name: 'Ana', email: 'ana@example.com', subject: 'Hi', message: 'Hello AICT-TL team', lang: 'pt', consent: true })).status, 201);
  const noConsent = await c.post('/api/public/contact', { name: 'Ana', email: 'ana@example.com', message: 'Hello again team' });
  assert.equal(noConsent.status, 400);
  assert.equal(noConsent.json.code, 'CONSENT_REQUIRED');
  assert.equal((await c.post('/api/public/contact', { name: 'Bot', email: 'bot@example.com', message: 'spam spam spam', website: 'http://spam', consent: true })).status, 200);
  assert.equal((await c.post('/api/public/membership', { name: 'Jose', email: 'jose@example.com', motivation: 'I work in ICT and want to help', category: 'efetivo', consent: true })).status, 201);
  assert.equal((await c.post('/api/public/membership', { name: 'Jose', email: 'jose@example.com', motivation: 'duplicate pending one', consent: true })).status, 400);
  const root = await login(ADMIN.email, ADMIN.password);
  const msgs = (await root.get('/api/admin/messages')).json;
  assert.equal(msgs.length, 1, 'honeypot submission must not be stored');
  assert.equal(msgs[0].lang, 'pt');
});

test('admin API requires authentication; bad logins are rejected', async () => {
  const c = client();
  assert.equal((await c.get('/api/admin/users')).status, 401);
  assert.equal((await c.post('/api/auth/login', { email: ADMIN.email, password: 'wrong' })).status, 401);
  assert.equal((await c.post('/api/auth/login', { email: 'nobody@test.local', password: 'whatever12' })).status, 401);
});

test('RBAC: contributor can draft but not publish, and is locked out of access control', async () => {
  const root = await login(ADMIN.email, ADMIN.password);
  const roles = (await root.get('/api/admin/roles')).json;
  const editorRole = roles.find((r) => r.key === 'contributor');
  assert.equal((await root.post('/api/admin/users', { name: 'Ed', email: 'ed@test.local', password: 'EditorPass123', role_id: editorRole.id })).status, 201);

  const ed = client();
  const l = await ed.post('/api/auth/login', { email: 'ed@test.local', password: 'EditorPass123' });
  assert.equal(l.json.user.mustChangePassword, true);
  assert.equal((await ed.get('/api/admin/news')).status, 403, 'must change password first');
  assert.equal((await ed.post('/api/auth/password', { current: 'EditorPass123', next: 'EditorNewPass456' })).status, 200);

  const article = { title: { tet: 'Notísia <script>alert(1)</script>', pt: '', en: 'News', id: '' }, body: { tet: 'Parágrafu 1\n\nParágrafu 2' }, status: 'draft' };
  const created = await ed.post('/api/admin/news', article);
  assert.equal(created.status, 201);
  assert.match(created.json.slug, /^notisia-script-alert-1-script/);
  assert.equal((await ed.post('/api/admin/news', { ...article, status: 'published' })).status, 403, 'contributor lacks news.publish');
  assert.equal((await ed.get('/api/admin/users')).status, 403);
  assert.equal((await ed.get('/api/admin/roles')).status, 403);
  assert.equal((await ed.get('/api/admin/audit')).status, 403);
  assert.equal((await ed.get('/api/admin/messages')).status, 403);

  // draft is invisible publicly; once published by an authorised user it appears
  assert.equal((await client().get('/api/public/news/' + created.json.slug)).status, 404);
  const pub = await root.put('/api/admin/news/' + created.json.id, { ...article, status: 'published' });
  assert.equal(pub.status, 200);
  const pubc = (await client().get('/api/public/content')).json;
  assert.equal(pubc.news.length, 1);
  assert.equal((await client().get('/api/public/news/' + created.json.slug)).status, 200);
});

test('uploads: only real images accepted; media URLs are validated', async () => {
  const root = await login(ADMIN.email, ADMIN.password);
  const fd = new FormData(); fd.append('file', new Blob([PNG], { type: 'image/png' }), 'x.png');
  const ok = await root.post('/api/admin/upload', fd);
  assert.equal(ok.status, 201);
  assert.match(ok.json.url, /^\/uploads\/[\w-]+\.png$/);
  const img = await fetch(BASE + ok.json.url);
  assert.equal(img.status, 200);
  assert.equal(img.headers.get('x-content-type-options'), 'nosniff');

  const bad = new FormData(); bad.append('file', new Blob(['<svg onload=alert(1)>'], { type: 'image/png' }), 'x.png');
  assert.equal((await root.post('/api/admin/upload', bad)).status, 400, 'content sniffing, not the claimed mime');
  assert.equal((await root.post('/api/admin/programs', { title: { tet: 'X' }, description: { tet: 'Y' }, image: 'javascript:alert(1)' })).status, 400);
});

test('RBAC: privilege escalation through users/roles is blocked', async () => {
  const root = await login(ADMIN.email, ADMIN.password);
  const perms = ['dashboard.view', 'users.read', 'users.manage', 'roles.read'];
  const r = await root.post('/api/admin/roles', { name: 'People Manager', permissions: perms });
  assert.equal(r.status, 201);
  assert.equal((await root.post('/api/admin/users', { name: 'Pm', email: 'pm@test.local', password: 'ManagerPass123', role_id: r.json.id })).status, 201);
  const pm = client();
  await pm.post('/api/auth/login', { email: 'pm@test.local', password: 'ManagerPass123' });
  await pm.post('/api/auth/password', { current: 'ManagerPass123', next: 'ManagerNew12345' });

  const roles = (await root.get('/api/admin/roles')).json;
  const superRole = roles.find((x) => x.key === 'super_admin');
  const adminRole = roles.find((x) => x.key === 'admin');
  assert.equal((await pm.post('/api/admin/users', { name: 'X', email: 'x@test.local', password: 'SomePass12345', role_id: superRole.id })).status, 403);
  assert.equal((await pm.post('/api/admin/users', { name: 'X', email: 'x@test.local', password: 'SomePass12345', role_id: adminRole.id })).status, 403);
  assert.equal((await pm.put('/api/admin/roles/' + r.json.id, { permissions: ['roles.manage'] })).status, 403, 'needs roles.manage');

  const users = (await pm.get('/api/admin/users')).json;
  const rootUser = users.find((u) => u.email === ADMIN.email);
  assert.equal((await pm.put('/api/admin/users/' + rootUser.id, { password: 'HijackPass12345' })).status, 403, 'cannot touch a super admin');
  assert.equal((await pm.del('/api/admin/users/' + rootUser.id)).status, 403);
});

test('safety rails: cannot delete yourself / the last super admin; super_admin role is immutable', async () => {
  const root = await login(ADMIN.email, ADMIN.password);
  const users = (await root.get('/api/admin/users')).json;
  const me = users.find((u) => u.email === ADMIN.email);
  assert.equal((await root.del('/api/admin/users/' + me.id)).status, 400);
  assert.equal((await root.put('/api/admin/users/' + me.id, { active: false })).status, 400);
  const roles = (await root.get('/api/admin/roles')).json;
  assert.equal((await root.put('/api/admin/roles/' + roles.find((x) => x.key === 'super_admin').id, { permissions: [] })).status, 400);
  assert.equal((await root.del('/api/admin/roles/' + roles.find((x) => x.key === 'admin').id)).status, 400, 'system role');
});

test('deactivating a user kills their existing session immediately', async () => {
  const root = await login(ADMIN.email, ADMIN.password);
  const roles = (await root.get('/api/admin/roles')).json;
  const mk = await root.post('/api/admin/users', { name: 'V', email: 'v@test.local', password: 'ViewerPass123', role_id: roles.find((x) => x.key === 'viewer').id });
  const v = client();
  await v.post('/api/auth/login', { email: 'v@test.local', password: 'ViewerPass123' });
  await v.post('/api/auth/password', { current: 'ViewerPass123', next: 'ViewerNew123456' });
  assert.equal((await v.get('/api/admin/stats')).status, 200);
  assert.equal((await root.put('/api/admin/users/' + mk.json.id, { active: false })).status, 200);
  assert.equal((await v.get('/api/admin/stats')).status, 401);
});

test('audit log records sensitive actions', async () => {
  const root = await login(ADMIN.email, ADMIN.password);
  const log = (await root.get('/api/admin/audit?limit=200')).json;
  const actions = new Set(log.map((l) => l.action));
  for (const a of ['login.success', 'login.failed', 'users.create', 'news.create']) assert.ok(actions.has(a), 'missing audit action ' + a);
});
