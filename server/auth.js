'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');
const { db, getUserPermissions, DATA_DIR } = require('./db');

const COOKIE = 'aict_session';
const TTL_HOURS = 8;

function loadSecret() {
  if (process.env.JWT_SECRET && process.env.JWT_SECRET.length >= 32) return process.env.JWT_SECRET;
  const f = path.join(DATA_DIR, '.jwt-secret');
  if (fs.existsSync(f)) return fs.readFileSync(f, 'utf8').trim();
  const s = crypto.randomBytes(48).toString('hex');
  fs.writeFileSync(f, s, { mode: 0o600 });
  return s;
}
const SECRET = loadSecret();
const isProd = process.env.NODE_ENV === 'production';

function issueSession(res, user) {
  const token = jwt.sign({ uid: user.id, tv: user.token_version }, SECRET, { expiresIn: `${TTL_HOURS}h` });
  res.cookie(COOKIE, token, {
    httpOnly: true, sameSite: 'lax', secure: isProd, maxAge: TTL_HOURS * 3600 * 1000, path: '/',
  });
}
function clearSession(res) { res.clearCookie(COOKIE, { path: '/' }); }

/** Loads req.user (with role + permissions) from the session cookie. Always fresh from DB so role changes apply instantly. */
function loadUser(req, _res, next) {
  const token = req.cookies?.[COOKIE];
  if (!token) return next();
  try {
    const p = jwt.verify(token, SECRET);
    const u = db.prepare(`SELECT u.id,u.email,u.name,u.active,u.must_change_password,u.token_version,u.role_id,
                                 r.key AS role_key, r.name AS role_name
                          FROM users u JOIN roles r ON r.id=u.role_id WHERE u.id=?`).get(p.uid);
    if (u && u.active && u.token_version === p.tv) {
      u.permissions = getUserPermissions(u.role_id);
      req.user = u;
    }
  } catch { /* invalid/expired token → anonymous */ }
  next();
}

function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Authentication required' });
  next();
}

/** RBAC gate: requires ALL of the listed permissions. */
function can(...perms) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Authentication required' });
    if (req.user.must_change_password) return res.status(403).json({ error: 'Password change required', code: 'PASSWORD_CHANGE' });
    const ok = perms.every((p) => req.user.permissions.includes(p));
    if (!ok) return res.status(403).json({ error: 'Forbidden: missing permission ' + perms.join(', ') });
    next();
  };
}

/** Basic CSRF defence for cookie auth: state-changing API calls must carry a custom header (cannot be set cross-site without CORS). */
function csrfGuard(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.get('X-Requested-With') !== 'aict') return res.status(403).json({ error: 'Missing CSRF header' });
  next();
}

module.exports = { loadUser, requireAuth, can, csrfGuard, issueSession, clearSession };
