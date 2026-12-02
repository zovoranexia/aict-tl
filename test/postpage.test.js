'use strict';
// Single-article page (/news/<slug>) and the startup repair of articles saved as HTML but flagged as text.
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ADMIN = { email: 'root@test.local', password: 'RootPass12345' };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aict-pp-'));
let proc, base, port = 0;
function start() {
  port = 4100 + Math.floor(Math.random() * 90);
  base = `http://127.0.0.1:${port}`;
  proc = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'index.js')], {
    env: { ...process.env, PORT: String(port), DATA_DIR: path.join(tmp, 'data'), UPLOAD_DIR: path.join(tmp, 'uploads'), ADMIN_EMAIL: ADMIN.email, ADMIN_PASSWORD: ADMIN.password },
    stdio: 'ignore',
  });
  return (async () => { for (let i = 0; i < 80; i++) { try { await fetch(base + '/api/public/content'); return; } catch { await new Promise((r) => setTimeout(r, 150)); } } throw new Error('server did not start'); })();
}
const stop = () => new Promise((resolve) => { if (!proc) return resolve(); proc.once('exit', resolve); proc.kill(); });
test.after(async () => { await stop(); try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* ignore */ } });

let cookie = '';
async function call(method, url, body) {
  const h = { 'X-Requested-With': 'aict', 'Content-Type': 'application/json' };
  if (cookie) h.Cookie = cookie;
  const res = await fetch(base + url, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  let json = null; try { json = await res.json(); } catch { /* none */ }
  return { status: res.status, json };
}

test('article page: head is filled and escaped, unknown or scheduled articles are 404', async () => {
  await start();
  assert.equal((await call('POST', '/api/auth/login', ADMIN)).status, 200);
  const made = await call('POST', '/api/admin/news', {
    title: { en: 'Tom & "Jerry" <script>alert(1)</script>' }, excerpt: { en: 'A short <b>summary</b> & more' },
    body: { en: '<p>Hello <b>world</b></p><script>alert(2)</script>' }, status: 'published',
  });
  assert.equal(made.status, 201, JSON.stringify(made.json));

  const res = await fetch(`${base}/news/${made.json.slug}`);
  const html = await res.text();
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/html/);
  assert.ok(!/\{\{[A-Z]+\}\}/.test(html), 'no template tokens left');
  assert.ok(html.includes(`<link rel="canonical" href="${base}/news/${made.json.slug}">`));
  assert.ok(html.includes('property="og:title"') && html.includes('Tom &amp; &quot;Jerry&quot; &lt;script&gt;'), 'title is escaped');
  assert.ok(!html.includes('<script>alert'), 'nothing unescaped from the article reaches the page');
  assert.ok(html.includes('<noscript><h1>') && html.includes('<strong>world</strong>'), 'noscript carries the sanitised body');

  const missing = await fetch(`${base}/news/does-not-exist`);
  assert.equal(missing.status, 404);
  assert.match(await missing.text(), /<title>AICT-TL<\/title>/);

  const future = await call('POST', '/api/admin/news', { title: { en: 'Later' }, excerpt: { en: 'x' }, body: { en: 'x' }, status: 'published', published_at: new Date(Date.now() + 864e5).toISOString() });
  assert.equal((await fetch(`${base}/news/${future.json.slug}`)).status, 404, 'a scheduled article has no page yet');
  assert.equal((await fetch(`${base}/news/${made.json.slug}/`)).status, 200, 'a trailing slash is fine');
});

test('startup repair: HTML saved while flagged as text is sanitised and flagged html', async () => {
  await stop();
  const db = new DatabaseSync(path.join(tmp, 'data', 'aict-tl.db'));
  const ins = db.prepare("INSERT INTO news(slug,title,excerpt,body,status,published_at,body_format) VALUES(?,?,?,?,'published',datetime('now','-1 day'),'text')");
  ins.run('broken', JSON.stringify({ tet: 'Broken' }), JSON.stringify({ tet: 'x' }), JSON.stringify({ tet: '<p class="ta-justify">Texto <b>forte</b></p><script>alert(1)</script><img src=x onerror=alert(2)>' }));
  ins.run('legacy', JSON.stringify({ tet: 'Legacy' }), JSON.stringify({ tet: 'x' }), JSON.stringify({ tet: 'Plain text with <b>literal tags</b>\n\nSecond paragraph' }));
  db.close();
  await start();
  const broken = await (await fetch(`${base}/api/public/news/broken`)).json();
  assert.equal(broken.body_format, 'html');
  assert.equal(broken.body.tet, '<p class="ta-justify">Texto <strong>forte</strong></p>');
  const legacy = await (await fetch(`${base}/api/public/news/legacy`)).json();
  assert.equal(legacy.body_format, 'text', 'genuine plain-text articles are left alone');
  assert.equal(legacy.body.tet, 'Plain text with <b>literal tags</b>\n\nSecond paragraph');
});
