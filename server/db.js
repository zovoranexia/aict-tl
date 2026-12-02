'use strict';
/**
 * Database layer — SQLite via Node's built-in `node:sqlite` (no native build step).
 * Multilingual fields are stored as JSON text: {"tet":"..","pt":"..","en":"..","id":".."}
 */
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const bcrypt = require('bcryptjs');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new DatabaseSync(path.join(DATA_DIR, 'aict-tl.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS roles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  is_system INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS permissions (
  key TEXT PRIMARY KEY,
  grp TEXT NOT NULL,
  description TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS role_permissions (
  role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission TEXT NOT NULL REFERENCES permissions(key) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission)
);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role_id INTEGER NOT NULL REFERENCES roles(id),
  active INTEGER NOT NULL DEFAULT 1,
  must_change_password INTEGER NOT NULL DEFAULT 0,
  token_version INTEGER NOT NULL DEFAULT 0,
  last_login TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS news (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,        -- JSON i18n
  excerpt TEXT NOT NULL,      -- JSON i18n
  body TEXT NOT NULL,         -- JSON i18n: sanitised HTML when body_format='html', else plain text (blank line = paragraph)
  image TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published')),
  published_at TEXT,
  author_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS news_categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,         -- JSON i18n
  sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS programs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  icon TEXT NOT NULL DEFAULT 'spark',
  image TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS team (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  position TEXT NOT NULL,     -- JSON i18n
  organ TEXT NOT NULL DEFAULT 'direcao' CHECK (organ IN ('assembleia','direcao','fiscal')),
  photo TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS partners (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  url TEXT NOT NULL DEFAULT '',
  logo TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  subject TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL,
  lang TEXT NOT NULL DEFAULT 'tet',
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS applications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  organization TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'efetivo' CHECK (category IN ('efetivo','honorario')),
  motivation TEXT NOT NULL,
  lang TEXT NOT NULL DEFAULT 'tet',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  note TEXT NOT NULL DEFAULT '',
  reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  user_email TEXT,
  action TEXT NOT NULL,
  entity TEXT NOT NULL DEFAULT '',
  entity_id TEXT NOT NULL DEFAULT '',
  detail TEXT NOT NULL DEFAULT '',
  ip TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,          -- JSON i18n
  summary TEXT NOT NULL DEFAULT '',  -- JSON i18n (card text)
  details TEXT NOT NULL DEFAULT '',  -- JSON i18n (plain text, blank line = paragraph)
  location TEXT NOT NULL DEFAULT '',
  starts_at TEXT NOT NULL,      -- local Dili time, 'YYYY-MM-DDTHH:MM' (Timor-Leste is UTC+9 all year)
  ends_at TEXT NOT NULL DEFAULT '',
  image TEXT NOT NULL DEFAULT '',
  registration_open INTEGER NOT NULL DEFAULT 0,
  capacity INTEGER NOT NULL DEFAULT 0,  -- 0 = unlimited
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS event_registrations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  email TEXT NOT NULL COLLATE NOCASE,
  phone TEXT NOT NULL DEFAULT '',
  organization TEXT NOT NULL DEFAULT '',
  lang TEXT NOT NULL DEFAULT 'tet',
  consent_version TEXT NOT NULL DEFAULT '',
  cancel_hash TEXT NOT NULL DEFAULT '',   -- sha256 of the cancellation token e-mailed to the registrant
  status TEXT NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed','cancelled')),
  emailed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (event_id, email)
);
CREATE TABLE IF NOT EXISTS documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,          -- JSON i18n
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'other' CHECK (category IN ('statute','regulation','report','form','other')),
  stored_name TEXT NOT NULL,    -- random file name inside UPLOAD_DIR/docs (never served statically)
  filename TEXT NOT NULL,       -- name offered to the downloader
  ext TEXT NOT NULL,
  size INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published')),
  sort_order INTEGER NOT NULL DEFAULT 0,
  downloads INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_events_start ON events(status, starts_at);
CREATE INDEX IF NOT EXISTS idx_news_status ON news(status, published_at);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at);
`);

/** Additive migration helper (existing databases keep their data). */
function addColumn(table, col, ddl) {
  if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${ddl}`);
}
addColumn('messages', 'consent_version', "TEXT NOT NULL DEFAULT ''");
addColumn('applications', 'consent_version', "TEXT NOT NULL DEFAULT ''");
// 'text' = legacy plain-text article, 'html' = written in the rich-text editor (stored sanitised)
addColumn('news', 'body_format', "TEXT NOT NULL DEFAULT 'text'");
addColumn('news', 'category_id', 'INTEGER REFERENCES news_categories(id) ON DELETE SET NULL');

// Repair: an article written in the rich editor while the server was still running older code was stored as raw HTML
// but flagged 'text' (it would show its tags on the site). Sanitise those and flag them 'html'. Safe to repeat.
(() => {
  const { sanitize } = require('./richtext');
  const looksHtml = (v) => typeof v === 'string' && /^\s*<(p|h[1-6]|ul|ol|blockquote|div|hr)[\s>/]/i.test(v);
  const upd = db.prepare("UPDATE news SET body=?, body_format='html' WHERE id=?");
  for (const r of db.prepare("SELECT id, body FROM news WHERE body_format='text'").all()) {
    let o; try { o = JSON.parse(r.body); } catch { continue; }
    if (!o || typeof o !== 'object' || !Object.values(o).some(looksHtml)) continue;
    upd.run(JSON.stringify(Object.fromEntries(Object.entries(o).map(([l, v]) => [l, typeof v === 'string' ? sanitize(v) : '']))), r.id);
  }
})();

/* ---------- RBAC catalogue ---------- */
const PERMISSIONS = [
  ['dashboard.view', 'Dashboard', 'View dashboard overview'],
  ['news.read', 'News', 'View news (incl. drafts)'],
  ['news.write', 'News', 'Create & edit news'],
  ['news.publish', 'News', 'Publish / unpublish news'],
  ['news.delete', 'News', 'Delete news'],
  ['programs.read', 'Programs', 'View programs'],
  ['programs.write', 'Programs', 'Create & edit programs'],
  ['programs.delete', 'Programs', 'Delete programs'],
  ['team.read', 'Organs & Team', 'View organs & team'],
  ['team.write', 'Organs & Team', 'Create & edit team members'],
  ['team.delete', 'Organs & Team', 'Delete team members'],
  ['partners.read', 'Partners', 'View partners'],
  ['partners.write', 'Partners', 'Create & edit partners'],
  ['partners.delete', 'Partners', 'Delete partners'],
  ['messages.read', 'Messages', 'Read contact messages'],
  ['messages.manage', 'Messages', 'Mark read / delete messages'],
  ['applications.read', 'Membership', 'View membership applications'],
  ['applications.review', 'Membership', 'Approve / reject applications'],
  ['applications.delete', 'Membership', 'Delete applications'],
  ['media.upload', 'Media', 'Upload images'],
  ['settings.read', 'Settings', 'View site settings'],
  ['settings.write', 'Settings', 'Edit site settings'],
  ['users.read', 'Access control', 'View users'],
  ['users.manage', 'Access control', 'Create, edit, deactivate users'],
  ['roles.read', 'Access control', 'View roles & permissions'],
  ['roles.manage', 'Access control', 'Create roles & edit permissions'],
  ['audit.read', 'Audit', 'View audit log'],
  ['events.read', 'Agenda', 'View events (incl. drafts)'],
  ['events.write', 'Agenda', 'Create, edit and publish events'],
  ['events.delete', 'Agenda', 'Delete events'],
  ['registrations.read', 'Agenda', 'View event registrations'],
  ['registrations.manage', 'Agenda', 'Export, cancel and delete event registrations'],
  ['documents.read', 'Documents', 'View official documents (incl. drafts)'],
  ['documents.write', 'Documents', 'Upload, edit and publish documents'],
  ['documents.delete', 'Documents', 'Delete documents'],
];
const ALL = PERMISSIONS.map((p) => p[0]);
const pick = (...prefixes) => ALL.filter((k) => prefixes.some((p) => k === p || k.startsWith(p + '.')));

// system roles (super_admin implicitly holds every permission)
const SYSTEM_ROLES = [
  { key: 'super_admin', name: 'Super Admin', description: 'Full access to everything, including access control.', perms: ALL },
  { key: 'admin', name: 'Administrator', description: 'Manages all site content, membership and settings.',
    perms: ALL.filter((k) => !k.startsWith('roles.manage') && !k.startsWith('users.manage')) },
  { key: 'editor', name: 'Editor', description: 'Writes and publishes news, programs, team and partners.',
    perms: ['dashboard.view', ...pick('news', 'programs', 'team', 'partners', 'events', 'documents'), 'media.upload'] },
  { key: 'contributor', name: 'Contributor', description: 'Writes news drafts; an editor must publish them.',
    perms: ['dashboard.view', 'news.read', 'news.write', 'media.upload'] },
  { key: 'membership_officer', name: 'Membership Officer', description: 'Handles membership applications and contact messages.',
    perms: ['dashboard.view', 'applications.read', 'applications.review', 'messages.read', 'messages.manage', 'events.read', 'registrations.read', 'registrations.manage'] },
  { key: 'viewer', name: 'Viewer', description: 'Read-only access to the dashboard.',
    perms: ['dashboard.view', 'news.read', 'programs.read', 'team.read', 'partners.read', 'messages.read', 'applications.read', 'events.read', 'documents.read'] },
];

/**
 * Permissions that shipped after a role was first created. Seeding only fills a role the first time it exists,
 * so on an existing database these are granted ONCE (tracked in `meta`) — an admin who later removes one keeps it removed.
 */
const LATER_GRANTS = {
  'events-documents-v1': {
    admin: ['events.read', 'events.write', 'events.delete', 'registrations.read', 'registrations.manage', 'documents.read', 'documents.write', 'documents.delete'],
    editor: ['events.read', 'events.write', 'events.delete', 'documents.read', 'documents.write', 'documents.delete'],
    membership_officer: ['events.read', 'registrations.read', 'registrations.manage'],
    viewer: ['events.read', 'documents.read'],
  },
};

function t(obj) { return JSON.stringify(obj); }

function seed() {
  const insPerm = db.prepare('INSERT INTO permissions(key,grp,description) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET grp=excluded.grp, description=excluded.description');
  for (const p of PERMISSIONS) insPerm.run(...p);

  const getRole = db.prepare('SELECT id FROM roles WHERE key=?');
  const insRole = db.prepare('INSERT INTO roles(key,name,description,is_system) VALUES(?,?,?,1)');
  const insRP = db.prepare('INSERT OR IGNORE INTO role_permissions(role_id,permission) VALUES(?,?)');
  for (const r of SYSTEM_ROLES) {
    let row = getRole.get(r.key);
    if (!row) {
      const res = insRole.run(r.key, r.name, r.description);
      row = { id: Number(res.lastInsertRowid) };
      for (const p of r.perms) insRP.run(row.id, p);
    } else if (r.key === 'super_admin') {
      for (const p of r.perms) insRP.run(row.id, p); // keep super_admin complete when new permissions ship
    }
  }

  for (const [flag, byRole] of Object.entries(LATER_GRANTS)) {
    const key = `grants:${flag}`;
    if (db.prepare('SELECT 1 FROM meta WHERE key=?').get(key)) continue;
    for (const [roleKey, perms] of Object.entries(byRole)) {
      const row = getRole.get(roleKey);
      if (row) for (const p of perms) insRP.run(row.id, p);
    }
    db.prepare('INSERT INTO meta(key,value) VALUES(?,?)').run(key, '1');
  }

  // default settings
  const insSet = db.prepare('INSERT OR IGNORE INTO settings(key,value) VALUES(?,?)');
  const defaults = {
    address: t({
      tet: 'Aldeia Manu-mata, Suku Bidau Santana, Postu Administrativu Cristo-Rei, Munisípiu Díli, Timor-Leste',
      pt: 'Aldeia Manu-mata, Suco de Bidau Santana, Posto Administrativo de Cristo-Rei, Município de Díli, Timor-Leste',
      en: 'Aldeia Manu-mata, Suco Bidau Santana, Cristo-Rei Administrative Post, Dili Municipality, Timor-Leste',
      id: 'Aldeia Manu-mata, Suco Bidau Santana, Pos Administratif Cristo-Rei, Kota Dili, Timor-Leste',
    }),
    phones: '+670 7725 2675, +670 7752 4206, +670 7528 0043',
    email: '',
    website: 'https://ict.org.tl',
    portal_url: 'http://localhost:4000',
    facebook: '', instagram: '', linkedin: '', youtube: '',
  };
  for (const [k, v] of Object.entries(defaults)) insSet.run(k, v);

  // programs derived from the statutes' purposes (Art. 3) — editable in the dashboard
  if (db.prepare('SELECT COUNT(*) c FROM programs').get().c === 0) {
    const ip = db.prepare('INSERT INTO programs(title,description,icon,sort_order) VALUES(?,?,?,?)');
    ip.run(t({ tet: 'Formasaun & Edukasaun La-formál', pt: 'Formação e Educação Não Formal', en: 'Training & Non-formal Education', id: 'Pelatihan & Pendidikan Nonformal' }),
      t({ tet: 'Programa formasaun TIK ba joven, estudante no komunidade, inklui área remota.', pt: 'Programas de formação em TIC para jovens, estudantes e comunidades, incluindo áreas remotas.', en: 'ICT training programmes for youth, students and communities, including remote areas.', id: 'Program pelatihan TIK untuk pemuda, pelajar dan masyarakat, termasuk daerah terpencil.' }), 'school', 1);
    ip.run(t({ tet: 'Peskiza & Inovasaun', pt: 'Pesquisa e Inovação', en: 'Research & Innovation', id: 'Penelitian & Inovasi' }),
      t({ tet: 'Promove peskiza no investigasaun iha área teknolojia informasaun no komunikasaun.', pt: 'Promoção da pesquisa e investigação nas áreas das tecnologias de informação e comunicação.', en: 'Promoting research and investigation across information and communication technologies.', id: 'Mendorong penelitian dan investigasi di bidang teknologi informasi dan komunikasi.' }), 'flask', 2);
    ip.run(t({ tet: 'Polítika & Advokasia TIK', pt: 'Políticas e Advocacia TIC', en: 'ICT Policy & Advocacy', id: 'Kebijakan & Advokasi TIK' }),
      t({ tet: 'Kontribui ba dezenvolvimentu polítika nasionál TIK iha Timor-Leste.', pt: 'Contribuir para o desenvolvimento da política nacional de TIC em Timor-Leste.', en: 'Contributing to the development of national ICT policy in Timor-Leste.', id: 'Berkontribusi pada pengembangan kebijakan TIK nasional Timor-Leste.' }), 'scale', 3);
    ip.run(t({ tet: 'Parseria Estratéjika', pt: 'Parcerias Estratégicas', en: 'Strategic Partnerships', id: 'Kemitraan Strategis' }),
      t({ tet: 'Hametin kolaborasaun ho setór públiku, privadu, instituisaun akadémika no Governu.', pt: 'Fortalecer a colaboração com os setores público e privado, instituições académicas e o Governo.', en: 'Strengthening collaboration with the public and private sectors, academia and Government.', id: 'Memperkuat kolaborasi dengan sektor publik, swasta, akademisi dan Pemerintah.' }), 'handshake', 4);
  }

  // default news categories (editable in the dashboard)
  if (!db.prepare('SELECT 1 FROM news_categories').get()) {
    const insCat = db.prepare('INSERT INTO news_categories(slug,name,sort_order) VALUES(?,?,?)');
    [['notisia', { tet: 'Notísia', pt: 'Notícias', en: 'News', id: 'Berita' }],
      ['avizu', { tet: 'Avizu', pt: 'Avisos', en: 'Announcements', id: 'Pengumuman' }],
      ['eventu', { tet: 'Eventu', pt: 'Eventos', en: 'Events', id: 'Acara' }],
      ['komunikadu', { tet: 'Komunikadu imprensa', pt: 'Comunicados de imprensa', en: 'Press releases', id: 'Siaran pers' }],
      ['opiniaun', { tet: 'Opiniaun', pt: 'Opinião', en: 'Opinion', id: 'Opini' }],
    ].forEach(([slug, name], i) => insCat.run(slug, JSON.stringify(name), i));
  }

  // bootstrap the first super admin
  if (db.prepare('SELECT COUNT(*) c FROM users').get().c === 0) {
    const email = (process.env.ADMIN_EMAIL || 'admin@aict-tl.local').toLowerCase();
    const generated = !process.env.ADMIN_PASSWORD;
    const password = process.env.ADMIN_PASSWORD || crypto.randomBytes(9).toString('base64url');
    const role = getRole.get('super_admin');
    db.prepare('INSERT INTO users(email,name,password_hash,role_id,must_change_password) VALUES(?,?,?,?,?)')
      .run(email, 'Super Admin', bcrypt.hashSync(password, 12), role.id, generated ? 1 : 0);
    console.log('\n==============================================================');
    console.log(' First run: super admin account created');
    console.log('   email   :', email);
    console.log('   password:', generated ? password + '   (change required at first login)' : '(from ADMIN_PASSWORD)');
    console.log('==============================================================\n');
  }
}

/* ---------- helpers ---------- */
function getUserPermissions(roleId) {
  return db.prepare('SELECT permission FROM role_permissions WHERE role_id=?').all(roleId).map((r) => r.permission);
}
function audit(req, action, entity = '', entityId = '', detail = '') {
  try {
    db.prepare('INSERT INTO audit_log(user_id,user_email,action,entity,entity_id,detail,ip) VALUES(?,?,?,?,?,?,?)')
      .run(req.user?.id ?? null, req.user?.email ?? req.body?.email ?? null, action, entity, String(entityId), String(detail).slice(0, 500), req.ip || '');
  } catch (e) { console.error('audit failed', e.message); }
}
function tx(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}

const PRIVACY_VERSION = '2026-12'; // bump when the privacy policy changes in substance

module.exports = { db, seed, PRIVACY_VERSION, PERMISSIONS, ALL, getUserPermissions, audit, tx, DATA_DIR };
