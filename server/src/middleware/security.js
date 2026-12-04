// Keamanan & operasional HTTP: header keamanan (helmet), pembatas percobaan (rate limit),
// log request, dan penanganan error yang tidak membocorkan detail server di production.
const helmet = require('helmet');
const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
const { isProd } = require('../config/env');

// ---------- Header keamanan ----------

// Sumber eksternal yang memang dipakai website:
// - Midtrans Snap (pembayaran), peta OpenStreetMap + Nominatim (alamat). Leaflet di-bundle dari npm (bukan unpkg).
const MIDTRANS = ['https://*.midtrans.com', 'https://*.veritrans.co.id'];
const OSM_TILES = ['https://*.tile.openstreetmap.org', 'https://tile.openstreetmap.org'];

/** Website sungguhan berjalan di HTTPS (CLIENT_URL pertama diawali https://). */
const httpsSite = () => isProd() && /^https:\/\//.test(String(process.env.CLIENT_URL || '').split(',')[0].trim());

/**
 * @param {string[]} inlineScriptHashes  hash sha256 skrip inline di index.html (skrip tema anti-kedip)
 */
function securityHeaders(inlineScriptHashes = []) {
  return helmet({
    contentSecurityPolicy: {
      useDefaults: true,
      directives: {
        'default-src': ["'self'"],
        // Tanpa CDN umum (unpkg dll.): CDN menyajikan paket npm siapa pun, jadi mengizinkannya
        // sama dengan membuka CSP untuk skrip buatan penyerang. Leaflet di-bundle dari npm.
        'script-src': ["'self'", ...inlineScriptHashes.map((h) => `'${h}'`), ...MIDTRANS],
        'style-src': ["'self'", "'unsafe-inline'"],
        'img-src': ["'self'", 'data:', 'blob:', ...OSM_TILES, ...MIDTRANS],
        'font-src': ["'self'", 'data:'],
        'connect-src': ["'self'", 'wss:', 'https://nominatim.openstreetmap.org', ...MIDTRANS],
        'frame-src': ["'self'", ...MIDTRANS],
        'worker-src': ["'self'", 'blob:'],
        'form-action': ["'self'", ...MIDTRANS],
        'frame-ancestors': ["'self'"],
        'object-src': ["'none'"],
        // Hanya bila situs memang HTTPS; di http://localhost (uji lokal) jangan paksa upgrade.
        'upgrade-insecure-requests': httpsSite() ? [] : null,
      },
    },
    // Peta & foto dimuat lintas domain; COEP akan memblokirnya.
    crossOriginEmbedderPolicy: false,
    // Popup pembayaran Midtrans perlu bisa berkomunikasi dengan halaman ini.
    crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
    // Foto mobil dari API boleh ditampilkan oleh halaman website (origin sama/terdaftar).
    crossOriginResourcePolicy: { policy: 'same-site' },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    // Jangan biarkan halaman ini dibingkai situs lain (clickjacking); X-Frame-Options juga diset.
    frameguard: { action: 'sameorigin' },
    // HSTS hanya berarti di HTTPS (production).
    strictTransportSecurity: httpsSite() ? { maxAge: 15552000, includeSubDomains: false } : false,
  });
}

// ---------- Pembatas percobaan ----------

/** Email disamarkan di log (bu***@gmail.com) supaya log tidak menyimpan data pribadi utuh. */
const maskEmail = (e) => {
  const [u = '', d = ''] = String(e || '').toLowerCase().split('@');
  return u ? `${u.slice(0, 2)}***@${d}` : '-';
};

/** Jawaban 429 + catatan [security] di log, supaya serangan tebak kata sandi terlihat admin server. */
const tooMany = (message) => (req, res) => {
  console.warn(`[security] rate-limit ${req.method} ${req.originalUrl.split('?')[0]} ip=${req.ip} email=${maskEmail(req.body?.email)}`);
  res.status(429).json({ success: false, message });
};

/** Kunci per IP + email: menebak kata sandi satu akun dibatasi, pengguna lain di jaringan yang sama tidak ikut terkunci. */
const ipAndEmail = (req) => `${ipKeyGenerator(req.ip)}|${String(req.body?.email || '').trim().toLowerCase()}`;

const limiterBase = { standardHeaders: 'draft-8', legacyHeaders: false };

/** Login: 10 percobaan gagal per 15 menit per IP+email. Login berhasil tidak dihitung. */
const loginLimiter = rateLimit({
  ...limiterBase,
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  keyGenerator: ipAndEmail,
  handler: tooMany('Terlalu banyak percobaan masuk. Coba lagi dalam 15 menit.'),
});

/**
 * Login per akun dari IP mana pun: 30 percobaan gagal per jam. Menahan penyerang yang
 * berganti-ganti IP untuk menebak kata sandi satu akun (pemilik akun tetap bisa memakai
 * "Lupa kata sandi" bila terkunci).
 */
const accountLoginLimiter = rateLimit({
  ...limiterBase,
  windowMs: 60 * 60 * 1000,
  limit: 30,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => `acct|${String(req.body?.email || '').trim().toLowerCase()}`,
  skip: (req) => !req.body?.email,
  handler: tooMany('Akun ini sementara dikunci karena terlalu banyak percobaan masuk. Coba lagi dalam 1 jam atau pakai "Lupa kata sandi".'),
});

/** Pendaftaran akun (pelanggan & driver): 10 per jam per IP (development lebih longgar untuk pengujian). */
const registerLimiter = rateLimit({
  ...limiterBase,
  windowMs: 60 * 60 * 1000,
  limit: isProd() ? 10 : 200,
  handler: tooMany('Terlalu banyak pendaftaran dari perangkat ini. Coba lagi nanti.'),
});

/** Batas umum seluruh API per IP (driver mengirim lokasi tiap 10 detik ≈ 90/15 menit, masih jauh di bawah). */
const apiLimiter = rateLimit({
  ...limiterBase,
  windowMs: 15 * 60 * 1000,
  limit: Number(process.env.API_RATE_LIMIT || 1000),
  // Webhook Midtrans dan health check tidak dibatasi.
  skip: (req) => ['/health', '/payments/midtrans/notify', '/payments/sumopod/webhook'].includes(req.path),
  handler: tooMany('Terlalu banyak permintaan. Tunggu sebentar lalu coba lagi.'),
});

// ---------- Log request ----------

/** Satu baris per request: waktu, metode, path, status, durasi, IP. Health check tidak dicatat. */
function requestLogger(req, res, next) {
  if (req.path === '/api/health') return next();
  const start = process.hrtime.bigint();
  res.on('finish', () => {
    const ms = Number(process.hrtime.bigint() - start) / 1e6;
    // Di development hanya API yang dicatat supaya terminal tidak penuh aset Vite.
    if (!isProd() && !req.originalUrl.startsWith('/api')) return;
    const line = `${new Date().toISOString()} ${req.method} ${req.originalUrl.split('?')[0]} ${res.statusCode} ${ms.toFixed(0)}ms ${req.ip}`;
    if (res.statusCode >= 500) console.error(line);
    else console.log(line);
  });
  next();
}

// ---------- Error ----------

function notFound(req, res) {
  res.status(404).json({ success: false, message: `Endpoint ${req.method} ${req.originalUrl} tidak ditemukan` });
}

/**
 * Error handler global. Pesan error 4xx (validasi, izin) tetap dikirim apa adanya;
 * error 5xx di production diganti pesan umum dan detailnya hanya dicatat di log server.
 */
// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  let status = err.statusCode || err.status || 500;
  let message = err.message;

  if (err.type === 'entity.parse.failed') {
    status = 400;
    message = 'Format data tidak valid.';
  } else if (err.type === 'entity.too.large') {
    status = 413;
    message = 'Data yang dikirim terlalu besar.';
  } else if (err.name === 'MulterError') {
    status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
    message = err.code === 'LIMIT_FILE_SIZE' ? 'Ukuran file terlalu besar.' : 'File tidak valid.';
  } else if (err.code === 'P2025') {
    status = 404;
    message = 'Data tidak ditemukan.';
  } else if (err.code === 'P2002') {
    status = 409;
    message = 'Data yang sama sudah terdaftar.';
  } else if (err.code === 'P2003') {
    status = 409;
    message = 'Data masih dipakai oleh data lain.';
  }

  // Login gagal dicatat (email disamarkan) supaya pola serangan terlihat di log server.
  if (status === 401 && /\/login$/.test(req.path)) {
    console.warn(`[security] login-gagal ${req.originalUrl} ip=${req.ip} email=${maskEmail(req.body?.email)}`);
  }

  if (status >= 500) {
    console.error(`[Server Error] ${req.method} ${req.originalUrl}:`, err);
    if (isProd()) message = 'Terjadi kesalahan pada server. Silakan coba lagi.';
  }

  const body = { success: false, message: message || 'Terjadi kesalahan pada server' };
  if (err.details && status < 500) body.details = err.details;
  if (res.headersSent) return;
  res.status(status).json(body);
}

/**
 * Izin fitur browser: lokasi & kamera hanya untuk website ini sendiri (pin jemput, GPS driver,
 * foto KTP/SIM & kondisi mobil); mikrofon, pembayaran browser, USB, dll. dimatikan.
 */
function permissionsPolicy(req, res, next) {
  res.setHeader('Permissions-Policy', 'geolocation=(self), camera=(self), microphone=(), usb=(), serial=(), bluetooth=(), magnetometer=(), gyroscope=(), payment=(self "https://app.midtrans.com" "https://app.sandbox.midtrans.com"), interest-cohort=()');
  next();
}

module.exports = {
  securityHeaders,
  permissionsPolicy,
  maskEmail,
  accountLoginLimiter,
  loginLimiter,
  registerLimiter,
  apiLimiter,
  requestLogger,
  notFound,
  errorHandler,
};
