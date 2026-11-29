// Verifikasi dua langkah (2FA) untuk akun ADMIN, kode 6 angka dikirim ke email admin (Gmail/SMTP).
//
// Alur:
//   1. POST /auth/login (email + kata sandi benar, peran ADMIN)
//      → kode dikirim ke email, jawaban berisi `challenge` (tiket 10 menit), BUKAN token login.
//   2. POST /auth/login/verify { challenge, code } → token login seperti biasa.
//   3. POST /auth/login/resend { challenge } → kirim ulang kode (jeda 60 detik, maks. 5 kode/jam).
//
// Tiket ditandatangani dengan kunci turunan (JWT_SECRET + tujuan), jadi tidak pernah diterima
// sebagai token login oleh requireAuth / Socket.IO. Kode disimpan sebagai hash, berlaku 10 menit,
// salah 5x = hangus (memakai OTP modul account).
//
// ADMIN_2FA=off mematikan 2FA (hanya untuk keadaan darurat, mis. SMTP mati dan admin terkunci).
const jwt = require('jsonwebtoken');
const prisma = require('../../config/db');
const { issueOtp, consumeOtp } = require('../account/account.service');
const { passwordVersion } = require('../../middleware/auth.middleware');

const PURPOSE = 'ADMIN_LOGIN';
const CHALLENGE_TTL = '10m';

const enabled = () => String(process.env.ADMIN_2FA || 'email').toLowerCase() !== 'off';
const challengeSecret = () => `${process.env.JWT_SECRET}:admin-2fa-challenge`;

function httpError(statusCode, message, details) {
  const err = new Error(message);
  err.statusCode = statusCode;
  if (details) err.details = details;
  return err;
}

function signChallenge(user) {
  return jwt.sign({ uid: user.id, typ: 'admin-2fa', pwd: passwordVersion(user) }, challengeSecret(), {
    expiresIn: CHALLENGE_TTL,
    algorithm: 'HS256',
  });
}

/** Tiket → akun admin yang masih sah (aktif, belum dihapus, kata sandi belum diganti). */
async function userFromChallenge(challenge) {
  let payload;
  try {
    payload = jwt.verify(String(challenge || ''), challengeSecret(), { algorithms: ['HS256'] });
  } catch {
    throw httpError(401, 'Sesi verifikasi berakhir. Silakan masuk lagi.', { challenge: 'expired' });
  }
  if (payload.typ !== 'admin-2fa') throw httpError(401, 'Sesi verifikasi tidak valid. Silakan masuk lagi.');
  const user = await prisma.user.findUnique({ where: { id: Number(payload.uid) } });
  if (!user || user.deletedAt || user.role !== 'ADMIN' || (payload.pwd || 0) !== passwordVersion(user)) {
    throw httpError(401, 'Sesi verifikasi tidak valid. Silakan masuk lagi.');
  }
  if (!user.isActive) throw httpError(403, 'Akun Anda diblokir.');
  return user;
}

/**
 * Kata sandi admin sudah benar: kirim kode ke email dan kembalikan tiket.
 * Bila kode baru saja dikirim (< 60 detik), kode lama tetap dipakai, tidak membuat yang baru.
 */
async function startChallenge(user) {
  let info;
  try {
    info = await issueOtp(user, PURPOSE, 'EMAIL');
  } catch (err) {
    if (err.statusCode !== 429 || !err.details?.retryAfter) throw err;
    const [u, d] = user.email.split('@');
    info = { channel: 'EMAIL', sentTo: `${u.slice(0, 1)}${'*'.repeat(Math.max(2, u.length - 1))}@${d}`, resendInSec: err.details.retryAfter, reused: true };
  }
  console.warn(`[security] admin-2fa kode dikirim user=${user.id}`);
  return { twoFactor: true, challenge: signChallenge(user), ...info };
}

/** Kode benar → admin yang sah (token dibuat oleh pemanggil). */
async function verifyChallenge(challenge, code) {
  const user = await userFromChallenge(challenge);
  if (!/^\d{6}$/.test(String(code || '').trim())) throw httpError(400, 'Kode berisi 6 angka.', { code: 'Kode berisi 6 angka' });
  try {
    await consumeOtp(user.id, PURPOSE, code);
  } catch (err) {
    console.warn(`[security] admin-2fa kode salah user=${user.id}`);
    throw err;
  }
  return user;
}

async function resendChallenge(challenge) {
  const user = await userFromChallenge(challenge);
  const info = await issueOtp(user, PURPOSE, 'EMAIL');
  return { twoFactor: true, challenge: signChallenge(user), ...info };
}

module.exports = { enabled, startChallenge, verifyChallenge, resendChallenge };
