/* AICT-TL console translator (Tetum · Português · English · Bahasa Indonesia).
 *
 * The consoles are written with English strings. This script translates what is rendered, at run time:
 *   - every text node, plus the placeholder / title / aria-label / alt attributes, is looked up in a dictionary
 *     (/<app>/i18n/<lang>.json, keyed by the exact English text);
 *   - dictionary entries with {0} {1} … placeholders match dynamic strings ("Welcome back, {0}."), and the captured
 *     values are translated too when they are themselves known words (statuses, field labels in error messages);
 *   - a MutationObserver keeps newly rendered views translated; the original English is remembered, so switching
 *     language never re-translates a translation.
 * Anything without a dictionary entry simply stays English — nothing breaks.
 * No data is sent anywhere; the choice is kept in localStorage.
 */
(() => {
  'use strict';
  const me = document.currentScript;
  const BASE = (me && me.dataset.dict) || '/i18n/';
  const KEY = (me && me.dataset.key) || 'console-lang';
  const LANGS = [['tet', 'TET', 'Tetun'], ['pt', 'PT', 'Português'], ['en', 'EN', 'English'], ['id', 'ID', 'Bahasa Indonesia']];
  const LOCALES = { tet: 'pt-PT', pt: 'pt-PT', en: 'en-GB', id: 'id-ID' };
  const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'NOSCRIPT', 'SVG', 'CODE']);
  const ATTRS = ['placeholder', 'title', 'aria-label', 'alt'];

  let lang = 'tet';
  try { const s = localStorage.getItem(KEY); if (LANGS.some((l) => l[0] === s)) lang = s; } catch { /* storage blocked */ }

  let exact = new Map(), patterns = [];
  const hits = new Map();
  const norm = (s) => s.replace(/\s+/g, ' ').trim();
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  function compile(dict) {
    exact = new Map(); patterns = []; hits.clear();
    for (const [src, out] of Object.entries(dict)) {
      if (typeof out !== 'string' || !out) continue;
      if (/\{\d+\}/.test(src)) {
        const literal = src.replace(/\{\d+\}/g, '');
        if (!/\p{L}/u.test(literal) && literal.trim().length < 2) continue; // a bare "{0}" would match everything
        const re = new RegExp('^' + esc(src).replace(/\\\{\d+\\\}/g, '(.+?)') + '$', 's');
        patterns.push({ re, tpl: out, weight: literal.length });
      } else exact.set(src, out);
    }
    patterns.sort((a, b) => b.weight - a.weight); // the most specific pattern wins
  }

  /** → translated string, or null when unknown */
  function lookup(core, depth = 0) {
    const e = exact.get(core);
    if (e != null) return e;
    if (hits.has(core)) return hits.get(core);
    if (depth > 2 || !/\p{L}/u.test(core)) return null;
    for (const p of patterns) {
      const m = p.re.exec(core);
      if (!m) continue;
      const out = p.tpl.replace(/\{(\d+)\}/g, (_x, i) => { const a = m[Number(i) + 1]; if (a == null) return ''; const t = lookup(a, depth + 1); return t == null ? a : t; });
      if (hits.size > 4000) hits.clear();
      hits.set(core, out);
      return out;
    }
    if (hits.size > 4000) hits.clear();
    hits.set(core, null); // names, numbers and other data come back many times — remember that they are not UI text
    return null;
  }
  function translate(src) {
    const core = norm(src);
    if (!core) return src;
    const out = lookup(core);
    if (out == null) return src;
    return src.match(/^\s*/)[0] + out + src.match(/\s*$/)[0];
  }

  /* ---- applying to the DOM ---- */
  const textRec = new WeakMap();  // Text → { src, out }
  const attrRec = new WeakMap();  // Element → { [attr]: { src, out } }

  function doText(node) {
    const rec = textRec.get(node);
    const src = rec && node.nodeValue === rec.out ? rec.src : node.nodeValue;
    const out = lang === 'en' ? src : translate(src);
    if (out !== node.nodeValue) node.nodeValue = out;
    if (out !== src) textRec.set(node, { src, out }); else textRec.delete(node);
  }
  function doAttr(el, name) {
    const cur = el.getAttribute(name);
    if (cur == null) return;
    const recs = attrRec.get(el) || {};
    const rec = recs[name];
    const src = rec && cur === rec.out ? rec.src : cur;
    const out = lang === 'en' ? src : translate(src);
    if (out !== cur) el.setAttribute(name, out);
    if (out !== src) { recs[name] = { src, out }; attrRec.set(el, recs); } else if (rec) { delete recs[name]; }
  }
  const skipped = (el) => el.nodeType === 1 && (SKIP_TAGS.has(el.tagName.toUpperCase()) || el.getAttribute('translate') === 'no' || el.hasAttribute('data-no-i18n'));

  function walk(root) {
    if (root.nodeType === 3) { if (!root.parentElement || !inSkipped(root.parentElement)) doText(root); return; }
    if (root.nodeType !== 1 || skipped(root)) return;
    for (const a of ATTRS) if (root.hasAttribute(a)) doAttr(root, a);
    for (let n = root.firstChild; n; n = n.nextSibling) walk(n);
  }
  function inSkipped(el) { for (let e = el; e; e = e.parentElement) if (skipped(e)) return true; return false; }

  let observer = null;
  function observe() {
    observer?.observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  }
  function onMutations(list) {
    observer.disconnect(); // our own writes must not wake us up again
    try {
      for (const m of list) {
        if (m.type === 'childList') m.addedNodes.forEach((n) => { if (n.parentElement ? !inSkipped(n.parentElement) : true) walk(n); });
        else if (m.type === 'characterData') { if (m.target.parentElement && !inSkipped(m.target.parentElement)) doText(m.target); }
        else if (m.type === 'attributes' && !inSkipped(m.target)) doAttr(m.target, m.attributeName);
      }
    } finally { observe(); }
  }

  function applyAll() {
    observer?.disconnect();
    document.documentElement.lang = lang;
    walk(document.documentElement);
    observe();
    document.querySelectorAll('[data-lang-switch] button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lang === lang)));
  }

  async function load(l) {
    let dict = {};
    if (l !== 'en') {
      try {
        const r = await fetch(`${BASE}${l}.json`, { cache: 'no-cache' });
        if (r.ok) dict = await r.json();
      } catch { /* keep English */ }
    }
    if (l === lang) compile(dict); // a slower, superseded language request must not overwrite the current dictionary
  }

  async function setLang(l) {
    if (!LANGS.some((x) => x[0] === l)) return;
    lang = l;
    try { localStorage.setItem(KEY, l); } catch { /* ignore */ }
    await load(l);
    if (l !== lang) return; // superseded by a later click
    applyAll();
    document.dispatchEvent(new CustomEvent('i18n:change', { detail: { lang: l } }));
  }

  function mountSwitchers() {
    document.querySelectorAll('[data-lang-switch]:not([data-ready])').forEach((box) => {
      box.setAttribute('data-ready', '');
      box.setAttribute('role', 'group');
      box.setAttribute('translate', 'no');
      for (const [code, label, title] of LANGS) {
        const b = document.createElement('button');
        b.type = 'button'; b.dataset.lang = code; b.textContent = label; b.title = title; b.setAttribute('aria-label', title);
        b.setAttribute('aria-pressed', String(code === lang));
        b.addEventListener('click', () => setLang(code));
        box.append(b);
      }
    });
  }

  const ready = load(lang);
  const api = {
    get lang() { return lang; },
    get locale() { return LOCALES[lang]; },
    ready,
    setLang,
    /** developer aid: visible texts that have no dictionary entry (UI gaps, plus user data such as names) */
    misses() {
      const out = new Set();
      const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = w.nextNode(); n; n = w.nextNode()) {
        if (!n.parentElement || inSkipped(n.parentElement)) continue;
        const rec = textRec.get(n); const src = norm(rec ? rec.src : n.nodeValue);
        if (/\p{L}/u.test(src) && lookup(src) == null) out.add(src);
      }
      document.querySelectorAll('[placeholder],[title],[aria-label]').forEach((el) => { for (const a of ATTRS) { const v = el.getAttribute(a); if (v) { const r = (attrRec.get(el) || {})[a]; const src = norm(r ? r.src : v); if (/\p{L}/u.test(src) && lookup(src) == null) out.add(src); } } });
      return [...out];
    },
    /** translate a string imperatively (rarely needed; the DOM observer does the work) */
    t: (s) => (lang === 'en' ? s : translate(s)),
  };
  window.I18N = api;

  function start() {
    mountSwitchers();
    observer = new MutationObserver(onMutations);
    ready.then(() => applyAll());
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
