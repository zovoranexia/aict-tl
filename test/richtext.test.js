'use strict';
// News rich-text editor: the allow-list sanitiser (unit) and the stored/published article (API).
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { sanitize, textToHtml } = require('../server/richtext');

test('sanitiser keeps the formatting the editor produces', () => {
  assert.equal(sanitize('<p>Hi <b>bold</b> <i>it</i> <u>u</u> <strike>s</strike></p>'), '<p>Hi <strong>bold</strong> <em>it</em> <u>u</u> <s>s</s></p>');
  assert.equal(sanitize('<h1>T</h1><h3>S</h3>'), '<h2>T</h2><h3>S</h3>');
  assert.equal(sanitize('<ul><li>a</li><li>b<ul><li>c</li></ul></li></ul><ol><li>1</li></ol>'), '<ul><li>a</li><li>b<ul><li>c</li></ul></li></ul><ol><li>1</li></ol>');
  assert.equal(sanitize('<p style="text-align: center">mid</p>'), '<p class="ta-center">mid</p>');
  assert.equal(sanitize('<blockquote>q</blockquote><hr>'), '<blockquote><p>q</p></blockquote><hr>');
  assert.equal(sanitize('<img src="/uploads/a.png" alt="A cat">'), '<p><img src="/uploads/a.png" alt="A cat" loading="lazy"></p>');
  assert.equal(sanitize('<a href="https://ict.org.tl/x?a=1&b=2">go</a>'), '<p><a href="https://ict.org.tl/x?a=1&amp;b=2" target="_blank" rel="noopener noreferrer">go</a></p>');
  assert.equal(sanitize('<p><br></p><p></p><p>&nbsp;</p>'), '', 'empty paragraphs vanish');
  assert.equal(sanitize('   '), '');
});

test('sanitiser removes scripts, handlers, bad URLs and unknown markup', () => {
  const bad = [
    '<script>alert(1)</script>', '<img src=x onerror=alert(1)>', '<svg onload=alert(1)><script>alert(1)</script></svg>',
    '<iframe src="https://evil.example"></iframe>', '<a href="javascript:alert(1)">x</a>', '<a href="java&#x09;script:alert(1)">x</a>',
    '<a href="data:text/html;base64,AAAA">x</a>', '<img src="javascript:alert(1)">', '<img src="//evil.example/a.png">',
    '<p onclick="alert(1)" style="background:url(javascript:alert(1))">x</p>', '<style>body{display:none}</style>', '<object data="x"></object>',
    '<math><mi xlink:href="javascript:alert(1)">x</mi></math>', '<p title=">"><img src=x onerror=alert(1)>',
  ];
  for (const b of bad) {
    const out = sanitize(b);
    assert.ok(!/<script|<iframe|<svg|<style|<object|<math|javascript:|data:|onerror|onclick|onload|style=|evil\.example/i.test(out), `unsafe output for ${b}: ${out}`);
  }
  assert.equal(sanitize('<script>alert(1)</script><p>ok</p>'), '<p>ok</p>');
  assert.equal(sanitize('<a href="javascript:alert(1)">label</a>'), '<p>label</p>', 'the text survives, the link does not');
  assert.equal(sanitize('<p>a < b &amp; <b>c</b> > d &lt;script&gt;</p>'), '<p>a &lt; b &amp; <strong>c</strong> &gt; d &lt;script&gt;</p>', 'text is always escaped');
  assert.equal(sanitize('<p>unclosed <b>bold'), '<p>unclosed <strong>bold</strong></p>');
});

test('plain text is converted to paragraphs and escaped', () => {
  assert.equal(textToHtml('one\ntwo\n\nthree & <four>'), '<p>one<br>two</p><p>three &amp; &lt;four&gt;</p>');
  assert.equal(sanitize('first\n\nsecond'), '<p>first</p><p>second</p>');
});

/* ------------------------------ API ------------------------------ */
const ADMIN = { email: 'root@test.local', password: 'RootPass12345' };
let proc, tmp, base;
async function boot() {
  const port = 3800 + Math.floor(Math.random() * 90);
  base = `http://127.0.0.1:${port}`;
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aict-rt-'));
  proc = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'index.js')], {
    env: { ...process.env, PORT: String(port), DATA_DIR: path.join(tmp, 'data'), UPLOAD_DIR: path.join(tmp, 'uploads'), ADMIN_EMAIL: ADMIN.email, ADMIN_PASSWORD: ADMIN.password },
    stdio: 'ignore',
  });
  for (let i = 0; i < 80; i++) { try { await fetch(base + '/api/public/content'); return; } catch { await new Promise((r) => setTimeout(r, 150)); } }
  throw new Error('server did not start');
}
test.after(() => { proc?.kill(); try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* ignore */ } });

test('news: HTML body is sanitised on save and published with its format', async () => {
  await boot();
  let cookie = '';
  const call = async (method, url, body) => {
    const h = { 'X-Requested-With': 'aict', 'Content-Type': 'application/json' };
    if (cookie) h.Cookie = cookie;
    const res = await fetch(base + url, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
    const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    let json = null; try { json = await res.json(); } catch { /* none */ }
    return { status: res.status, json };
  };
  assert.equal((await call('POST', '/api/auth/login', ADMIN)).status, 200);

  const dirty = '<h2>Title</h2><p>Hello <b>world</b><script>alert(1)</script> <a href="javascript:alert(1)">bad</a></p><img src=x onerror=alert(1)><ul><li>one</li></ul>';
  const made = await call('POST', '/api/admin/news', { title: { tet: 'Rich' }, excerpt: { tet: 'x' }, body: { tet: dirty, en: '<p><br></p>' }, status: 'published' });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  assert.equal(made.json.body_format, 'html');
  assert.equal(made.json.body.tet, '<h2>Title</h2><p>Hello <strong>world</strong> bad</p><ul><li>one</li></ul>');
  assert.equal(made.json.body.en, '', 'an empty editor is stored as empty');

  const pub = await call('GET', '/api/public/news/' + made.json.slug);
  assert.equal(pub.status, 200);
  assert.equal(pub.json.body_format, 'html');
  assert.ok(!/script|onerror|javascript:/i.test(pub.json.body.tet));

  // an API client that still sends plain text gets paragraphs
  const plain = await call('POST', '/api/admin/news', { title: { tet: 'Plain' }, excerpt: { tet: 'x' }, body: { tet: 'one\n\ntwo' } });
  assert.equal(plain.json.body.tet, '<p>one</p><p>two</p>');

  // a body with only empty markup does not satisfy "at least one language"
  const empty = await call('POST', '/api/admin/news', { title: { tet: 'Empty' }, excerpt: { tet: 'x' }, body: { tet: '<p><br></p>' } });
  assert.equal(empty.status, 400);
});

test('sanitiser keeps only the known picture placements', () => {
  assert.equal(sanitize('<img src="/uploads/a.png" alt="A" class="img-left">'), '<p><img src="/uploads/a.png" alt="A" class="img-left" loading="lazy"></p>');
  assert.equal(sanitize('<img src="/uploads/a.png" class="img-center evil" onclick="x()">'), '<p><img src="/uploads/a.png" alt="" class="img-center" loading="lazy"></p>');
  assert.equal(sanitize('<img src="/uploads/a.png" align="right">'), '<p><img src="/uploads/a.png" alt="" class="img-right" loading="lazy"></p>');
  assert.equal(sanitize('<img src="/uploads/a.png" class="is-sel img-huge">'), '<p><img src="/uploads/a.png" alt="" loading="lazy"></p>', 'unknown classes are dropped');
});
