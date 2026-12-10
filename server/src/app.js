const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const cors = require('cors');
const prisma = require('./config/db');
const { isProd } = require('./config/env');
const {
  securityHeaders,
  permissionsPolicy,
  accountLoginLimiter,
  loginLimiter,
  registerLimiter,
  apiLimiter,
  requestLogger,
  notFound,
  errorHandler,
} = require('./middleware/security');

const app = express();

// Di belakang reverse proxy (Traefik di Coolify / Nginx) IP asli pengunjung ada di X-Forwarded-For.
// TRUST_PROXY = jumlah proxy di depan server (default 1 di production, 0 di lokal).
// Nilai salah membuat pembatas percobaan bisa diakali, jadi isi sesuai susunan server.
const trustProxy = process.env.TRUST_PROXY ?? (isProd() ? '1' : '0');
app.set('trust proxy', /^\d+$/.test(trustProxy) ? Number(trustProxy) : trustProxy);

// ==========================================
// BUILD WEBSITE (client/dist) — production melayani website dan API dari satu server
// ==========================================
const CLIENT_DIST = path.resolve(process.env.CLIENT_DIST || path.join(__dirname, '../../client/dist'));
const INDEX_HTML = path.join(CLIENT_DIST, 'index.html');
const serveClient = process.env.SERVE_CLIENT !== 'false' && fs.existsSync(INDEX_HTML);

/** Hash skrip inline di index.html supaya diizinkan Content-Security-Policy tanpa 'unsafe-inline'. */
function inlineScriptHashes() {
  if (!serveClient) return [];
  const html = fs.readFileSync(INDEX_HTML, 'utf8');
  return [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(
    (m) => `sha256-${crypto.createHash('sha256').update(m[1]).digest('base64')}`
  );
}

// ==========================================
// GLOBAL MIDDLEWARE
// ==========================================
app.use(requestLogger);
app.use(securityHeaders(inlineScriptHashes()));
app.use(permissionsPolicy);

// CLIENT_URL boleh lebih dari satu, dipisah koma (mis. https://rentaliqra.id,https://www.rentaliqra.id).
const allowedOrigins = String(process.env.CLIENT_URL || 'http://localhost:5173')
  .split(',')
  .map((o) => o.trim().replace(/\/$/, ''))
  .filter(Boolean);
app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
      if (!isProd() && /^https?:\/\/(localhost|127\.0\.0\.1):517\d$/.test(origin)) return callback(null, true);
      return callback(null, false);
    },
    credentials: true,
  })
);
// rawBody disimpan untuk verifikasi tanda tangan webhook (Svix / Sumopod).
app.use(express.json({ limit: '200kb', verify: (req, _res, buf) => { req.rawBody = buf.toString('utf8'); } }));
app.use(express.urlencoded({ extended: true, limit: '200kb' }));

// ==========================================
// HEALTH CHECK (dipakai pemantau uptime & Docker)
// ==========================================
app.get('/api/health', async (req, res) => {
  let database = 'ok';
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    database = 'error';
  }
  const healthy = database === 'ok';
  res.status(healthy ? 200 : 503).json({
    success: healthy,
    message: healthy ? 'Server Rental Mobil Iqra berjalan normal' : 'Database tidak dapat dihubungi',
    database,
    uptime: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
  });
});

// ==========================================
// PEMBATAS PERCOBAAN
// ==========================================
app.use('/api', apiLimiter);
app.post(['/api/auth/login', '/api/drivers/login'], loginLimiter, accountLoginLimiter);
app.post(['/api/account/forgot-password', '/api/account/reset-password', '/api/account/reset-password/check', '/api/account/password', '/api/auth/login/verify', '/api/auth/login/resend'], loginLimiter);
app.post(['/api/auth/register', '/api/drivers/register'], registerLimiter);

// ==========================================
// REGISTRASI ROUTES MODUL PER DEVELOPER
// ==========================================
// Info publik website (kontak admin, rekening bayar manual)
app.use('/api/site', require('./modules/site/site.routes'));

// Dev 1: auth, users, cars, finance, maintenance
app.use('/api/auth', require('./modules/auth/auth.routes'));
app.use('/api/account', require('./modules/account/account.routes'));
app.use('/api/profile', require('./modules/profile/profile.routes'));
app.use('/api/users', require('./modules/users/users.routes'));
app.use('/api/cars', require('./modules/cars/cars.routes'));
app.use('/api/finance', require('./modules/finance/finance.routes'));
app.use('/api/maintenance', require('./modules/maintenance/maintenance.routes'));
app.use('/api/dashboard', require('./modules/dashboard/dashboard.routes'));

// Dev 2: bookings, payments, documents
app.use('/api/bookings', require('./modules/bookings/bookings.routes'));
app.use('/api/payments', require('./modules/payments/payments.routes'));
app.use('/api/documents', require('./modules/documents/documents.routes'));
app.use('/api/reviews', require('./modules/reviews/reviews.routes'));
app.use('/api/invoices', require('./modules/invoices/invoices.routes'));

// Dev 3: availability, orders, drivers, tracking
app.use('/api/availability', require('./modules/availability/availability.routes'));
app.use('/api/orders', require('./modules/orders/orders.routes'));
app.use('/api/drivers', require('./modules/drivers/drivers.routes'));
app.use('/api/tracking', require('./modules/tracking/tracking.routes'));

// ==========================================
// 404 & GLOBAL ERROR HANDLER
// ==========================================
app.use('/api', notFound);

if (serveClient) {
  // File hasil build Vite punya hash di namanya, jadi aman di-cache lama.
  app.use(
    '/assets',
    express.static(path.join(CLIENT_DIST, 'assets'), { immutable: true, maxAge: '1y', fallthrough: false })
  );
  app.use(express.static(CLIENT_DIST, { index: false, maxAge: '1h' }));
  // Semua halaman website (React Router) memakai index.html yang sama. Tidak di-cache
  // supaya pengunjung langsung mendapat versi terbaru setelah update.
  app.get(/^(?!\/socket\.io\/).*/, (req, res) => {
    res.set('Cache-Control', 'no-cache');
    res.sendFile(INDEX_HTML);
  });
}

app.use(notFound);
app.use(errorHandler);

module.exports = app;
module.exports.serveClient = serveClient;
