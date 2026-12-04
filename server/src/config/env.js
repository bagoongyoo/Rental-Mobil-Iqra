// Pemeriksaan konfigurasi .env saat server menyala.
// Di production, kesalahan fatal (mis. JWT_SECRET lemah) menghentikan server supaya tidak
// terlanjur jalan dalam keadaan tidak aman. Hal yang belum lengkap tetapi tidak berbahaya
// (SMTP belum diisi, Midtrans belum aktif) cukup diberi peringatan di log.

const isProd = () => process.env.NODE_ENV === 'production';

// Nilai contoh yang pernah ada di .env.example: tidak boleh dipakai di server sungguhan.
const KNOWN_WEAK_SECRETS = new Set([
  'rental_mobil_iqra_super_secret_jwt_key_2026',
  'ganti_dengan_string_acak_panjang',
  'secret',
  'changeme',
]);

/** Mode pembayaran yang berlaku. Simulasi tidak pernah aktif di production. */
function paymentMode() {
  const raw = String(process.env.PAYMENT_MODE || '').trim().toLowerCase();
  if (raw === 'midtrans') return 'midtrans';
  if (raw === 'manual') return 'manual';
  if (raw === 'sumopod') return 'sumopod';
  if (raw === 'simulate' && !isProd()) return 'simulate';
  return isProd() ? 'manual' : 'simulate';
}

function checkEnv({ exitOnError = true } = {}) {
  const errors = [];
  const warnings = [];
  const env = process.env;

  if (!env.DATABASE_URL) errors.push('DATABASE_URL belum diisi.');

  const secret = env.JWT_SECRET || '';
  if (!secret) errors.push('JWT_SECRET belum diisi.');
  else if (isProd() && (secret.length < 32 || KNOWN_WEAK_SECRETS.has(secret))) {
    errors.push('JWT_SECRET terlalu lemah atau masih nilai contoh. Buat yang baru: node -e "console.log(require(\'crypto\').randomBytes(48).toString(\'hex\'))"');
  }

  if (isProd()) {
    if (!env.CLIENT_URL) errors.push('CLIENT_URL belum diisi (alamat website, mis. https://rentalmobiliqra.com).');
    else if (!/^https:\/\//.test(env.CLIENT_URL.split(',')[0].trim())) {
      warnings.push('CLIENT_URL tidak memakai https://. GPS di HP hanya berjalan di situs HTTPS.');
    }

    const rawMode = String(env.PAYMENT_MODE || '').toLowerCase();
    if (rawMode === 'simulate') warnings.push('PAYMENT_MODE=simulate diabaikan di production; memakai mode "manual" (admin mengonfirmasi pembayaran).');
    if (paymentMode() === 'midtrans') {
      if (!env.MIDTRANS_SERVER_KEY || !env.MIDTRANS_CLIENT_KEY) errors.push('PAYMENT_MODE=midtrans tetapi MIDTRANS_SERVER_KEY / MIDTRANS_CLIENT_KEY belum diisi.');
      if (env.MIDTRANS_IS_PRODUCTION !== 'true') warnings.push('Midtrans masih memakai sandbox (MIDTRANS_IS_PRODUCTION bukan "true").');
    }
    if (paymentMode() === 'sumopod') {
      if (!env.SUMOPOD_API_KEY) errors.push('PAYMENT_MODE=sumopod tetapi SUMOPOD_API_KEY belum diisi.');
      if (!env.SUMOPOD_WEBHOOK_TOKEN && !env.SUMOPOD_WEBHOOK_SECRET) {
        errors.push('PAYMENT_MODE=sumopod tetapi SUMOPOD_WEBHOOK_TOKEN / SUMOPOD_WEBHOOK_SECRET kosong: pembayaran tidak akan pernah terkonfirmasi. Isi dari Sumopod → Managed Payment → Settings → Webhook.');
      }
      if (/sandbox/i.test(env.SUMOPOD_BASE_URL || 'sandbox')) warnings.push('Sumopod masih memakai SANDBOX (SUMOPOD_BASE_URL). Ganti ke URL & API key Live setelah akun disetujui.');
    }
    if (paymentMode() === 'manual' && !env.MANUAL_BANK_ACCOUNT) {
      warnings.push('Mode bayar manual aktif tetapi MANUAL_BANK_ACCOUNT kosong; pelanggan hanya diarahkan menghubungi admin.');
    }

    const smtpReady = env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS && env.SMTP_USER !== 'email@gmail.com';
    if (!smtpReady) warnings.push('SMTP belum diisi: email status pesanan dan kode lupa kata sandi tidak terkirim.');
    if ((env.OTP_EMAIL_MODE || 'simulate') === 'simulate' && (env.OTP_WHATSAPP_MODE || 'simulate') === 'simulate') {
      warnings.push('OTP_EMAIL_MODE dan OTP_WHATSAPP_MODE masih "simulate": pengguna tidak bisa menerima kode lupa kata sandi. Isi OTP_EMAIL_MODE=smtp.');
    }
    const twoFactorOn = String(env.ADMIN_2FA || 'email').toLowerCase() !== 'off';
    if (twoFactorOn && (env.OTP_EMAIL_MODE || 'simulate') !== 'smtp') {
      errors.push('2FA admin aktif (kode masuk dikirim ke email admin) tetapi OTP_EMAIL_MODE bukan "smtp": admin tidak akan bisa masuk. Isi SMTP_* dan OTP_EMAIL_MODE=smtp.');
    }
    if (!twoFactorOn) warnings.push('ADMIN_2FA=off: verifikasi dua langkah admin MATI. Nyalakan lagi setelah keadaan darurat selesai.');
    if (!env.SITE_WHATSAPP) warnings.push('SITE_WHATSAPP belum diisi: tombol WhatsApp admin disembunyikan.');
  }

  for (const w of warnings) console.warn(`[env] Peringatan: ${w}`);
  if (errors.length) {
    for (const e of errors) console.error(`[env] Error: ${e}`);
    if (exitOnError) {
      console.error('[env] Server dihentikan. Perbaiki file .env lalu jalankan ulang.');
      process.exit(1);
    }
  }
  return { errors, warnings };
}

module.exports = { checkEnv, isProd, paymentMode };
