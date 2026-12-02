'use strict';
const express = require('express');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const { db, audit, tx, ALL } = require('../db');
const { can, requireAuth } = require('../auth');
const U = require('../util');
const RT = require('../richtext');
const { wrap, bad, HttpError } = U;

const router = express.Router();
router.use(requireAuth);

const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(__dirname, '..', '..', 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

/* ------------------------------------------------------------------ */
/* Generic CRUD factory for content tables                             */
/* ------------------------------------------------------------------ */
function crud(route, table, { i18nFields = [], order, parse, perm = route, extraRead, publishGuard }) {
  const format = (r) => { const o = { ...r }; for (const f of i18nFields) o[f] = U.parseI18n(r[f]); return extraRead ? extraRead(o) : o; };
  const r = express.Router();

  r.get('/', can(`${perm}.read`), wrap((_req, res) => {
    res.json(db.prepare(`SELECT * FROM ${table} ORDER BY ${order}`).all().map(format));
  }));

  r.post('/', can(`${perm}.write`), wrap((req, res) => {
    const data = parse(req.body, null, req);
    if (publishGuard) publishGuard(data, null, req);
    const cols = Object.keys(data);
    const info = db.prepare(`INSERT INTO ${table}(${cols.join(',')}) VALUES(${cols.map(() => '?').join(',')})`).run(...Object.values(data));
    audit(req, `${route}.create`, route, info.lastInsertRowid);
    res.status(201).json(format(db.prepare(`SELECT * FROM ${table} WHERE id=?`).get(info.lastInsertRowid)));
  }));

  r.put('/:id', can(`${perm}.write`), wrap((req, res) => {
    const id = U.int(req.params.id);
    const cur = db.prepare(`SELECT * FROM ${table} WHERE id=?`).get(id);
    if (!cur) throw new HttpError(404, 'Not found');
    const data = parse(req.body, cur, req);
    if (publishGuard) publishGuard(data, cur, req);
    const cols = Object.keys(data);
    db.prepare(`UPDATE ${table} SET ${cols.map((c) => c + '=?').join(',')} WHERE id=?`).run(...Object.values(data), id);
    audit(req, `${route}.update`, route, id);
    res.json(format(db.prepare(`SELECT * FROM ${table} WHERE id=?`).get(id)));
  }));

  r.delete('/:id', can(`${perm}.delete`), wrap((req, res) => {
    const id = U.int(req.params.id);
    const info = db.prepare(`DELETE FROM ${table} WHERE id=?`).run(id);
    if (!info.changes) throw new HttpError(404, 'Not found');
    audit(req, `${route}.delete`, route, id);
    res.json({ ok: true });
  }));
  router.use('/' + route, r);
}

/* ---- News categories (managed with the news permissions) ---- */
crud('news-categories', 'news_categories', {
  perm: 'news',
  i18nFields: ['name'],
  order: 'sort_order, id',
  parse(b, cur) {
    const name = U.cleanI18n(b.name, 'Name', 80);
    let slug = cur?.slug;
    if (!slug) {
      const t = U.parseI18n(name);
      const base = U.slugify(t.en || t.tet || t.pt || t.id) || 'category';
      slug = base;
      for (let i = 2; db.prepare('SELECT 1 FROM news_categories WHERE slug=?').get(slug); i++) slug = `${base}-${i}`;
    }
    return { slug, name, sort_order: U.int(b.sort_order) };
  },
});
function categoryId(v) {
  if (v === '' || v == null) return null;
  const id = U.int(v);
  if (!db.prepare('SELECT 1 FROM news_categories WHERE id=?').get(id)) throw bad('Category not found');
  return id;
}

/* ---- News ---- */
function sanitizeI18n(v) {
  const src = typeof v === 'string' ? U.parseI18n(v) : (v || {});
  return Object.fromEntries(U.LANGS.map((l) => [l, RT.sanitize(src[l])]));
}
crud('news', 'news', {
  i18nFields: ['title', 'excerpt', 'body'],
  extraRead(o) { // the category's name travels with the article so the list can show it
    const c = o.category_id ? db.prepare('SELECT name FROM news_categories WHERE id=?').get(o.category_id) : null;
    o.category = c ? U.parseI18n(c.name) : null;
    return o;
  },
  order: 'COALESCE(published_at, created_at) DESC, id DESC',
  parse(b, cur, req) {
    const title = U.cleanI18n(b.title, 'Title', 200);
    const t = U.parseI18n(title);
    const status = b.status === 'published' ? 'published' : 'draft';
    let slug = cur?.slug;
    if (!slug) {
      const base = U.slugify(t.tet || t.pt || t.en || t.id);
      slug = base;
      for (let i = 2; db.prepare('SELECT 1 FROM news WHERE slug=?').get(slug); i++) slug = `${base}-${i}`;
    }
    const d = {
      slug, title,
      excerpt: U.cleanI18n(b.excerpt, 'Excerpt', 400, false),
      // the editor sends HTML; it is rebuilt through the allow-list sanitiser before it is stored
      body: U.cleanI18n(sanitizeI18n(b.body), 'Body', 60000),
      body_format: 'html',
      category_id: categoryId(b.category_id),
      image: U.mediaPath(b.image),
      status,
    };
    // Publish date (UTC). A date in the future schedules the article: it goes live by itself when that time comes.
    // A draft may carry a planned date. Without a date, publishing means "now" (an already-live article keeps its date).
    const stamp = (dt) => dt.toISOString().slice(0, 19).replace('T', ' ');
    let chosen = null;
    if (typeof b.published_at === 'string' && b.published_at.trim()) {
      const dt = new Date(b.published_at);
      if (Number.isNaN(dt.getTime()) || dt.getUTCFullYear() < 2000 || dt.getUTCFullYear() > 2100) throw bad('Publish date is not valid');
      chosen = stamp(dt);
    }
    if (status === 'published') d.published_at = chosen || (cur?.status === 'published' ? cur.published_at : null) || stamp(new Date());
    else d.published_at = chosen;
    d.updated_at = stamp(new Date());
    if (!cur) d.author_id = req.user.id;
    return d;
  },
  // only users with news.publish may publish/unpublish — or edit an article that is already live (that would bypass review)
  publishGuard(data, cur, req) {
    const was = cur?.status || 'draft';
    if ((data.status !== was || was === 'published') && !req.user.permissions.includes('news.publish')) {
      throw new HttpError(403, 'Forbidden: missing permission news.publish');
    }
  },
});

/* ---- Programs ---- */
const ICONS = ['school', 'flask', 'scale', 'handshake', 'spark', 'globe', 'shield', 'code', 'users', 'wifi'];
crud('programs', 'programs', {
  i18nFields: ['title', 'description'],
  order: 'sort_order, id',
  parse(b) {
    return {
      title: U.cleanI18n(b.title, 'Title', 160),
      description: U.cleanI18n(b.description, 'Description', 600),
      icon: ICONS.includes(b.icon) ? b.icon : 'spark',
      image: U.mediaPath(b.image),
      sort_order: U.int(b.sort_order),
      active: U.bool(b.active),
    };
  },
});

/* ---- Team / organs ---- */
crud('team', 'team', {
  i18nFields: ['position'],
  order: "CASE organ WHEN 'direcao' THEN 1 WHEN 'fiscal' THEN 2 ELSE 3 END, sort_order, id",
  parse(b) {
    const organ = ['assembleia', 'direcao', 'fiscal'].includes(b.organ) ? b.organ : 'direcao';
    return {
      name: U.str(b.name, 'Name', { required: true, max: 120 }),
      position: U.cleanI18n(b.position, 'Position', 120),
      organ, photo: U.mediaPath(b.photo, 'Photo'),
      sort_order: U.int(b.sort_order), active: U.bool(b.active),
    };
  },
});

/* ---- Partners ---- */
crud('partners', 'partners', {
  order: 'sort_order, id',
  parse(b) {
    return {
      name: U.str(b.name, 'Name', { required: true, max: 120 }),
      url: U.url(b.url, 'Website'), logo: U.mediaPath(b.logo, 'Logo'),
      sort_order: U.int(b.sort_order), active: U.bool(b.active),
    };
  },
});

/* ---- Agenda (events) + registrations ---- */
crud('events', 'events', {
  i18nFields: ['title', 'summary', 'details'],
  order: 'starts_at DESC, id DESC',
  extraRead: (o) => ({ ...o, registered: db.prepare("SELECT COUNT(*) c FROM event_registrations WHERE event_id=? AND status='confirmed'").get(o.id).c }),
  parse(b, cur) {
    const title = U.cleanI18n(b.title, 'Title', 200);
    const t = U.parseI18n(title);
    let slug = cur?.slug;
    if (!slug) {
      const base = U.slugify(t.tet || t.pt || t.en || t.id);
      slug = base;
      for (let i = 2; db.prepare('SELECT 1 FROM events WHERE slug=?').get(slug); i++) slug = `${base}-${i}`;
    }
    const starts_at = U.localDateTime(b.starts_at, 'Start');
    const ends_at = U.localDateTime(b.ends_at, 'End', { required: false });
    if (ends_at && ends_at < starts_at) throw bad('The end must be after the start');
    const capacity = U.int(b.capacity, 0);
    if (capacity < 0 || capacity > 100000) throw bad('Capacity must be between 0 (unlimited) and 100000');
    return {
      slug, title,
      summary: U.cleanI18n(b.summary, 'Summary', 300, false),
      details: U.cleanI18n(b.details, 'Details', 10000, false),
      location: U.str(b.location, 'Venue', { max: 200 }),
      starts_at, ends_at, image: U.mediaPath(b.image),
      registration_open: U.bool(b.registration_open), capacity,
      status: b.status === 'published' ? 'published' : 'draft',
      updated_at: new Date().toISOString().slice(0, 19).replace('T', ' '),
    };
  },
});

const csvCell = (v) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const regRows = (eventId) => db.prepare('SELECT id,name,email,phone,organization,lang,status,emailed,consent_version,created_at FROM event_registrations WHERE event_id=? ORDER BY id').all(eventId);

router.get('/events/:id/registrations', can('registrations.read'), wrap((req, res) => {
  const ev = db.prepare('SELECT id,title,capacity FROM events WHERE id=?').get(U.int(req.params.id));
  if (!ev) throw new HttpError(404, 'Not found');
  res.json({ event: { id: ev.id, title: U.parseI18n(ev.title), capacity: ev.capacity }, rows: regRows(ev.id) });
}));
router.get('/events/:id/registrations.csv', can('registrations.manage'), wrap((req, res) => {
  const ev = db.prepare('SELECT id,slug FROM events WHERE id=?').get(U.int(req.params.id));
  if (!ev) throw new HttpError(404, 'Not found');
  const head = ['Name', 'Email', 'Phone', 'Organization', 'Language', 'Status', 'Registered (UTC)'];
  const lines = [head, ...regRows(ev.id).map((r) => [r.name, r.email, r.phone, r.organization, r.lang, r.status, r.created_at])].map((r) => r.map(csvCell).join(','));
  audit(req, 'registrations.export', 'events', ev.id);
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="registrations-${ev.slug.replace(/[^\w-]/g, '')}.csv"` });
  res.send('\ufeff' + lines.join('\r\n') + '\r\n');
}));
router.patch('/registrations/:id', can('registrations.manage'), wrap((req, res) => {
  if (req.body.status !== 'cancelled') throw bad('Only cancelling is supported');
  const info = db.prepare("UPDATE event_registrations SET status='cancelled' WHERE id=?").run(U.int(req.params.id));
  if (!info.changes) throw new HttpError(404, 'Not found');
  audit(req, 'registrations.cancel', 'registrations', req.params.id);
  res.json({ ok: true });
}));
router.delete('/registrations/:id', can('registrations.manage'), wrap((req, res) => {
  const info = db.prepare('DELETE FROM event_registrations WHERE id=?').run(U.int(req.params.id));
  if (!info.changes) throw new HttpError(404, 'Not found');
  audit(req, 'registrations.delete', 'registrations', req.params.id);
  res.json({ ok: true });
}));

/* ---- Official documents (PDF / Word / Excel; never served statically) ---- */
const DOC_DIR = path.join(UPLOAD_DIR, 'docs');
fs.mkdirSync(DOC_DIR, { recursive: true });
const DOC_MAX = 15 * 1024 * 1024;
const docUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: DOC_MAX, files: 1, fields: 4 } }).single('file');
const runDocUpload = (req, res, next) => docUpload(req, res, (err) => (err?.code === 'LIMIT_FILE_SIZE' ? next(new HttpError(413, 'File too large (max 15 MB)')) : next(err)));
const DOC_SIGS = [
  { ext: 'pdf', test: (b) => b.length > 5 && b.subarray(0, 5).toString('latin1') === '%PDF-' },
  { ext: 'docx', test: (b) => b.length > 4 && b.readUInt32LE(0) === 0x04034b50 && b.includes('word/') },
  { ext: 'xlsx', test: (b) => b.length > 4 && b.readUInt32LE(0) === 0x04034b50 && b.includes('xl/') },
];
const DOC_CATEGORIES = ['statute', 'regulation', 'report', 'form', 'other'];
const docFormat = (r) => ({ ...r, title: U.parseI18n(r.title), description: U.parseI18n(r.description) });
function parseDoc(req, cur) {
  let b;
  try { b = JSON.parse(req.body?.data || '{}'); } catch { throw bad('Invalid form data'); }
  const d = {
    title: U.cleanI18n(b.title, 'Title', 200),
    description: U.cleanI18n(b.description, 'Description', 500, false),
    category: DOC_CATEGORIES.includes(b.category) ? b.category : 'other',
    status: b.status === 'published' ? 'published' : 'draft',
    sort_order: U.int(b.sort_order),
    updated_at: new Date().toISOString().slice(0, 19).replace('T', ' '),
  };
  const f = req.file;
  if (!f && !cur) throw bad('Choose a PDF, Word or Excel file to upload');
  if (f) {
    const sig = DOC_SIGS.find((x) => x.test(f.buffer));
    if (!sig) throw bad('Only PDF, Word (.docx) or Excel (.xlsx) files are allowed');
    const original = Buffer.from(f.originalname || 'document', 'latin1').toString('utf8'); // multer hands over latin1
    const base = path.basename(original, path.extname(original)).replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, '').trim().slice(0, 100) || 'document';
    d.stored_name = `${Date.now().toString(36)}-${crypto.randomBytes(8).toString('hex')}.${sig.ext}`;
    d.filename = `${base}.${sig.ext}`; d.ext = sig.ext; d.size = f.buffer.length;
  }
  return d;
}
router.get('/documents', can('documents.read'), wrap((_req, res) => {
  res.json(db.prepare('SELECT id,title,description,category,filename,ext,size,status,sort_order,downloads,created_at,updated_at FROM documents ORDER BY sort_order,id').all().map(docFormat));
}));
router.post('/documents', can('documents.write'), runDocUpload, wrap((req, res) => {
  const d = parseDoc(req, null);
  fs.writeFileSync(path.join(DOC_DIR, d.stored_name), req.file.buffer);
  const cols = Object.keys(d);
  const info = db.prepare(`INSERT INTO documents(${cols.join(',')}) VALUES(${cols.map(() => '?').join(',')})`).run(...Object.values(d));
  audit(req, 'documents.create', 'documents', info.lastInsertRowid, d.filename);
  res.status(201).json({ id: Number(info.lastInsertRowid) });
}));
router.put('/documents/:id', can('documents.write'), runDocUpload, wrap((req, res) => {
  const id = U.int(req.params.id);
  const cur = db.prepare('SELECT * FROM documents WHERE id=?').get(id);
  if (!cur) throw new HttpError(404, 'Not found');
  const d = parseDoc(req, cur);
  if (req.file) fs.writeFileSync(path.join(DOC_DIR, d.stored_name), req.file.buffer);
  const cols = Object.keys(d);
  db.prepare(`UPDATE documents SET ${cols.map((c) => c + '=?').join(',')} WHERE id=?`).run(...Object.values(d), id);
  if (req.file) fs.rmSync(path.join(DOC_DIR, path.basename(cur.stored_name)), { force: true });
  audit(req, 'documents.update', 'documents', id, d.filename || cur.filename);
  res.json({ ok: true });
}));
router.delete('/documents/:id', can('documents.delete'), wrap((req, res) => {
  const id = U.int(req.params.id);
  const cur = db.prepare('SELECT stored_name FROM documents WHERE id=?').get(id);
  if (!cur) throw new HttpError(404, 'Not found');
  db.prepare('DELETE FROM documents WHERE id=?').run(id);
  fs.rmSync(path.join(DOC_DIR, path.basename(cur.stored_name)), { force: true });
  audit(req, 'documents.delete', 'documents', id);
  res.json({ ok: true });
}));

/* ------------------------------------------------------------------ */
/* Messages                                                            */
/* ------------------------------------------------------------------ */
router.get('/messages', can('messages.read'), wrap((_req, res) => {
  res.json(db.prepare('SELECT * FROM messages ORDER BY id DESC LIMIT 500').all());
}));
router.patch('/messages/:id', can('messages.manage'), wrap((req, res) => {
  db.prepare('UPDATE messages SET is_read=? WHERE id=?').run(U.bool(req.body.is_read), U.int(req.params.id));
  res.json({ ok: true });
}));
router.delete('/messages/:id', can('messages.manage'), wrap((req, res) => {
  db.prepare('DELETE FROM messages WHERE id=?').run(U.int(req.params.id));
  audit(req, 'messages.delete', 'messages', req.params.id);
  res.json({ ok: true });
}));

/* ------------------------------------------------------------------ */
/* Membership applications                                             */
/* ------------------------------------------------------------------ */
router.get('/applications', can('applications.read'), wrap((_req, res) => {
  res.json(db.prepare(`SELECT a.*, u.name AS reviewer FROM applications a LEFT JOIN users u ON u.id=a.reviewed_by
                       ORDER BY (a.status='pending') DESC, a.id DESC LIMIT 500`).all());
}));
router.patch('/applications/:id', can('applications.review'), wrap((req, res) => {
  const status = ['pending', 'approved', 'rejected'].includes(req.body.status) ? req.body.status : null;
  if (!status) throw bad('Invalid status');
  const info = db.prepare('UPDATE applications SET status=?, note=?, reviewed_by=? WHERE id=?')
    .run(status, U.str(req.body.note, 'Note', { max: 500 }), req.user.id, U.int(req.params.id));
  if (!info.changes) throw new HttpError(404, 'Not found');
  audit(req, 'applications.review', 'applications', req.params.id, status);
  res.json({ ok: true });
}));
router.delete('/applications/:id', can('applications.delete'), wrap((req, res) => {
  db.prepare('DELETE FROM applications WHERE id=?').run(U.int(req.params.id));
  audit(req, 'applications.delete', 'applications', req.params.id);
  res.json({ ok: true });
}));

/* ------------------------------------------------------------------ */
/* Settings                                                            */
/* ------------------------------------------------------------------ */
const SETTING_KEYS = ['address', 'phones', 'email', 'website', 'portal_url', 'facebook', 'instagram', 'linkedin', 'youtube'];
router.get('/settings', can('settings.read'), wrap((_req, res) => {
  const o = {};
  for (const r of db.prepare('SELECT key,value FROM settings').all()) o[r.key] = r.value;
  o.address = U.parseI18n(o.address);
  res.json(o);
}));
router.put('/settings', can('settings.write'), wrap((req, res) => {
  const b = req.body || {};
  const v = {
    address: U.cleanI18n(b.address, 'Address', 300, false),
    phones: U.str(b.phones, 'Phones', { max: 200 }),
    email: b.email ? U.email(b.email) : '',
    website: U.url(b.website, 'Website'),
    portal_url: U.url(b.portal_url, 'Member portal URL'),
    facebook: U.url(b.facebook, 'Facebook'), instagram: U.url(b.instagram, 'Instagram'),
    linkedin: U.url(b.linkedin, 'LinkedIn'), youtube: U.url(b.youtube, 'YouTube'),
  };
  tx(() => {
    const st = db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
    for (const k of SETTING_KEYS) st.run(k, v[k]);
  });
  audit(req, 'settings.update', 'settings');
  res.json({ ok: true });
}));

/* ------------------------------------------------------------------ */
/* Access control: users, roles, permissions                           */
/* ------------------------------------------------------------------ */
const isSuper = (req) => req.user.role_key === 'super_admin';
const rolePerms = (roleId) => db.prepare('SELECT permission FROM role_permissions WHERE role_id=?').all(roleId).map((r) => r.permission);

/** A manager may only hand out roles whose permissions are a subset of their own (super_admin: anything). */
function assertCanAssignRole(req, roleId) {
  const role = db.prepare('SELECT * FROM roles WHERE id=?').get(roleId);
  if (!role) throw bad('Role not found');
  if (isSuper(req)) return role;
  if (role.key === 'super_admin') throw new HttpError(403, 'Only a Super Admin can assign the Super Admin role');
  const mine = new Set(req.user.permissions);
  if (!rolePerms(role.id).every((p) => mine.has(p))) throw new HttpError(403, 'You cannot assign a role with more permissions than your own');
  return role;
}
/** A manager may only modify/delete users whose role is no more powerful than their own (otherwise a password reset = takeover). */
function assertCanManageUser(req, target) {
  if (isSuper(req)) return;
  if (target.role_key === 'super_admin') throw new HttpError(403, 'Only a Super Admin can modify a Super Admin');
  const mine = new Set(req.user.permissions);
  if (!rolePerms(target.role_id).every((p) => mine.has(p))) throw new HttpError(403, 'You cannot modify a user whose role has more permissions than your own');
}
const superCount = () => db.prepare("SELECT COUNT(*) c FROM users u JOIN roles r ON r.id=u.role_id WHERE r.key='super_admin' AND u.active=1").get().c;

function checkPassword(p) {
  p = U.str(p, 'Password', { required: true, max: 200 });
  if (p.length < 10) throw bad('Password must be at least 10 characters');
  if (!/[A-Za-z]/.test(p) || !/\d/.test(p)) throw bad('Password must contain letters and numbers');
  return p;
}

router.get('/users', can('users.read'), wrap((_req, res) => {
  res.json(db.prepare(`SELECT u.id,u.email,u.name,u.active,u.last_login,u.created_at,u.role_id,r.name AS role_name,r.key AS role_key
                       FROM users u JOIN roles r ON r.id=u.role_id ORDER BY u.id`).all());
}));

router.post('/users', can('users.manage'), wrap((req, res) => {
  const b = req.body;
  const role = assertCanAssignRole(req, U.int(b.role_id));
  const info = db.prepare('INSERT INTO users(email,name,password_hash,role_id,must_change_password) VALUES(?,?,?,?,1)')
    .run(U.email(b.email), U.str(b.name, 'Name', { required: true, max: 120 }), bcrypt.hashSync(checkPassword(b.password), 12), role.id);
  audit(req, 'users.create', 'users', info.lastInsertRowid, role.key);
  res.status(201).json({ id: Number(info.lastInsertRowid) });
}));

router.put('/users/:id', can('users.manage'), wrap((req, res) => {
  const id = U.int(req.params.id);
  const b = req.body;
  const cur = db.prepare('SELECT u.*, r.key role_key FROM users u JOIN roles r ON r.id=u.role_id WHERE u.id=?').get(id);
  if (!cur) throw new HttpError(404, 'Not found');
  assertCanManageUser(req, cur);
  const self = id === req.user.id;
  const roleId = U.int(b.role_id, cur.role_id);
  const active = b.active === undefined ? cur.active : U.bool(b.active);
  if (self && (roleId !== cur.role_id || !active)) throw bad('You cannot change your own role or deactivate yourself');
  if (roleId !== cur.role_id) assertCanAssignRole(req, roleId);
  const newRole = db.prepare('SELECT key FROM roles WHERE id=?').get(roleId);
  if (cur.role_key === 'super_admin' && cur.active && (newRole.key !== 'super_admin' || !active) && superCount() <= 1) throw bad('Cannot remove the last active Super Admin');

  let hash = cur.password_hash, mustChange = cur.must_change_password, bump = 0;
  if (b.password) { hash = bcrypt.hashSync(checkPassword(b.password), 12); mustChange = 1; bump = 1; }
  if (roleId !== cur.role_id || !active) bump = 1; // force re-login so the change is immediate everywhere
  db.prepare('UPDATE users SET email=?, name=?, role_id=?, active=?, password_hash=?, must_change_password=?, token_version=token_version+? WHERE id=?')
    .run(U.email(b.email ?? cur.email), U.str(b.name ?? cur.name, 'Name', { required: true, max: 120 }), roleId, active, hash, mustChange, bump, id);
  audit(req, 'users.update', 'users', id, b.password ? 'password reset' : '');
  res.json({ ok: true });
}));

router.delete('/users/:id', can('users.manage'), wrap((req, res) => {
  const id = U.int(req.params.id);
  if (id === req.user.id) throw bad('You cannot delete yourself');
  const cur = db.prepare('SELECT u.id, u.role_id, u.active, r.key role_key FROM users u JOIN roles r ON r.id=u.role_id WHERE u.id=?').get(id);
  if (!cur) throw new HttpError(404, 'Not found');
  assertCanManageUser(req, cur);
  if (cur.role_key === 'super_admin' && cur.active && superCount() <= 1) throw bad('Cannot delete the last Super Admin');
  db.prepare('DELETE FROM users WHERE id=?').run(id);
  audit(req, 'users.delete', 'users', id);
  res.json({ ok: true });
}));

router.get('/permissions', can('roles.read'), (_req, res) => {
  res.json(db.prepare('SELECT key,grp,description FROM permissions ORDER BY grp,key').all());
});

router.get('/roles', can('roles.read'), wrap((_req, res) => {
  const roles = db.prepare(`SELECT r.*, (SELECT COUNT(*) FROM users u WHERE u.role_id=r.id) AS user_count FROM roles r ORDER BY r.id`).all();
  res.json(roles.map((r) => ({ ...r, permissions: rolePerms(r.id) })));
}));

function cleanPerms(req, list) {
  if (!Array.isArray(list)) throw bad('permissions must be an array');
  const set = [...new Set(list)].filter((p) => ALL.includes(p));
  if (!isSuper(req)) {
    const mine = new Set(req.user.permissions);
    if (set.some((p) => !mine.has(p))) throw new HttpError(403, 'You cannot grant permissions you do not have');
  }
  return set;
}

router.post('/roles', can('roles.manage'), wrap((req, res) => {
  const name = U.str(req.body.name, 'Name', { required: true, max: 60 });
  const key = U.slugify(name).replace(/-/g, '_');
  if (db.prepare('SELECT 1 FROM roles WHERE key=?').get(key)) throw bad('A role with this name already exists');
  const perms = cleanPerms(req, req.body.permissions || []);
  const id = tx(() => {
    const info = db.prepare('INSERT INTO roles(key,name,description,is_system) VALUES(?,?,?,0)').run(key, name, U.str(req.body.description, 'Description', { max: 200 }));
    const ins = db.prepare('INSERT INTO role_permissions(role_id,permission) VALUES(?,?)');
    for (const p of perms) ins.run(info.lastInsertRowid, p);
    return Number(info.lastInsertRowid);
  });
  audit(req, 'roles.create', 'roles', id, key);
  res.status(201).json({ id });
}));

router.put('/roles/:id', can('roles.manage'), wrap((req, res) => {
  const id = U.int(req.params.id);
  const role = db.prepare('SELECT * FROM roles WHERE id=?').get(id);
  if (!role) throw new HttpError(404, 'Not found');
  if (role.key === 'super_admin') throw bad('The Super Admin role cannot be modified');
  if (!isSuper(req) && role.id === req.user.role_id) throw new HttpError(403, 'You cannot edit your own role');
  if (!isSuper(req) && !rolePerms(role.id).every((p) => req.user.permissions.includes(p))) {
    throw new HttpError(403, 'You cannot edit a role that has more permissions than your own');
  }
  const perms = cleanPerms(req, req.body.permissions || []);
  tx(() => {
    db.prepare('UPDATE roles SET name=?, description=? WHERE id=?')
      .run(role.is_system ? role.name : U.str(req.body.name ?? role.name, 'Name', { required: true, max: 60 }), U.str(req.body.description, 'Description', { max: 200 }), id);
    db.prepare('DELETE FROM role_permissions WHERE role_id=?').run(id);
    const ins = db.prepare('INSERT INTO role_permissions(role_id,permission) VALUES(?,?)');
    for (const p of perms) ins.run(id, p);
  });
  audit(req, 'roles.update', 'roles', id, `${perms.length} permissions`);
  res.json({ ok: true });
}));

router.delete('/roles/:id', can('roles.manage'), wrap((req, res) => {
  const id = U.int(req.params.id);
  const role = db.prepare('SELECT * FROM roles WHERE id=?').get(id);
  if (!role) throw new HttpError(404, 'Not found');
  if (role.is_system) throw bad('System roles cannot be deleted');
  if (db.prepare('SELECT 1 FROM users WHERE role_id=?').get(id)) throw bad('Reassign the users of this role first');
  db.prepare('DELETE FROM roles WHERE id=?').run(id);
  audit(req, 'roles.delete', 'roles', id, role.key);
  res.json({ ok: true });
}));

/* ------------------------------------------------------------------ */
/* Audit log + dashboard stats                                         */
/* ------------------------------------------------------------------ */
router.get('/audit', can('audit.read'), wrap((req, res) => {
  const limit = Math.min(Math.max(U.int(req.query.limit, 100), 1), 500); // a negative LIMIT in SQLite means "no limit"
  const offset = Math.max(U.int(req.query.offset, 0), 0);
  res.json(db.prepare('SELECT * FROM audit_log ORDER BY id DESC LIMIT ? OFFSET ?').all(limit, offset));
}));

router.get('/stats', can('dashboard.view'), wrap((req, res) => {
  const P = req.user.permissions;
  const c = (sql) => db.prepare(sql).get().c;
  const out = {};
  if (P.includes('news.read')) out.news = { total: c('SELECT COUNT(*) c FROM news'), published: c("SELECT COUNT(*) c FROM news WHERE status='published'") };
  if (P.includes('programs.read')) out.programs = c('SELECT COUNT(*) c FROM programs WHERE active=1');
  if (P.includes('team.read')) out.team = c('SELECT COUNT(*) c FROM team WHERE active=1');
  if (P.includes('messages.read')) {
    out.messages = { total: c('SELECT COUNT(*) c FROM messages'), unread: c('SELECT COUNT(*) c FROM messages WHERE is_read=0') };
    out.recentMessages = db.prepare('SELECT id,name,subject,created_at,is_read FROM messages ORDER BY id DESC LIMIT 5').all();
  }
  if (P.includes('applications.read')) {
    out.applications = {
      pending: c("SELECT COUNT(*) c FROM applications WHERE status='pending'"),
      approved: c("SELECT COUNT(*) c FROM applications WHERE status='approved'"),
      rejected: c("SELECT COUNT(*) c FROM applications WHERE status='rejected'"),
    };
    out.recentApplications = db.prepare('SELECT id,name,category,status,created_at FROM applications ORDER BY id DESC LIMIT 5').all();
    // message counts only for those who may read messages
    out.weekly = db.prepare(`SELECT date(created_at) d, COUNT(*) n FROM (
        SELECT created_at FROM applications${P.includes('messages.read') ? ' UNION ALL SELECT created_at FROM messages' : ''})
      WHERE created_at >= date('now','-6 days') GROUP BY d ORDER BY d`).all();
  }
  if (P.includes('events.read')) {
    const now = U.diliNow();
    // an event is "upcoming" until it has ended (same rule for the event count and its registrations)
    const notEnded = "e.status='published' AND COALESCE(NULLIF(e.ends_at,''), substr(e.starts_at,1,10) || 'T23:59') >= ?";
    out.events = {
      upcoming: db.prepare(`SELECT COUNT(*) c FROM events e WHERE ${notEnded}`).get(now).c,
      registrations: P.includes('registrations.read')
        ? db.prepare(`SELECT COUNT(*) c FROM event_registrations r JOIN events e ON e.id=r.event_id WHERE r.status='confirmed' AND ${notEnded}`).get(now).c
        : null,
    };
  }
  if (P.includes('users.read')) out.users = c('SELECT COUNT(*) c FROM users WHERE active=1');
  res.json(out);
}));

/* ------------------------------------------------------------------ */
/* Image upload (validated by magic bytes, random file names)          */
/* ------------------------------------------------------------------ */
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 3 * 1024 * 1024, files: 1 } });
const SIGS = [
  { ext: 'png', test: (b) => b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { ext: 'jpg', test: (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { ext: 'gif', test: (b) => b.length > 6 && ['GIF87a', 'GIF89a'].includes(b.subarray(0, 6).toString('latin1')) },
  { ext: 'webp', test: (b) => b.length > 12 && b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP' },
];
router.post('/upload', can('media.upload'), upload.single('file'), wrap((req, res) => {
  if (!req.file) throw bad('No file received');
  const sig = SIGS.find((s) => s.test(req.file.buffer));
  if (!sig) throw bad('Only PNG, JPG, GIF or WebP images are allowed');
  const name = `${Date.now().toString(36)}-${crypto.randomBytes(6).toString('hex')}.${sig.ext}`;
  fs.writeFileSync(path.join(UPLOAD_DIR, name), req.file.buffer);
  audit(req, 'media.upload', 'media', name);
  res.status(201).json({ url: `/uploads/${name}` });
}));

module.exports = router;
