require('dotenv').config();
const { checkEnv, isProd, paymentMode } = require('./config/env');

// Hentikan server lebih awal bila konfigurasi production tidak aman (mis. JWT_SECRET lemah).
checkEnv();

const http = require('http');
const app = require('./app');
const prisma = require('./config/db');
const { initSocket, getIO } = require('./sockets');

const PORT = process.env.PORT || 5000;

const server = http.createServer(app);

// Inisialisasi Socket.IO pada HTTP server yang sama
initSocket(server);

// Cron: pesanan yang lewat batas bayar otomatis kedaluwarsa (tiap menit).
require('./modules/payments/payments.service').startExpiryJob();

server.listen(PORT, () => {
  console.log(`==================================================`);
  console.log(`🚀 Server Rental Mobil Iqra berjalan di port ${PORT} (${isProd() ? 'production' : 'development'})`);
  console.log(`📡 Health Check : http://localhost:${PORT}/api/health`);
  console.log(`🔌 Socket.IO    : Aktif`);
  console.log(`💳 Pembayaran   : ${paymentMode()}`);
  console.log(`🌐 Website      : ${app.serveClient ? 'dilayani dari client/dist' : 'tidak dilayani (pakai Vite dev server)'}`);
  console.log(`==================================================`);
  checkEmailLogin();
});

/**
 * Cek login SMTP sekali saat menyala. Tidak menghentikan server: Gmail yang sedang gangguan sebentar
 * tidak boleh membuat website mati. Kalau gagal, peringatan jelas di log dan di panel admin
 * (Pengguna → Lupa kata sandi). Admin terkunci karena 2FA? Darurat: ADMIN_2FA=off lalu restart.
 */
function checkEmailLogin() {
  const { verifySmtp } = require('./modules/account/notify');
  verifySmtp().then((r) => {
    if (r.skipped) return console.log('📧 Email keamanan : simulasi (kode / link dicetak di log, tidak dikirim)');
    if (r.ok) return console.log('📧 Email keamanan : SMTP terhubung');
    const twoFactorOn = String(process.env.ADMIN_2FA || 'email').toLowerCase() !== 'off';
    console.error(`[email] SMTP GAGAL login: ${r.error}`);
    console.error(`[email] ${r.hint}`);
    console.error('[email] Akibatnya: link lupa kata sandi tidak sampai ke email kantor' + (twoFactorOn ? ' dan kode 2FA admin tidak terkirim (admin tidak bisa masuk).' : '.'));
    if (twoFactorOn) console.error('[email] Darurat bila admin terkunci: isi ADMIN_2FA=off di .env, restart, perbaiki SMTP, lalu nyalakan lagi.');
  });
}

// Error yang lolos dari semua try/catch: catat supaya terlihat di log, jangan diam-diam hilang.
process.on('unhandledRejection', (reason) => {
  console.error('[unhandledRejection]', reason);
});
process.on('uncaughtException', (err) => {
  console.error('[uncaughtException]', err);
  // Keadaan proses tidak bisa dipercaya lagi; keluar dan biarkan Docker/pm2 menyalakan ulang.
  shutdown('uncaughtException', 1);
});

// Saat update/restart (SIGTERM dari Docker/pm2): selesaikan request yang sedang berjalan dulu.
let shuttingDown = false;
function shutdown(signal, code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[server] ${signal} diterima, menutup server...`);
  const force = setTimeout(() => process.exit(code), 10000);
  force.unref();
  // Putus koneksi Socket.IO supaya server bisa benar-benar tertutup (klien otomatis menyambung ulang).
  getIO()?.disconnectSockets(true);
  server.close(async () => {
    await prisma.$disconnect().catch(() => {});
    process.exit(code);
  });
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
