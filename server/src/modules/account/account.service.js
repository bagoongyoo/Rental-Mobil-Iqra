// Keamanan akun (dipindahkan dari versi Dev 2 ke struktur sekarang):
// kode verifikasi (OTP) untuk ganti / lupa kata sandi, dan hapus akun (soft delete).
const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const prisma = require('../../config/db');
const { exposeDevCode, sendOtp } = require('./notify');
const { updateOrderStatus } = require('../orders/orders.service');
const { httpError } = require('../../utils/httpError');

const OTP_TTL_MIN = 10;
const OTP_MAX_ATTEMPTS = 5;
const OTP_RESEND_SEC = 60;
const OTP_MAX_PER_HOUR = 5;


const hashCode = (userId, code) => crypto.createHmac('sha256', process.env.JWT_SECRET).update(`${userId}:${code}`).digest('hex');

/** Sembunyikan sebagian alamat tujuan: b***@gmail.com, 0812****7890. */
function maskDestination(channel, to) {
  if (channel === 'EMAIL') {
    const [u, d] = to.split('@');
    return `${u.slice(0, 1)}${'*'.repeat(Math.max(2, u.length - 1))}@${d}`;
  }
  const s = String(to).replace(/\s/g, '');
  return s.length > 6 ? `${s.slice(0, 4)}${'*'.repeat(Math.max(2, s.length - 8))}${s.slice(-4)}` : s;
}

function destinationFor(user, channel) {
  if (channel === 'EMAIL') return user.email;
  if (!user.phone) throw httpError(400, 'Nomor WhatsApp belum diisi di profil. Pakai email atau isi nomor HP dulu.');
  return user.phone;
}

/** Buat kode baru (kode lama otomatis tidak berlaku), kirim, kembalikan info untuk layar. */
async function issueOtp(user, purpose, channel) {
  const destination = destinationFor(user, channel);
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
    await sendOtp({ channel, to: destination, code, purpose, name: user.name, ttlMin: OTP_TTL_MIN });
  } catch (err) {
    console.error('[OTP] gagal mengirim:', err.message);
    throw httpError(502, channel === 'EMAIL' ? 'Email kode verifikasi gagal dikirim. Coba lagi atau pakai WhatsApp.' : 'WhatsApp kode verifikasi gagal dikirim. Coba lagi atau pakai email.');
  }
  return {
    channel,
    sentTo: maskDestination(channel, destination),
    expiresInMin: OTP_TTL_MIN,
    resendInSec: OTP_RESEND_SEC,
    ...(exposeDevCode(channel) ? { devCode: code } : {}),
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

/** Simpan kata sandi baru dan naikkan versi kata sandi (token lama tidak berlaku). */
async function setPassword(userId, newPassword) {
  return prisma.user.update({
    where: { id: userId },
    data: { password: await bcrypt.hash(newPassword, 10), passwordChangedAt: new Date() },
  });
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

/** Akun yang boleh menerima kode lupa kata sandi (aktif & belum dihapus), atau null. */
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
  OTP_TTL_MIN,
  OTP_RESEND_SEC,
  httpError,
  issueOtp,
  consumeOtp,
  setPassword,
  deletionStatus,
  softDeleteUser,
};
