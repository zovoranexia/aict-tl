'use strict';
const express = require('express');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const { db, audit } = require('../db');
const { issueSession, clearSession, requireAuth } = require('../auth');
const { str, wrap, bad } = require('../util');

const router = express.Router();
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false,
  skipSuccessfulRequests: true, message: { error: 'Too many login attempts. Try again in 15 minutes.' },
});
// pre-computed hash so unknown-email logins take the same time as wrong-password ones
const DUMMY = bcrypt.hashSync('not-a-real-password', 12);

const publicUser = (u) => ({
  id: u.id, email: u.email, name: u.name, role: u.role_key, roleName: u.role_name,
  permissions: u.permissions, mustChangePassword: !!u.must_change_password,
});

router.post('/login', loginLimiter, wrap((req, res) => {
  const email = str(req.body.email, 'Email', { required: true, max: 190 }).toLowerCase();
  const password = str(req.body.password, 'Password', { required: true, max: 200 });
  const u = db.prepare('SELECT * FROM users WHERE email=?').get(email);
  const ok = bcrypt.compareSync(password, u ? u.password_hash : DUMMY);
  if (!u || !ok || !u.active) {
    audit(req, 'login.failed', 'user', '', email);
    return res.status(401).json({ error: 'Invalid email or password' });
  }
  db.prepare("UPDATE users SET last_login=datetime('now') WHERE id=?").run(u.id);
  issueSession(res, u);
  const full = db.prepare('SELECT r.key role_key, r.name role_name FROM roles r WHERE r.id=?').get(u.role_id);
  const perms = db.prepare('SELECT permission FROM role_permissions WHERE role_id=?').all(u.role_id).map((r) => r.permission);
  req.user = { ...u, ...full, permissions: perms };
  audit(req, 'login.success', 'user', u.id);
  res.json({ user: publicUser(req.user) });
}));

router.post('/logout', wrap((req, res) => {
  if (req.user) audit(req, 'logout', 'user', req.user.id);
  clearSession(res);
  res.json({ ok: true });
}));

router.get('/me', requireAuth, (req, res) => res.json({ user: publicUser(req.user) }));

router.post('/password', requireAuth, wrap((req, res) => {
  const current = str(req.body.current, 'Current password', { required: true, max: 200 });
  const next = str(req.body.next, 'New password', { required: true, max: 200 });
  if (next.length < 10) throw bad('New password must be at least 10 characters');
  if (!/[A-Za-z]/.test(next) || !/\d/.test(next)) throw bad('New password must contain letters and numbers');
  const row = db.prepare('SELECT password_hash FROM users WHERE id=?').get(req.user.id);
  if (!bcrypt.compareSync(current, row.password_hash)) throw bad('Current password is incorrect');
  if (current === next) throw bad('New password must be different');
  // bump token_version → every other session is signed out
  db.prepare('UPDATE users SET password_hash=?, must_change_password=0, token_version=token_version+1 WHERE id=?')
    .run(bcrypt.hashSync(next, 12), req.user.id);
  const fresh = db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id);
  issueSession(res, fresh);
  audit(req, 'password.change', 'user', req.user.id);
  res.json({ ok: true });
}));

module.exports = router;
