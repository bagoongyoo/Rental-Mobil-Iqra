// Keamanan akun (dipindahkan dari versi Dev 2 ke struktur sekarang):
// link sementara lupa kata sandi, kode 2FA login admin (OTP), dan hapus akun (soft delete).
const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const prisma = require('../../config/db');
const { exposeDevCode, sendOtp, sendResetLinkToOffice } = require('./notify');
const { updateOrderStatus } = require('../orders/orders.service');
const { httpError } = require('../../utils/httpError');

// ---------- Kode 2FA login admin ----------

const OTP_TTL_MIN = 10;
const OTP_MAX_ATTEMPTS = 5;
const OTP_RESEND_SEC = 60;
const OTP_MAX_PER_HOUR = 5;

const hashCode = (userId, code) => crypto.createHmac('sha256', process.env.JWT_SECRET).update(`${userId}:${code}`).digest('hex');

/** Sembunyikan sebagian email: b***@gmail.com. */
function maskEmail(to) {
  const [u, d] = String(to).split('@');
  return `${u.slice(0, 1)}${'*'.repeat(Math.max(2, u.length - 1))}@${d}`;
}

/** Buat kode baru (kode lama otomatis tidak berlaku), kirim ke email akun, kembalikan info untuk layar. */
async function issueOtp(user, purpose, channel = 'EMAIL') {
  const destination = user.email;
  const now = Date.now();
  const recent = await prisma.otpCode.findMany({
    where: { userId: user.id, purpose, createdAt: { gte: new Date(now - 3600_000) } },
    orderBy: { createdAt: 'desc' },
    select: { createdAt: true },
  });
  if (recent[0] && now - recent[0].createdAt.getTime() < OTP_RESEND_SEC * 1000) {
    const wait = Math.ceil((OTP_RESEND_SEC * 1000 - (now - recent[0].createdAt.getTime())) / 1000);
    throw httpError(429, `Tunggu ${wait} detik sebelum meminta kode baru.`, { retryAfter: wait });
  }
  if (recent.length >= OTP_MAX_PER_HOUR) throw httpError(429, 'Terlalu banyak permintaan kode. Coba lagi 1 jam lagi.');

  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
  await prisma.$transaction([
    prisma.otpCode.updateMany({ where: { userId: user.id, purpose, usedAt: null }, data: { usedAt: new Date() } }),
    prisma.otpCode.create({
      data: { userId: user.id, purpose, channel, destination, codeHash: hashCode(user.id, code), expiresAt: new Date(now + OTP_TTL_MIN * 60_000) },
    }),
  ]);
  try {
    await sendOtp({ to: destination, code, name: user.name, ttlMin: OTP_TTL_MIN });
  } catch (err) {
    console.error('[OTP] gagal mengirim:', err.message);
    throw httpError(502, 'Email kode verifikasi gagal dikirim. Coba lagi sebentar lagi.');
  }
  return {
    channel,
    sentTo: maskEmail(destination),
    expiresInMin: OTP_TTL_MIN,
    resendInSec: OTP_RESEND_SEC,
    ...(exposeDevCode() ? { devCode: code } : {}),
  };
}

/** Cek kode; jika benar, tandai terpakai. Salah 5x = kode hangus. */
async function consumeOtp(userId, purpose, code) {
  const otp = await prisma.otpCode.findFirst({ where: { userId, purpose, usedAt: null }, orderBy: { createdAt: 'desc' } });
  if (!otp || otp.expiresAt < new Date()) throw httpError(400, 'Kode tidak berlaku atau sudah kedaluwarsa. Minta kode baru.', { code: 'Kode kedaluwarsa' });
  if (otp.attempts >= OTP_MAX_ATTEMPTS) throw httpError(400, 'Terlalu banyak percobaan. Minta kode baru.', { code: 'Minta kode baru' });
  const ok = crypto.timingSafeEqual(Buffer.from(otp.codeHash), Buffer.from(hashCode(userId, String(code).trim())));
  if (!ok) {
    const left = OTP_MAX_ATTEMPTS - otp.attempts - 1;
    await prisma.otpCode.update({ where: { id: otp.id }, data: { attempts: { increment: 1 }, ...(left <= 0 ? { usedAt: new Date() } : {}) } });
    throw httpError(400, left > 0 ? `Kode salah. Sisa ${left} percobaan.` : 'Kode salah 5 kali. Minta kode baru.', { code: 'Kode salah' });
  }
  await prisma.otpCode.update({ where: { id: otp.id }, data: { usedAt: new Date() } });
}

// ---------- Link sementara lupa kata sandi ----------
// Token acak 32 byte di link; database hanya menyimpan SHA-256-nya. Sekali pakai, berlaku 30 menit.
// Link dikirim ke email kantor (RESET_LINK_RECIPIENT), admin meneruskannya ke pemilik akun.

const RESET_TTL_MIN = Math.max(5, Math.min(1440, Number(process.env.RESET_LINK_TTL_MIN) || 30));
const RESET_RESEND_SEC = 120;
const RESET_MAX_PER_HOUR = 3;

const hashToken = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');
const isTokenShape = (token) => /^[A-Za-z0-9_-]{43}$/.test(String(token || ''));

/** Alamat halaman atur ulang di website. Token di bagian # supaya tidak ikut tercatat di log server / header Referer. */
function resetLinkFor(token) {
  const base = String(process.env.CLIENT_URL || 'http://localhost:5173').split(',')[0].trim().replace(/\/+$/, '');
  return `${base}/atur-ulang-sandi#token=${token}`;
}

/**
 * Buat link baru (link lama otomatis tidak berlaku) dan kirim ke email kantor.
 * Tidak melempar error batas waktu supaya jawaban ke peminta tetap sama (email tidak bisa ditebak).
 * @returns {{ sent: boolean, devLink?: string }}
 */
async function requestResetLink(user, ip) {
  const now = Date.now();
  const recent = await prisma.passwordResetToken.findMany({
    where: { userId: user.id, createdAt: { gte: new Date(now - 3600_000) } },
    orderBy: { createdAt: 'desc' },
    select: { createdAt: true },
  });
  if ((recent[0] && now - recent[0].createdAt.getTime() < RESET_RESEND_SEC * 1000) || recent.length >= RESET_MAX_PER_HOUR) {
    console.warn(`[security] link reset ditahan (terlalu sering) user=${user.id}`);
    return { sent: false };
  }

  const { record, link } = await createResetToken(user.id, { requestIp: ip });
  // Dikirim di latar belakang: jawaban untuk email terdaftar tidak boleh lebih lambat dari email yang tidak terdaftar.
  // Hasilnya dicatat di emailStatus; yang GAGAL muncul di panel admin (Pengguna → Lupa kata sandi).
  const delivered = sendResetLinkToOffice({ user, link, ttlMin: RESET_TTL_MIN, ip })
    .then((status) => prisma.passwordResetToken.update({ where: { id: record.id }, data: { emailStatus: status, emailError: null } }))
    .catch(async (err) => {
      console.error(`[link reset] GAGAL mengirim ke email kantor user=${user.id}:`, err.message);
      await prisma.passwordResetToken
        .update({ where: { id: record.id }, data: { emailStatus: 'FAILED', emailError: String(err.message || err).slice(0, 255) } })
        .catch(() => {});
    });
  console.warn(`[security] link reset dibuat user=${user.id}`);
  return { sent: true, delivered, ...(exposeDevCode() ? { devLink: link } : {}) };
}

/** Buat token baru; link lama milik akun ini yang belum dipakai otomatis hangus. */
async function createResetToken(userId, { requestIp = null, emailStatus = 'PENDING', createdById = null } = {}) {
  const token = crypto.randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + RESET_TTL_MIN * 60_000);
  const [, record] = await prisma.$transaction([
    prisma.passwordResetToken.updateMany({ where: { userId, usedAt: null, revokedAt: null }, data: { revokedAt: new Date() } }),
    prisma.passwordResetToken.create({
      data: { userId, tokenHash: hashToken(token), expiresAt, requestIp: requestIp ? String(requestIp).slice(0, 64) : null, emailStatus, createdById },
    }),
  ]);
  return { record, link: resetLinkFor(token), expiresAt };
}

/**
 * Admin membuat link dari panel, mis. karena email ke kantor gagal terkirim atau pemilik akun menelepon langsung.
 * Link TIDAK dikirim lewat email: ditampilkan sekali ke admin untuk diteruskan ke pemilik akun.
 * Akun admin lain tidak bisa diatur ulang dari sini (pakai halaman lupa kata sandi).
 */
async function adminCreateResetLink(admin, userId) {
  const user = await prisma.user.findUnique({ where: { id: Number(userId) || 0 } });
  if (!user || user.deletedAt) throw httpError(404, 'Akun tidak ditemukan.');
  if (user.role === 'ADMIN') throw httpError(403, 'Link untuk akun admin hanya bisa diminta lewat halaman lupa kata sandi.');
  if (!user.isActive) throw httpError(400, 'Akun ini sedang nonaktif. Aktifkan dulu sebelum membuat link.');
  const { link, expiresAt } = await createResetToken(user.id, { emailStatus: 'ADMIN', createdById: admin.id });
  console.warn(`[security] link reset dibuat admin=${admin.id} untuk user=${user.id}`);
  return { link, expiresAt, ttlMin: RESET_TTL_MIN, user: { id: user.id, name: user.name, email: user.email, phone: user.phone, role: user.role } };
}

/** Status link untuk panel admin. */
function resetState(r, now = new Date()) {
  if (r.usedAt) return 'USED';
  if (r.revokedAt) return 'REPLACED';
  if (r.expiresAt < now) return 'EXPIRED';
  return 'ACTIVE';
}

/** Riwayat permintaan lupa kata sandi (30 hari terakhir) untuk panel admin, terbaru di atas. */
async function adminListResetRequests({ failedOnly = false } = {}) {
  const since = new Date(Date.now() - 30 * 24 * 3600_000);
  const rows = await prisma.passwordResetToken.findMany({
    where: { createdAt: { gte: since }, ...(failedOnly ? { emailStatus: 'FAILED' } : {}) },
    orderBy: { createdAt: 'desc' },
    take: 100,
    select: {
      id: true, createdAt: true, expiresAt: true, usedAt: true, revokedAt: true, requestIp: true, emailStatus: true, emailError: true, createdById: true,
      user: { select: { id: true, name: true, email: true, phone: true, role: true, isActive: true, deletedAt: true } },
    },
  });
  const now = new Date();
  return rows.map(({ user, ...r }) => ({ ...r, state: resetState(r, now), user: { ...user, deleted: Boolean(user.deletedAt), deletedAt: undefined } }));
}

/** Jumlah email link yang gagal terkirim dan belum ditindaklanjuti (link masih bisa diganti admin). */
async function countFailedResetEmails() {
  const since = new Date(Date.now() - 24 * 3600_000);
  return prisma.passwordResetToken.count({ where: { emailStatus: 'FAILED', usedAt: null, revokedAt: null, createdAt: { gte: since } } });
}

/** Token → { record, user } yang masih sah, atau error 400 yang sama untuk semua kasus (salah, kedaluwarsa, terpakai). */
async function findValidResetToken(token) {
  const invalid = () => httpError(400, 'Link tidak berlaku, sudah dipakai, atau kedaluwarsa. Minta link baru.', { token: 'invalid' });
  if (!isTokenShape(token)) throw invalid();
  const record = await prisma.passwordResetToken.findUnique({ where: { tokenHash: hashToken(token) }, include: { user: true } });
  if (!record || record.usedAt || record.revokedAt || record.expiresAt < new Date()) throw invalid();
  const { user } = record;
  if (!user.isActive || user.deletedAt) throw invalid();
  return { record, user };
}

/** Info untuk halaman atur ulang: akun mana yang diatur (email disamarkan). */
async function checkResetToken(token) {
  const { record, user } = await findValidResetToken(token);
  return { name: user.name, email: maskEmail(user.email), expiresAt: record.expiresAt };
}

/** Pakai token: ganti kata sandi, semua link lain hangus, perangkat yang masih masuk otomatis keluar. */
async function resetPasswordWithToken(token, newPassword, assertPassword) {
  const { record, user } = await findValidResetToken(token);
  assertPassword?.(newPassword, user.email);
  // Tandai terpakai secara atomik: dua klik bersamaan tidak bisa sama-sama berhasil.
  const claimed = await prisma.passwordResetToken.updateMany({
    where: { id: record.id, usedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
    data: { usedAt: new Date() },
  });
  if (claimed.count !== 1) throw httpError(400, 'Link tidak berlaku, sudah dipakai, atau kedaluwarsa. Minta link baru.', { token: 'invalid' });
  await setPassword(user.id, newPassword);
  console.warn(`[security] kata sandi diatur ulang lewat link user=${user.id}`);
}

/** Simpan kata sandi baru dan naikkan versi kata sandi (token login lama tidak berlaku, link reset yang tersisa hangus). */
async function setPassword(userId, newPassword) {
  const [user] = await prisma.$transaction([
    prisma.user.update({
      where: { id: userId },
      data: { password: await bcrypt.hash(newPassword, 10), passwordChangedAt: new Date() },
    }),
    prisma.passwordResetToken.updateMany({ where: { userId, usedAt: null, revokedAt: null }, data: { revokedAt: new Date() } }),
  ]);
  return user;
}

// ---------- Hapus akun ----------

/** Pesanan yang menghalangi hapus akun. Pelanggan: sudah dibayar sampai berjalan. Driver: tugas yang belum selesai. */
const CUSTOMER_BLOCKING = ['PAID', 'CONFIRMED', 'ONGOING'];
const DRIVER_BLOCKING = ['CONFIRMED', 'ONGOING'];

async function deletionStatus(user) {
  const where =
    user.role === 'DRIVER'
      ? { driverId: user.id, status: { in: DRIVER_BLOCKING } }
      : { customerId: user.id, status: { in: CUSTOMER_BLOCKING } };
  const [blocking, pendingPayment] = await Promise.all([
    prisma.order.findMany({
      where,
      select: { id: true, orderCode: true, status: true, startTime: true, carType: { select: { name: true } } },
      orderBy: { startTime: 'asc' },
    }),
    user.role === 'CUSTOMER' ? prisma.order.count({ where: { customerId: user.id, status: 'WAITING_PAYMENT' } }) : 0,
  ]);
  return { canDelete: blocking.length === 0, blocking, pendingPayment };
}

/**
 * Soft delete: akun tidak bisa dipakai masuk lagi, data & riwayat tetap ada untuk admin.
 * Email diganti placeholder supaya email asli bisa dipakai daftar ulang.
 * @param {'SELF'|'ADMIN'} by siapa yang menghapus
 */
async function softDeleteUser(user, { reason, by }) {
  if (user.role === 'ADMIN') throw httpError(403, 'Akun admin tidak bisa dihapus.');
  if (user.deletedAt) throw httpError(409, 'Akun ini sudah dihapus.');

  const check = await deletionStatus(user);
  if (!check.canDelete) {
    const codes = check.blocking.map((o) => o.orderCode).join(', ');
    throw httpError(409, `Akun belum bisa dihapus karena masih ada pesanan aktif: ${codes}. Selesaikan atau batalkan dulu.`, { blocking: check.blocking });
  }

  // Tagihan yang belum dibayar dibatalkan supaya unit tidak tertahan.
  const unpaid = await prisma.order.findMany({ where: { customerId: user.id, status: 'WAITING_PAYMENT' }, select: { id: true } });
  for (const o of unpaid) {
    await updateOrderStatus(o.id, 'CANCELLED', { notes: by === 'ADMIN' ? 'Akun dihapus admin' : 'Akun dihapus pelanggan' });
  }

  const now = new Date();
  await prisma.$transaction([
    prisma.otpCode.deleteMany({ where: { userId: user.id } }),
    prisma.passwordResetToken.deleteMany({ where: { userId: user.id } }),
    prisma.driverProfile.updateMany({ where: { userId: user.id }, data: { isReady: false } }),
    prisma.user.update({
      where: { id: user.id },
      data: {
        isActive: false,
        deletedAt: now,
        deletedEmail: user.email,
        deleteReason: reason || null,
        deletedBy: by,
        email: `hapus-${user.id}-${now.getTime()}@akun-terhapus.invalid`,
        password: await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 10),
        passwordChangedAt: now,
      },
    }),
  ]);
  return { cancelledUnpaid: unpaid.length };
}

/** Akun yang boleh meminta link lupa kata sandi (aktif & belum dihapus), atau null. */
async function findActiveUserByEmail(email) {
  const user = await prisma.user.findUnique({ where: { email } });
  return user && user.isActive && !user.deletedAt ? user : null;
}

/** Tolak kata sandi baru yang sama dengan kata sandi sekarang. */
async function assertNewPasswordDiffers(userId, newPassword) {
  const current = await prisma.user.findUnique({ where: { id: userId }, select: { password: true } });
  if (await bcrypt.compare(newPassword, current.password)) {
    throw httpError(400, 'Kata sandi baru tidak boleh sama dengan yang lama.', { newPassword: 'Sama dengan kata sandi lama' });
  }
}

const findUser = (id, select) => prisma.user.findUnique({ where: { id }, ...(select ? { select } : {}) });

/** Cek kata sandi pemilik akun sebelum tindakan berbahaya (hapus akun). 400, bukan 401 (401 = logout otomatis). */
async function verifyOwnPassword(userId, password) {
  const user = await findUser(userId);
  if (!(await bcrypt.compare(password, user.password))) throw httpError(400, 'Kata sandi salah.', { password: 'Kata sandi salah' });
  return user;
}

module.exports = {
  findActiveUserByEmail,
  assertNewPasswordDiffers,
  findUser,
  verifyOwnPassword,
  RESET_TTL_MIN,
  httpError,
  issueOtp,
  consumeOtp,
  requestResetLink,
  adminCreateResetLink,
  adminListResetRequests,
  countFailedResetEmails,
  checkResetToken,
  resetPasswordWithToken,
  setPassword,
  deletionStatus,
  softDeleteUser,
};
