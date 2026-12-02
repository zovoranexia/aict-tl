'use strict';
/**
 * GET /news/:slug — the single-article page.
 * The page itself (public/post.html + post.js) renders the article client-side in the visitor's language; the server only
 * fills in the <head> (title, description, canonical, Open Graph / Twitter card) and a <noscript> copy, so shared links get
 * a proper preview and crawlers see the text. Everything inserted is escaped; the body is the already-sanitised HTML.
 */
const fs = require('node:fs');
const path = require('node:path');
const { db } = require('./db');
const { parseI18n } = require('./util');
const { publicBase } = require('./routes/public');

const TPL = path.join(__dirname, '..', 'public', 'post.html');
const isProd = process.env.NODE_ENV === 'production';
let cached = null;
const template = () => (isProd && cached ? cached : (cached = fs.readFileSync(TPL, 'utf8')));

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const first = (o) => (o && (o.tet || o.pt || o.en || o.id)) || '';
const plain = (html) => String(html).replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
const clip = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);

module.exports = function postPage(req, res) {
  const r = db.prepare(`SELECT n.slug,n.title,n.excerpt,n.body,n.body_format,n.image,c.name AS category FROM news n
                        LEFT JOIN news_categories c ON c.id=n.category_id
                        WHERE n.slug=? AND n.status='published' AND COALESCE(n.published_at,'') <= datetime('now')`).get(req.params.slug);
  const base = publicBase(req);
  const url = `${base}/news/${encodeURIComponent(req.params.slug)}`;
  let title = 'AICT-TL', desc = '', image = '', noscript = '';
  if (r) {
    title = first(parseI18n(r.title)) || title;
    const body = first(parseI18n(r.body));
    desc = clip(first(parseI18n(r.excerpt)) || plain(r.body_format === 'html' ? body : esc(body)), 200);
    image = r.image ? (/^https?:/i.test(r.image) ? r.image : base + r.image) : '';
    noscript = r.body_format === 'html' ? body : body.split(/\n{2,}/).filter(Boolean).map((p) => `<p>${esc(p)}</p>`).join('');
  }
  const meta = [
    `<link rel="canonical" href="${esc(url)}">`,
    '<meta property="og:type" content="article">',
    '<meta property="og:site_name" content="AICT-TL">',
    `<meta property="og:title" content="${esc(title)}">`,
    `<meta property="og:url" content="${esc(url)}">`,
    desc ? `<meta property="og:description" content="${esc(desc)}"><meta name="description" content="${esc(desc)}">` : '',
    image ? `<meta property="og:image" content="${esc(image)}"><meta name="twitter:card" content="summary_large_image">` : '<meta name="twitter:card" content="summary">',
  ].filter(Boolean).join('\n  ');
  const html = template()
    .replace('{{TITLE}}', esc(title === 'AICT-TL' ? title : `${title} · AICT-TL`))
    .replace('{{META}}', meta)
    .replace('{{NOSCRIPT}}', noscript ? `<noscript><h1>${esc(title)}</h1>${noscript}</noscript>` : '');
  res.status(r ? 200 : 404).set('Cache-Control', 'no-cache').type('html').send(html);
};
