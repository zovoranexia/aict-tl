'use strict';
/**
 * Allow-list HTML sanitiser for the news editor.
 *
 * The output is REBUILT from a parsed tree — nothing from the input is copied through verbatim — so only
 * the tags / attributes listed here can ever reach the public page. Everything is escaped on the way out.
 *
 * Allowed:  p h2 h3 h4 blockquote ul ol li hr br strong em u s a[href] img[src,alt]
 *           + text alignment as a class: ta-center | ta-right | ta-justify
 *           + picture placement as a class on img: img-left | img-center | img-right
 * Dropped (with their content): script style iframe object embed svg math noscript template textarea select …
 * Unknown tags are unwrapped (their text is kept).
 */

const RAW_TEXT = new Set(['script', 'style', 'textarea', 'title', 'iframe', 'xmp', 'plaintext']);
const DROP_TREE = new Set(['object', 'embed', 'svg', 'math', 'noscript', 'template', 'select', 'applet', 'frameset', 'head']);
const ALIAS = {
  b: 'strong', i: 'em', strike: 's', del: 's', ins: 'u',
  h1: 'h2', h5: 'h4', h6: 'h4',
  div: 'p', section: 'p', article: 'p', header: 'p', footer: 'p', main: 'p', figure: 'p', figcaption: 'p', pre: 'p', address: 'p', center: 'p',
  table: 'p', thead: 'p', tbody: 'p', tfoot: 'p', tr: 'p', td: 'p', th: 'p', dd: 'p', dt: 'p',
};
const VOID = new Set(['br', 'hr', 'img']);
const KEEP = new Set(['p', 'h2', 'h3', 'h4', 'blockquote', 'ul', 'ol', 'li', 'hr', 'br', 'strong', 'em', 'u', 's', 'a', 'img']);
const HEADINGS = new Set(['p', 'h2', 'h3', 'h4']);
const LIST = new Set(['ul', 'ol']);
const BLOCK = new Set(['p', 'h2', 'h3', 'h4', 'blockquote', 'ul', 'ol', 'li', 'hr']);
const MAX_DEPTH = 40;

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
function decode(s) {
  return s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|amp|lt|gt|quot|apos|nbsp);/gi, (m, g) => {
    if (g[0] === '#') {
      const cp = g[1].toLowerCase() === 'x' ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10);
      if (!cp || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) return '';
      return String.fromCodePoint(cp);
    }
    return NAMED[g.toLowerCase()];
  });
}
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = (s) => esc(s).replace(/"/g, '&quot;');

/* ---------------------------- tokenizer ---------------------------- */
function tokenize(html) {
  const out = [];
  const n = html.length;
  let i = 0;
  while (i < n) {
    const lt = html.indexOf('<', i);
    if (lt < 0) { out.push({ text: html.slice(i) }); break; }
    if (lt > i) out.push({ text: html.slice(i, lt) });
    if (html.startsWith('<!--', lt)) { const e = html.indexOf('-->', lt + 4); i = e < 0 ? n : e + 3; continue; }
    const m = /^<(\/?)([a-zA-Z][a-zA-Z0-9:-]*)/.exec(html.slice(lt, lt + 64));
    if (!m) {
      if (/^<[!?]/.test(html.slice(lt, lt + 2))) { const e = html.indexOf('>', lt); i = e < 0 ? n : e + 1; continue; }
      out.push({ text: '<' }); i = lt + 1; continue; // a lone "<" is just text
    }
    const closing = m[1] === '/';
    const name = m[2].toLowerCase();
    let p = lt + m[0].length;
    const attrs = {};
    let selfClose = false;
    let ended = false;
    while (p < n) {
      while (p < n && /[\s/]/.test(html[p])) { if (html[p] === '/') selfClose = true; p++; }
      if (html[p] === '>') { p++; ended = true; break; }
      if (p >= n) break;
      selfClose = false;
      const s = p;
      while (p < n && !/[\s=/>]/.test(html[p])) p++;
      const an = html.slice(s, p).toLowerCase();
      while (p < n && /\s/.test(html[p])) p++;
      let val = '';
      if (html[p] === '=') {
        p++;
        while (p < n && /\s/.test(html[p])) p++;
        if (html[p] === '"' || html[p] === "'") {
          const q = html[p]; const e = html.indexOf(q, p + 1);
          if (e < 0) { p = n; break; }
          val = html.slice(p + 1, e); p = e + 1;
        } else { const s2 = p; while (p < n && !/[\s>]/.test(html[p])) p++; val = html.slice(s2, p); }
      }
      if (an && !(an in attrs)) attrs[an] = decode(val);
    }
    if (!ended) break; // unterminated tag: discard the rest
    i = p;
    if (!closing && RAW_TEXT.has(name)) { // skip raw text content entirely
      const re = new RegExp('</' + name + '[\\s/>]', 'i');
      const rest = html.slice(i); const mm = re.exec(rest);
      if (!mm) { i = n; } else { const e = html.indexOf('>', i + mm.index); i = e < 0 ? n : e + 1; }
      continue;
    }
    out.push({ tag: name, closing, attrs, selfClose });
  }
  return out;
}

/* ------------------------------ tree ------------------------------- */
function parse(html) {
  const root = { tag: '#root', children: [] };
  const stack = [root];
  let dropTag = null; let dropDepth = 0;
  for (const t of tokenize(html)) {
    if (dropTag) {
      if (t.tag === dropTag) { if (t.closing) { if (--dropDepth === 0) dropTag = null; } else if (!t.selfClose) dropDepth++; }
      continue;
    }
    if ('text' in t) { stack[stack.length - 1].children.push({ text: decode(t.text) }); continue; }
    const tag = ALIAS[t.tag] || t.tag;
    if (!t.closing && DROP_TREE.has(t.tag)) { if (!t.selfClose) { dropTag = t.tag; dropDepth = 1; } continue; }
    if (!KEEP.has(tag)) continue; // unknown tag: unwrap (children flow into the parent)
    if (t.closing) {
      for (let k = stack.length - 1; k > 0; k--) if (stack[k].tag === tag) { stack.length = k; break; }
      continue;
    }
    const el = { tag, attrs: t.attrs, children: [] };
    stack[stack.length - 1].children.push(el);
    if (!VOID.has(tag) && !t.selfClose && stack.length < MAX_DEPTH) stack.push(el);
  }
  return root.children;
}

/* ---------------------------- serialise ---------------------------- */
const SAFE_HREF = /^(?:https?:\/\/[^\s"'<>`]+|mailto:[^\s"'<>`]+|tel:[+\d\s().-]+|\/(?!\/)[^\s"'<>`]*|#[\w-]+)$/i;
function cleanHref(v) {
  const s = String(v || '').replace(/[\u0000-\u001f\u007f-\u009f\s]+/g, '').trim();
  return s.length <= 2000 && SAFE_HREF.test(s) ? s : '';
}
function cleanSrc(v) {
  const s = String(v || '').trim();
  return s.length <= 500 && (/^\/uploads\/[\w.-]+$/.test(s) || /^https:\/\/[^\s"'<>`]+$/i.test(s)) ? s : '';
}
function alignClass(el) {
  const a = el.attrs || {};
  const c = /\bta-(center|right|justify)\b/.exec(a.class || '') || /text-align\s*:\s*(center|right|justify)/i.exec(a.style || '') || /^(center|right|justify)$/i.exec(a.align || '');
  return c ? ` class="ta-${c[1].toLowerCase()}"` : '';
}
const hasContent = (s) => /<img\b/.test(s) || s.replace(/<[^>]*>/g, '').replace(/&nbsp;|\s/g, '') !== '';
function trimInline(s) { return s.replace(/^(?:\s|<br>)+/, '').replace(/(?:\s|<br>)+$/, ''); }

function inline(nodes) {
  let out = '';
  for (const n of nodes) {
    if ('text' in n) { out += esc(n.text.replace(/[ \t\r\n\f ]+/g, ' ')); continue; }
    switch (n.tag) {
      case 'br': out += '<br>'; break;
      case 'hr': break;
      case 'img': {
        const src = cleanSrc(n.attrs.src);
        const place = /\bimg-(left|center|right)\b/.exec(n.attrs.class || '') || /^(left|center|right)$/i.exec(n.attrs.align || ''); // picture placement set in the editor
        if (src) out += `<img src="${escAttr(src)}" alt="${escAttr((n.attrs.alt || '').slice(0, 300))}"${place ? ` class="img-${place[1].toLowerCase()}"` : ''} loading="lazy">`;
        break;
      }
      case 'a': {
        const inner = inline(n.children);
        const href = cleanHref(n.attrs.href);
        if (!href || !hasContent(inner)) { out += inner; break; }
        out += /^https?:/i.test(href) ? `<a href="${escAttr(href)}" target="_blank" rel="noopener noreferrer">${inner}</a>` : `<a href="${escAttr(href)}">${inner}</a>`;
        break;
      }
      case 'strong': case 'em': case 'u': case 's': {
        const inner = inline(n.children);
        out += hasContent(inner) ? `<${n.tag}>${inner}</${n.tag}>` : inner;
        break;
      }
      default: { // a block element inside an inline context (e.g. a <p> inside a <li>): flatten it
        const inner = inline(n.children);
        out += (out && !/\s$|<br>$/.test(out) ? ' ' : '') + inner + ' ';
      }
    }
  }
  return out;
}

function list(el) {
  const items = [];
  let run = [];
  const flush = () => { if (run.length) { const h = trimInline(inline(run)); if (hasContent(h)) items.push(`<li>${h}</li>`); run = []; } };
  for (const c of el.children) {
    if (c.tag === 'li') { flush(); const li = listItem(c); if (li) items.push(li); }
    else if (LIST.has(c.tag)) { flush(); const sub = list(c); if (sub) items.push(`<li>${sub}</li>`); }
    else run.push(c);
  }
  flush();
  return items.length ? `<${el.tag}>${items.join('')}</${el.tag}>` : '';
}
function listItem(li) {
  let out = ''; let run = [];
  const flush = () => { if (run.length) { const h = trimInline(inline(run)); if (hasContent(h)) out += (out && !out.endsWith('</ul>') && !out.endsWith('</ol>') ? '<br>' : '') + h; run = []; } };
  for (const c of li.children) {
    if (LIST.has(c.tag)) { flush(); out += list(c); } else run.push(c);
  }
  flush();
  return hasContent(out) ? `<li>${out}</li>` : '';
}

function blocks(nodes, wrap = 'p', cls = '') {
  let out = ''; let run = [];
  const flush = () => {
    if (!run.length) return;
    const h = trimInline(inline(run)); run = [];
    if (hasContent(h)) out += `<${wrap}${cls}>${h}</${wrap}>`;
  };
  for (const n of nodes) {
    if (!('tag' in n) || !BLOCK.has(n.tag)) { run.push(n); continue; }
    flush();
    if (n.tag === 'hr') out += '<hr>';
    else if (LIST.has(n.tag)) out += list(n);
    else if (n.tag === 'li') out += blocks(n.children, 'p', '');
    else if (n.tag === 'blockquote') { const inner = blocks(n.children, 'p', ''); if (hasContent(inner)) out += `<blockquote${alignClass(n)}>${inner}</blockquote>`; }
    else if (HEADINGS.has(n.tag)) out += blocks(n.children, n.tag, alignClass(n));
  }
  flush();
  return out;
}

/** Sanitise an HTML (or plain-text) string coming from the editor. Returns '' when there is no real content. */
function sanitize(input) {
  const s = typeof input === 'string' ? input.slice(0, 200000) : '';
  if (!s.trim()) return '';
  if (!/[<>]/.test(s)) return textToHtml(s); // plain text from an API client or a legacy article
  return blocks(parse(s));
}

/** Plain text → HTML (blank line = new paragraph, single newline = line break). Used for legacy articles. */
function textToHtml(text) {
  return String(text || '').split(/\n{2,}/).map((p) => p.trim()).filter(Boolean)
    .map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
}

module.exports = { sanitize, textToHtml };
