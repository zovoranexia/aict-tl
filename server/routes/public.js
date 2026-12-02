'use strict';
const express = require('express');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const rateLimit = require('express-rate-limit');
const { db, PRIVACY_VERSION } = require('../db');
const { parseI18n, str, email, wrap, bad, HttpError, LANGS, diliNow, DILI_OFFSET_H } = require('../util');
const { sendEventConfirmation } = require('../mails');
const { configured: mailConfigured } = require('../mailer');

const router = express.Router();
const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(__dirname, '..', '..', 'uploads');
const DOC_DIR = path.join(UPLOAD_DIR, 'docs');

const formLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, limit: 8, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Too many submissions. Please try again later.', code: 'RATE' },
});
// generous on purpose: mobile carriers share one IP between many people (CGNAT); bots still hit the ceiling quickly
const registerLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, limit: Number(process.env.REGISTER_RATE_LIMIT) || 30, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Too many attempts. Please try again later.', code: 'RATE' },
});

const withI18n = (row, fields) => {
  const o = { ...row };
  for (const f of fields) o[f] = parseI18n(row[f]);
  return o;
};
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const requireConsent = (v) => { if (v !== true) throw bad('Please accept the privacy policy to continue', 'CONSENT_REQUIRED'); };

/* ---------------- events ---------------- */
const endOf = (e) => e.ends_at || `${e.starts_at.slice(0, 10)}T23:59`;
const confirmedCount = (id) => db.prepare("SELECT COUNT(*) c FROM event_registrations WHERE event_id=? AND status='confirmed'").get(id).c;

/** open | full | closed — the single source of truth used by both the listing and the register endpoint. */
function registrationState(e, now = diliNow()) {
  if (!e.registration_open || e.starts_at <= now) return 'closed';
  if (e.capacity > 0 && confirmedCount(e.id) >= e.capacity) return 'full';
  return 'open';
}
function publicEvent(e, now) {
  const o = withI18n(e, ['title', 'summary', 'details']);
  const reg = registrationState(e, now);
  return {
    id: o.id, slug: o.slug, title: o.title, summary: o.summary, details: o.details, location: o.location,
    starts_at: o.starts_at, ends_at: o.ends_at, image: o.image, past: endOf(e) < now,
    registration: reg, spots_left: e.capacity > 0 ? Math.max(0, e.capacity - confirmedCount(e.id)) : null,
  };
}
function listEvents() {
  const now = diliNow();
  const rows = db.prepare("SELECT * FROM events WHERE status='published' ORDER BY starts_at").all();
  const upcoming = rows.filter((e) => endOf(e) >= now).slice(0, 24);
  const past = rows.filter((e) => endOf(e) < now).slice(-6).reverse();
  return [...upcoming, ...past].map((e) => publicEvent(e, now));
}

/* ---------------- documents ---------------- */
const MIME = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};
function listDocuments() {
  return db.prepare("SELECT id,title,description,category,ext,size,updated_at FROM documents WHERE status='published' ORDER BY sort_order, id").all()
    .map((r) => ({ ...withI18n(r, ['title', 'description']), url: `/api/public/documents/${r.id}/file` }));
}

/** Everything the landing page needs in one request. */
router.get('/content', wrap((_req, res) => {
  const settings = {};
  for (const r of db.prepare('SELECT key,value FROM settings').all()) settings[r.key] = r.value;
  settings.address = parseI18n(settings.address);

  const news = db.prepare(`SELECT n.id,n.slug,n.title,n.excerpt,n.image,n.published_at,c.name AS category FROM news n
                           LEFT JOIN news_categories c ON c.id=n.category_id
                           WHERE n.status='published' AND COALESCE(n.published_at,'') <= datetime('now')
                           ORDER BY n.published_at DESC, n.id DESC LIMIT 9`).all()
    .map((r) => withI18n(r, ['title', 'excerpt', 'category']));
  const programs = db.prepare('SELECT id,title,description,icon,image FROM programs WHERE active=1 ORDER BY sort_order,id').all()
    .map((r) => withI18n(r, ['title', 'description']));
  const team = db.prepare('SELECT id,name,position,organ,photo FROM team WHERE active=1 ORDER BY sort_order,id').all()
    .map((r) => withI18n(r, ['position']));
  const partners = db.prepare('SELECT id,name,url,logo FROM partners WHERE active=1 ORDER BY sort_order,id').all();

  // short cache is fine for the rest, but "spots left" must not lag far behind
  res.set('Cache-Control', 'public, max-age=20');
  res.json({ settings, news, programs, team, partners, events: listEvents(), documents: listDocuments(), privacyVersion: PRIVACY_VERSION });
}));

router.get('/news/:slug', wrap((req, res) => {
  const r = db.prepare(`SELECT n.id,n.slug,n.title,n.excerpt,n.body,n.body_format,n.image,n.published_at,c.name AS category FROM news n
                        LEFT JOIN news_categories c ON c.id=n.category_id
                        WHERE n.slug=? AND n.status='published' AND COALESCE(n.published_at,'') <= datetime('now')`).get(req.params.slug);
  if (!r) return res.status(404).json({ error: 'Not found' });
  res.json(withI18n(r, ['title', 'excerpt', 'body', 'category']));
}));

router.get('/events/:slug', wrap((req, res) => {
  const e = db.prepare("SELECT * FROM events WHERE slug=? AND status='published'").get(req.params.slug);
  if (!e) throw new HttpError(404, 'Not found');
  res.json(publicEvent(e, diliNow()));
}));

/* ---- calendar file (.ics) ---- */
const icsEsc = (s) => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r\n|\r|\n/g, '\\n');
const fold = (line) => { const out = []; let b = Buffer.from(line); while (b.length > 74) { let n = 74; while ((b[n] & 0xc0) === 0x80) n--; out.push(b.subarray(0, n).toString()); b = Buffer.concat([Buffer.from(' '), b.subarray(n)]); } out.push(b.toString()); return out.join('\r\n'); };
const toUtc = (local) => { // Dili local → UTC basic format
  const [d, t] = local.split('T'); const [y, mo, da] = d.split('-').map(Number); const [h, mi] = t.split(':').map(Number);
  return new Date(Date.UTC(y, mo - 1, da, h - DILI_OFFSET_H, mi)).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
};
router.get('/events/:slug/ics', wrap((req, res) => {
  const e = db.prepare("SELECT * FROM events WHERE slug=? AND status='published'").get(req.params.slug);
  if (!e) throw new HttpError(404, 'Not found');
  const lang = LANGS.includes(req.query.lang) ? req.query.lang : 'tet';
  const pick = (f) => { const o = parseI18n(e[f]); return o[lang] || o.tet || o.pt || o.en || o.id || ''; };
  // no end time given → assume two hours (local wall-clock arithmetic, done in UTC so the machine's time zone is irrelevant)
  const [y, mo, d, h, mi] = e.starts_at.split(/[-T:]/).map(Number);
  const endLocal = e.ends_at || new Date(Date.UTC(y, mo - 1, d, h + 2, mi)).toISOString().slice(0, 16);
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//AICT-TL//Website//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'BEGIN:VEVENT',
    `UID:event-${e.id}@aict-tl`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')}`,
    `DTSTART:${toUtc(e.starts_at)}`, `DTEND:${toUtc(endLocal)}`, `SUMMARY:${icsEsc(pick('title'))}`,
    ...(pick('summary') ? [`DESCRIPTION:${icsEsc(pick('summary'))}`] : []), ...(e.location ? [`LOCATION:${icsEsc(e.location)}`] : []),
    'END:VEVENT', 'END:VCALENDAR'];
  res.set({ 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': `attachment; filename="aict-tl-${e.slug.replace(/[^\w-]/g, '')}.ics"` });
  res.send(lines.map(fold).join('\r\n') + '\r\n');
}));

/* ---- registration ---- */
/** Base of the links we e-mail. The Host header is attacker-controlled, so in production it is only a last resort
 *  (PUBLIC_URL, then the "website" setting, come first) — otherwise a forged Host would poison the cancel link. */
function publicBase(req) {
  let base = process.env.PUBLIC_URL;
  if (!base && process.env.NODE_ENV === 'production') {
    const w = db.prepare("SELECT value FROM settings WHERE key='website'").get()?.value;
    if (/^https?:\/\//i.test(w || '')) base = w;
  }
  return (base || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
}

router.post('/events/:slug/register', registerLimiter, wrap(async (req, res) => {
  if (req.body.website) return res.status(201).json({ ok: true, emailed: mailConfigured() }); // honeypot — pretend success
  const e = db.prepare("SELECT * FROM events WHERE slug=? AND status='published'").get(req.params.slug);
  if (!e) throw new HttpError(404, 'Not found');
  requireConsent(req.body.consent);
  const lang = LANGS.includes(req.body.lang) ? req.body.lang : 'tet';
  const row = {
    name: str(req.body.name, 'Name', { required: true, max: 120 }),
    email: email(req.body.email),
    phone: str(req.body.phone, 'Phone', { max: 40 }),
    organization: str(req.body.organization, 'Organization', { max: 160 }),
  };
  const state = registrationState(e);
  if (state === 'closed') throw new HttpError(409, 'Registration for this event is closed', 'CLOSED');

  const existing = db.prepare('SELECT * FROM event_registrations WHERE event_id=? AND email=?').get(e.id, row.email);
  // already registered: answer exactly like a new registration (no way to probe who is registered) and send nothing again
  if (existing?.status === 'confirmed') return res.status(201).json({ ok: true, emailed: mailConfigured() });
  if (state === 'full') throw new HttpError(409, 'This event is full', 'FULL');

  const token = crypto.randomBytes(24).toString('base64url');
  if (existing) { // re-registering after a cancellation
    db.prepare("UPDATE event_registrations SET name=?,phone=?,organization=?,lang=?,consent_version=?,cancel_hash=?,status='confirmed',emailed=0,created_at=datetime('now') WHERE id=?")
      .run(row.name, row.phone, row.organization, lang, PRIVACY_VERSION, sha256(token), existing.id);
  } else {
    db.prepare('INSERT INTO event_registrations(event_id,name,email,phone,organization,lang,consent_version,cancel_hash) VALUES(?,?,?,?,?,?,?,?)')
      .run(e.id, row.name, row.email, row.phone, row.organization, lang, PRIVACY_VERSION, sha256(token));
  }

  const t = parseI18n(e.title);
  const when = e.starts_at.replace('T', ' ');
  // The e-mail is sent in the background and the answer never depends on it: a new and an already-registered address
  // get the same response in the same time, so the form cannot be used to find out who is registered.
  sendEventConfirmation({
    to: row.email, name: row.name, lang, eventTitle: t[lang] || t.tet || t.pt || t.en || t.id || '', when, where: e.location,
    cancelUrl: `${publicBase(req)}/#cancel/${token}`,
  }).then((sent) => {
    if (sent.ok) db.prepare('UPDATE event_registrations SET emailed=1 WHERE event_id=? AND email=?').run(e.id, row.email);
    else if (process.env.NODE_ENV !== 'production') console.log(`[mail] confirmation not sent to ${row.email}: ${sent.error}`);
  }).catch(() => {});
  res.status(201).json({ ok: true, emailed: mailConfigured() });
}));

router.post('/registrations/cancel', registerLimiter, wrap((req, res) => {
  const token = str(req.body.token, 'Token', { required: true, max: 100 });
  const r = db.prepare("SELECT r.id, e.title FROM event_registrations r JOIN events e ON e.id=r.event_id WHERE r.cancel_hash=? AND r.status='confirmed'").get(sha256(token));
  if (!r) throw new HttpError(404, 'This cancellation link is not valid any more', 'NOT_FOUND');
  db.prepare("UPDATE event_registrations SET status='cancelled' WHERE id=?").run(r.id);
  res.json({ ok: true, title: parseI18n(r.title) });
}));

/* ---- documents ---- */
router.get('/documents/:id/file', wrap((req, res, next) => {
  const d = db.prepare("SELECT * FROM documents WHERE id=? AND status='published'").get(Number(req.params.id) || 0);
  const file = d && path.join(DOC_DIR, path.basename(d.stored_name));
  if (!d || !MIME[d.ext] || !fs.existsSync(file)) throw new HttpError(404, 'Not found');
  const stream = fs.createReadStream(file);
  // an unhandled stream error (file removed meanwhile) would crash the whole process
  stream.once('error', () => (res.headersSent ? res.destroy() : next(new HttpError(404, 'Not found'))));
  res.once('close', () => stream.destroy());
  stream.once('open', () => {
    db.prepare('UPDATE documents SET downloads=downloads+1 WHERE id=?').run(d.id);
    const safe = d.filename.replace(/[^\w.\- ()]/g, '_');
    res.set({
      'Content-Type': MIME[d.ext], 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store',
      'Content-Disposition': `attachment; filename="${safe}"; filename*=UTF-8''${encodeURIComponent(d.filename)}`,
    });
    stream.pipe(res);
  });
}));

/* ---- forms ---- */
router.post('/contact', formLimiter, wrap((req, res) => {
  if (req.body.website) return res.json({ ok: true }); // honeypot — silently drop bots
  requireConsent(req.body.consent);
  const lang = LANGS.includes(req.body.lang) ? req.body.lang : 'tet';
  const row = {
    name: str(req.body.name, 'Name', { required: true, max: 120 }),
    email: email(req.body.email),
    subject: str(req.body.subject, 'Subject', { max: 160 }),
    message: str(req.body.message, 'Message', { required: true, min: 5, max: 4000 }),
  };
  db.prepare('INSERT INTO messages(name,email,subject,message,lang,consent_version) VALUES(?,?,?,?,?,?)')
    .run(row.name, row.email, row.subject, row.message, lang, PRIVACY_VERSION);
  res.status(201).json({ ok: true });
}));

router.post('/membership', formLimiter, wrap((req, res) => {
  if (req.body.website) return res.json({ ok: true });
  requireConsent(req.body.consent);
  const lang = LANGS.includes(req.body.lang) ? req.body.lang : 'tet';
  const category = ['efetivo', 'honorario'].includes(req.body.category) ? req.body.category : 'efetivo';
  const row = {
    name: str(req.body.name, 'Name', { required: true, max: 120 }),
    email: email(req.body.email),
    phone: str(req.body.phone, 'Phone', { max: 40 }),
    organization: str(req.body.organization, 'Organization', { max: 160 }),
    motivation: str(req.body.motivation, 'Motivation', { required: true, min: 10, max: 4000 }),
  };
  if (db.prepare("SELECT 1 FROM applications WHERE email=? AND status='pending'").get(row.email)) {
    throw bad('An application with this email is already pending.');
  }
  db.prepare('INSERT INTO applications(name,email,phone,organization,category,motivation,lang,consent_version) VALUES(?,?,?,?,?,?,?,?)')
    .run(row.name, row.email, row.phone, row.organization, category, row.motivation, lang, PRIVACY_VERSION);
  res.status(201).json({ ok: true });
}));

module.exports = router;
module.exports.publicBase = publicBase;
