'use strict';
const path = require('node:path');
const express = require('express');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const { seed } = require('./db');
const { loadUser, csrfGuard } = require('./auth');

seed();

const app = express();
const isProd = process.env.NODE_ENV === 'production';
if (process.env.TRUST_PROXY) app.set('trust proxy', process.env.TRUST_PROXY === 'true' ? 1 : process.env.TRUST_PROXY);
app.disable('x-powered-by');

app.use(helmet({
  contentSecurityPolicy: {
    useDefaults: false,
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", 'https://fonts.googleapis.com'],
      styleSrcAttr: ["'unsafe-inline'"],
      fontSrc: ["'self'", 'https://fonts.gstatic.com'],
      imgSrc: ["'self'", 'data:', 'https:'],
      connectSrc: ["'self'"],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      formAction: ["'self'"],
      frameAncestors: ["'none'"],
      ...(isProd ? { upgradeInsecureRequests: [] } : {}),
    },
  },
  crossOriginEmbedderPolicy: false,
}));

app.use(express.json({ limit: '100kb' }));
app.use(cookieParser());

/* ---- API ---- */
app.use('/api', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
app.use('/api', csrfGuard, loadUser);
app.use('/api/public', require('./routes/public'));
app.use('/api/auth', require('./routes/authRoutes'));
app.use('/api/admin', require('./routes/admin'));
app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

/* ---- Static ---- */
// official documents live in uploads/docs and are only served through /api/public/documents/:id/file (published ones)
app.use('/uploads', (req, res, next) => {
  let p;
  try { p = decodeURIComponent(req.path); } catch { return res.status(400).end(); }
  if (/^\/*docs(\/|$)/i.test(path.posix.normalize(p.replace(/\\/g, '/')))) return res.status(404).end();
  next();
});
app.use('/uploads', express.static(process.env.UPLOAD_DIR || path.join(__dirname, '..', 'uploads'), {
  maxAge: '7d', index: false, setHeaders: (res) => res.set('X-Content-Type-Options', 'nosniff'),
}));
// single-article page (share-friendly URL); everything else under /news/ is handled by the page script
app.get('/news/:slug', require('./postPage'));
app.use(express.static(path.join(__dirname, '..', 'public'), {
  maxAge: isProd ? '1h' : 0, extensions: ['html'],
  // the dashboard must pick up a new version right after an update: always revalidate (ETag keeps it cheap)
  setHeaders: (res, file) => { if (/[\\/]admin[\\/]/.test(file)) res.set('Cache-Control', 'no-cache'); },
}));

/* ---- Errors ---- */
// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON' });
  if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'File too large (max 3 MB)' });
  if (err.name === 'MulterError') return res.status(400).json({ error: 'Invalid upload' }); // wrong field name, too many fields…
  if (err.status && err.status < 500) return res.status(err.status).json({ error: err.message, ...(err.code ? { code: err.code } : {}) });
  if (/UNIQUE constraint failed: users\.email/.test(err.message || '')) return res.status(409).json({ error: 'A user with this email already exists' });
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
});

const PORT = Number(process.env.PORT) || 3000;
// HOST=127.0.0.1 keeps the app reachable only through the reverse proxy on the same machine (recommended on a VPS)
const HOST = process.env.HOST || undefined;
app.listen(PORT, HOST, () => console.log(`AICT-TL website running → http://${HOST || 'localhost'}:${PORT}   (admin: /admin)`));
