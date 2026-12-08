// Keamanan akun untuk semua peran (admin, pelanggan, driver):
// POST   /api/account/forgot-password             publik  { email }  link sementara dikirim ke email KANTOR (RESET_LINK_RECIPIENT),
//                                                          admin meneruskannya ke pemilik akun. Jawaban selalu sama agar email tidak bisa ditebak.
// POST   /api/account/reset-password/check        publik  { token }  { name, email (disamarkan), expiresAt }
// POST   /api/account/reset-password              publik  { token, newPassword }  link sekali pakai, perangkat lain keluar
// POST   /api/account/password                    login   { oldPassword, newPassword }  balas token baru, perangkat lain keluar
// GET    /api/account/delete-check                pelanggan  { canDelete, blocking[], pendingPayment }
// DELETE /api/account                             pelanggan  { password, confirm: "HAPUS", reason? }  soft delete
// GET    /api/account/admin/reset-requests         admin   riwayat lupa kata sandi 30 hari + status email kantor (SMTP)
// POST   /api/account/admin/reset-link             admin   { userId }  buat link baru, ditampilkan SEKALI ke admin (tanpa email)
// Admin menghapus akun pelanggan/driver lewat DELETE /api/users/:id (users.routes.js).
const { Router } = require('express');
const { z } = require('zod');
const { requireAuth, requireRole } = require('../../middleware/auth.middleware');
const { signToken, publicUserSelect } = require('../auth/auth.service');
const svc = require('./account.service');
const { smtpStatus } = require('./notify');
const { zPassword, passwordProblem } = require('../../utils/password');

const router = Router();
const { httpError } = svc;

// Min. 8 karakter, huruf + angka, bukan kata sandi umum (utils/password).
const newPassword = zPassword;

/** Tolak kata sandi baru yang memuat email pemilik akun. */
function assertPasswordForEmail(pw, userEmail) {
  const weak = passwordProblem(pw, { email: userEmail });
  if (weak) throw httpError(400, weak, { newPassword: weak });
}
const token = z.string().trim().min(1, 'Link tidak lengkap');
const email = z.string().trim().toLowerCase().email('Email tidak valid');

/** Validasi body; pesan error per kolom dikirim di `details` supaya form bisa menandai kolomnya. */
function parse(schema, body) {
  const r = schema.safeParse(body || {});
  if (r.success) return r.data;
  const details = {};
  for (const issue of r.error.issues) details[issue.path[0] ?? 'form'] ??= issue.message;
  throw httpError(400, r.error.issues[0]?.message || 'Data tidak valid.', details);
}

/** Batas sederhana per IP untuk endpoint publik. Hilang saat server restart, cukup untuk skala kecil. */
const ipHits = new Map();
function limitIp(req, max = 10, windowMs = 3600_000) {
  const now = Date.now();
  const hits = (ipHits.get(req.ip) || []).filter((t) => now - t < windowMs);
  if (hits.length >= max) throw httpError(429, 'Terlalu banyak permintaan dari perangkat ini. Coba lagi nanti.');
  hits.push(now);
  ipHits.set(req.ip, hits);
}

// ---------- Lupa kata sandi (belum login) ----------

const GENERIC_SENT =
  'Permintaan terkirim ke admin Rental Mobil Iqra. Jika email terdaftar, admin akan menghubungi nomor HP atau email akun untuk mengirim link atur ulang kata sandi.';

router.post('/forgot-password', async (req, res) => {
  limitIp(req);
  const data = parse(z.object({ email }), req.body);
  const user = await svc.findActiveUserByEmail(data.email);
  // Jawaban sama untuk email terdaftar / tidak, supaya daftar email pengguna tidak bisa ditebak.
  const base = { expiresInMin: svc.RESET_TTL_MIN };
  if (!user) return res.json({ success: true, message: GENERIC_SENT, data: base });
  const { devLink } = await svc.requestResetLink(user, req.ip);
  res.json({ success: true, message: GENERIC_SENT, data: { ...base, ...(devLink ? { devLink } : {}) } });
});

router.post('/reset-password/check', async (req, res) => {
  limitIp(req, 30);
  const data = parse(z.object({ token }), req.body);
  res.json({ success: true, data: await svc.checkResetToken(data.token) });
});

router.post('/reset-password', async (req, res) => {
  limitIp(req, 30);
  const data = parse(z.object({ token, newPassword }), req.body);
  await svc.resetPasswordWithToken(data.token, data.newPassword, assertPasswordForEmail);
  res.json({ success: true, message: 'Kata sandi berhasil diganti. Silakan masuk dengan kata sandi baru.' });
});

// ---------- Ganti kata sandi (sudah login) ----------

router.post('/password', requireAuth, async (req, res) => {
  const data = parse(z.object({ oldPassword: z.string().min(1, 'Masukkan kata sandi lama'), newPassword }), req.body);
  try {
    await svc.verifyOwnPassword(req.user.id, data.oldPassword);
  } catch {
    console.warn(`[security] ganti sandi: kata sandi lama salah user=${req.user.id}`);
    throw httpError(400, 'Kata sandi lama salah.', { oldPassword: 'Kata sandi lama salah' });
  }
  assertPasswordForEmail(data.newPassword, req.user.email);
  await svc.assertNewPasswordDiffers(req.user.id, data.newPassword);
  const updated = await svc.setPassword(req.user.id, data.newPassword);
  const user = await svc.findUser(updated.id, publicUserSelect);
  // Perangkat lain otomatis keluar; perangkat ini dapat token baru.
  res.json({ success: true, message: 'Kata sandi berhasil diganti.', data: { token: signToken(updated), user } });
});

// ---------- Admin: tindak lanjut lupa kata sandi ----------
// Cadangan bila email ke kantor gagal terkirim, atau pemilik akun menghubungi admin langsung.

router.get('/admin/reset-requests', requireAuth, requireRole('ADMIN'), async (req, res) => {
  const failedOnly = req.query.status === 'FAILED';
  const [items, failed24h] = await Promise.all([svc.adminListResetRequests({ failedOnly }), svc.countFailedResetEmails()]);
  res.json({ success: true, data: { email: smtpStatus(), failed24h, items } });
});

router.post('/admin/reset-link', requireAuth, requireRole('ADMIN'), async (req, res) => {
  const data = parse(z.object({ userId: z.coerce.number().int().positive('Akun tidak valid') }), req.body);
  const result = await svc.adminCreateResetLink(req.user, data.userId);
  res.json({ success: true, message: 'Link dibuat. Teruskan hanya ke pemilik akun.', data: result });
});

// ---------- Hapus akun sendiri (khusus pelanggan) ----------

function customerOnly(req) {
  if (req.user.role !== 'CUSTOMER') throw httpError(403, 'Hanya akun pelanggan yang bisa dihapus sendiri. Hubungi admin.');
}

router.get('/delete-check', requireAuth, async (req, res) => {
  customerOnly(req);
  res.json({ success: true, data: await svc.deletionStatus(req.user) });
});

router.delete('/', requireAuth, async (req, res) => {
  customerOnly(req);
  const data = parse(
    z.object({
      password: z.string().min(1, 'Masukkan kata sandi'),
      confirm: z.string().trim().refine((v) => v.toUpperCase() === 'HAPUS', 'Ketik HAPUS untuk konfirmasi'),
      reason: z.string().trim().max(255).optional(),
    }),
    req.body,
  );
  const user = await svc.verifyOwnPassword(req.user.id, data.password);
  await svc.softDeleteUser(user, { reason: data.reason, by: 'SELF' });
  res.json({ success: true, message: 'Akun berhasil dihapus.' });
});

module.exports = router;
