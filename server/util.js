'use strict';
const LANGS = ['tet', 'pt', 'en', 'id'];

class HttpError extends Error {
  /** `code` is a stable machine-readable reason the public site maps to a translated message. */
  constructor(status, message, code) { super(message); this.status = status; if (code) this.code = code; }
}
const bad = (msg, code) => new HttpError(400, msg, code);

/** Parse a stored JSON i18n string into an object (never throws). */
function parseI18n(s) {
  try { const o = JSON.parse(s); return o && typeof o === 'object' ? o : {}; } catch { return {}; }
}

/** Validate + normalise an i18n object coming from the client. At least one language must be filled. */
function cleanI18n(v, label, max = 2000, required = true) {
  const src = typeof v === 'string' ? parseI18n(v) : (v || {});
  const out = {};
  for (const l of LANGS) {
    const s = typeof src[l] === 'string' ? src[l].trim() : '';
    if (s.length > max) throw bad(`${label} (${l}) is too long (max ${max})`);
    out[l] = s;
  }
  if (required && !LANGS.some((l) => out[l])) throw bad(`${label} is required (at least one language)`);
  return JSON.stringify(out);
}

function str(v, label, { max = 255, required = false, min = 0 } = {}) {
  const s = typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim();
  if (required && !s) throw bad(`${label} is required`);
  if (s && s.length < min) throw bad(`${label} is too short`);
  if (s.length > max) throw bad(`${label} is too long (max ${max})`);
  return s;
}
function email(v, label = 'Email') {
  const s = str(v, label, { max: 190, required: true }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s)) throw bad(`${label} is not valid`);
  return s;
}
/** 'YYYY-MM-DDTHH:MM' (the value of <input type=datetime-local>) in Dili local time; real calendar dates only. */
function localDateTime(v, label, { required = true } = {}) {
  const s = str(v, label, { max: 16, required });
  if (!s) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(s);
  if (!m) throw bad(`${label} must look like 2026-12-31T18:30`);
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  const dt = new Date(Date.UTC(y, mo - 1, d, h, mi));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d || h > 23 || mi > 59) throw bad(`${label} is not a real date`);
  return s;
}
/** Timor-Leste has no daylight saving: local time = UTC + 9 all year. */
const DILI_OFFSET_H = 9;
const diliNow = () => new Date(Date.now() + DILI_OFFSET_H * 3600e3).toISOString().slice(0, 16);

function int(v, def = 0) { const n = parseInt(v, 10); return Number.isFinite(n) ? n : def; }
function bool(v) { return v === true || v === 1 || v === '1' || v === 'true' ? 1 : 0; }

/** Only allow our own upload paths or http(s) URLs for media/links (blocks javascript: URLs etc.). */
function mediaPath(v, label = 'Image') {
  const s = str(v, label, { max: 300 });
  if (!s) return '';
  if (/^\/uploads\/[\w.-]+$/.test(s)) return s;
  if (/^https:\/\/[^\s"'<>]+$/i.test(s)) return s;
  throw bad(`${label} must be an uploaded file or https URL`);
}
function url(v, label = 'URL') {
  const s = str(v, label, { max: 300 });
  if (!s) return '';
  if (!/^https?:\/\/[^\s"'<>]+$/i.test(s)) throw bad(`${label} must start with http:// or https://`);
  return s;
}
function slugify(s) {
  return String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'post';
}

/** Wrap async route handlers and turn thrown HttpErrors / SQLite constraint errors into JSON responses. */
const wrap = (fn) => (req, res, next) => {
  try { const r = fn(req, res, next); if (r && typeof r.catch === 'function') r.catch(next); } catch (e) { next(e); }
};

module.exports = { LANGS, HttpError, bad, parseI18n, cleanI18n, str, email, localDateTime, diliNow, DILI_OFFSET_H, int, bool, mediaPath, url, slugify, wrap };
