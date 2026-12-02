'use strict';
// News: scheduled publishing (future date = hidden until it arrives) and categories.
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ADMIN = { email: 'root@test.local', password: 'RootPass12345' };
let proc, tmp, base, cookie = '';
async function boot() {
  const port = 3900 + Math.floor(Math.random() * 90);
  base = `http://127.0.0.1:${port}`;
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aict-np-'));
  proc = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'index.js')], {
    env: { ...process.env, PORT: String(port), DATA_DIR: path.join(tmp, 'data'), UPLOAD_DIR: path.join(tmp, 'uploads'), ADMIN_EMAIL: ADMIN.email, ADMIN_PASSWORD: ADMIN.password },
    stdio: 'ignore',
  });
  for (let i = 0; i < 80; i++) { try { await fetch(base + '/api/public/content'); return; } catch { await new Promise((r) => setTimeout(r, 150)); } }
  throw new Error('server did not start');
}
test.after(() => { proc?.kill(); try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* ignore */ } });
async function call(method, url, body) {
  const h = { 'X-Requested-With': 'aict', 'Content-Type': 'application/json' };
  if (cookie) h.Cookie = cookie;
  const res = await fetch(base + url, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  let json = null; try { json = await res.json(); } catch { /* none */ }
  return { status: res.status, json };
}
const article = (over = {}) => ({ title: { en: 'T' }, excerpt: { en: 'x' }, body: { en: 'Body' }, status: 'published', ...over });
const inDays = (n) => new Date(Date.now() + n * 864e5).toISOString();

test('news: scheduling and categories', async () => {
  await boot();
  assert.equal((await call('POST', '/api/auth/login', ADMIN)).status, 200);

  /* ---- categories ---- */
  const cats = (await call('GET', '/api/admin/news-categories')).json;
  assert.ok(cats.length >= 5, 'default categories are seeded');
  assert.ok(cats[0].name.tet && cats[0].name.en, 'names are stored per language');
  const made = await call('POST', '/api/admin/news-categories', { name: { en: 'Research', tet: 'Peskiza' }, sort_order: 9 });
  assert.equal(made.status, 201);
  assert.equal(made.json.slug, 'research');
  assert.equal((await call('POST', '/api/admin/news-categories', { name: { en: '' } })).status, 400, 'a name is required');

  assert.equal((await call('POST', '/api/admin/news', article({ category_id: 99999 }))).status, 400, 'unknown category is refused');
  const withCat = await call('POST', '/api/admin/news', article({ title: { en: 'Categorised' }, category_id: made.json.id }));
  assert.equal(withCat.status, 201, JSON.stringify(withCat.json));
  assert.equal(withCat.json.category_id, made.json.id);
  assert.equal(withCat.json.category.en, 'Research', 'the list carries the category name');
  const pub = (await call('GET', '/api/public/news/' + withCat.json.slug)).json;
  assert.equal(pub.category.en, 'Research');
  assert.equal((await call('POST', '/api/admin/news', article({ title: { en: 'None' }, category_id: '' }))).json.category_id, null);

  // deleting a category keeps the articles
  assert.equal((await call('DELETE', '/api/admin/news-categories/' + made.json.id)).status, 200);
  const after = (await call('GET', '/api/admin/news')).json.find((n) => n.id === withCat.json.id);
  assert.equal(after.category_id, null);

  /* ---- scheduling ---- */
  const live = await call('POST', '/api/admin/news', article({ title: { en: 'Live now' } }));
  assert.ok(live.json.published_at, 'publishing without a date means now');
  const future = await call('POST', '/api/admin/news', article({ title: { en: 'Scheduled one' }, published_at: inDays(3) }));
  assert.equal(future.status, 201);
  assert.equal(future.json.status, 'published');
  assert.ok(new Date(future.json.published_at.replace(' ', 'T') + 'Z') > new Date(), 'the chosen date is kept');
  const draftDated = await call('POST', '/api/admin/news', article({ title: { en: 'Planned draft' }, status: 'draft', published_at: inDays(5) }));
  assert.ok(draftDated.json.published_at, 'a draft keeps its planned date');
  const past = await call('POST', '/api/admin/news', article({ title: { en: 'Backdated' }, published_at: inDays(-10) }));
  assert.ok(past.json.published_at < live.json.published_at, 'a past date backdates the article');

  const content = (await call('GET', '/api/public/content')).json;
  const slugs = content.news.map((n) => n.slug);
  assert.ok(slugs.includes(live.json.slug) && slugs.includes(past.json.slug));
  assert.ok(!slugs.includes(future.json.slug), 'a scheduled article is not listed yet');
  assert.ok(!slugs.includes(draftDated.json.slug));
  assert.equal((await call('GET', '/api/public/news/' + future.json.slug)).status, 404, 'nor reachable by its address');
  assert.equal((await call('GET', '/api/public/news/' + past.json.slug)).status, 200);

  // rescheduling to the past makes it appear; an invalid date is refused
  const now = await call('PUT', '/api/admin/news/' + future.json.id, article({ title: { en: 'Scheduled one' }, published_at: inDays(-1) }));
  assert.equal(now.status, 200);
  assert.equal((await call('GET', '/api/public/news/' + future.json.slug)).status, 200);
  assert.equal((await call('POST', '/api/admin/news', article({ published_at: 'not a date' }))).status, 400);
  // re-saving a live article without a date keeps its date
  const keep = await call('PUT', '/api/admin/news/' + live.json.id, article({ title: { en: 'Live now' } }));
  assert.equal(keep.json.published_at, live.json.published_at);
});
