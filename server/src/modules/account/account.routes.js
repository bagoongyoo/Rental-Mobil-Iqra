// Keamanan akun untuk semua peran (admin, pelanggan, driver):
// GET    /api/account/otp-channels              publik  mode saluran kode (simulasi atau asli)
// POST   /api/account/forgot-password/otp       publik  { email, channel }  jawaban selalu sama agar email tidak bisa ditebak
// POST   /api/account/forgot-password/reset     publik  { email, code, newPassword }
// POST   /api/account/password/otp              login   { channel }  kirim kode ganti kata sandi
// POST   /api/account/password                  login   { code, newPassword }  balas token baru, perangkat lain keluar
// GET    /api/account/delete-check              pelanggan  { canDelete, blocking[], pendingPayment }
// DELETE /api/account                           pelanggan  { password, confirm: "HAPUS", reason? }  soft delete
// Admin menghapus akun pelanggan/driver lewat DELETE /api/users/:id (users.routes.js).
const { Router } = require('express');
const bcrypt = require('bcryptjs');
const { z } = require('zod');
const prisma = require('../../config/db');
const { requireAuth } = require('../../middleware/auth.middleware');
const { signToken, publicUserSelect } = require('../auth/auth.service');
const { otpModes } = require('./notify');
const svc = require('./account.service');
const { zPassword, passwordProblem } = require('../../utils/password');

const router = Router();
const { httpError } = svc;

const channel = z.enum(['EMAIL', 'WHATSAPP'], { message: 'Pilih email atau WhatsApp' });
// Min. 8 karakter, huruf + angka, bukan kata sandi umum (utils/password).
const newPassword = zPassword;

/** Tolak kata sandi baru yang memuat email pemilik akun. */
function assertPasswordForEmail(pw, userEmail) {
  const weak = passwordProblem(pw, { email: userEmail });
  if (weak) throw httpError(400, weak, { newPassword: weak });
}
const code = z.string().trim().regex(/^\d{6}$/, 'Kode berisi 6 angka');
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

router.get('/otp-channels', (_req, res) => {
  const m = otpModes();
  res.json({ success: true, data: { EMAIL: { simulate: m.EMAIL === 'simulate' }, WHATSAPP: { simulate: m.WHATSAPP === 'simulate' } } });
});

// ---------- Lupa kata sandi (belum login) ----------

const GENERIC_SENT = 'Jika email terdaftar, kode verifikasi sudah dikirim ke email atau WhatsApp akun tersebut.';

router.post('/forgot-password/otp', async (req, res) => {
  limitIp(req);
  const data = parse(z.object({ email, channel }), req.body);
  const user = await prisma.user.findUnique({ where: { email: data.email } });
  // Jawaban sama untuk email terdaftar / tidak, supaya daftar email pengguna tidak bisa ditebak.
  if (!user || !user.isActive || user.deletedAt) {
    return res.json({ success: true, message: GENERIC_SENT, data: { expiresInMin: svc.OTP_TTL_MIN, resendInSec: svc.OTP_RESEND_SEC } });
  }
  // WhatsApp dipilih tapi nomor kosong: tetap jawab umum agar tidak membocorkan isi profil.
  if (data.channel === 'WHATSAPP' && !user.phone) {
    return res.json({ success: true, message: GENERIC_SENT, data: { expiresInMin: svc.OTP_TTL_MIN, resendInSec: svc.OTP_RESEND_SEC } });
  }
  // Tujuan & saluran tidak ikut dibalas supaya jawaban sama persis dengan email yang tidak terdaftar.
  const { sentTo: _hidden, channel: _ch, ...info } = await svc.issueOtp(user, 'RESET_PASSWORD', data.channel);
  res.json({ success: true, message: GENERIC_SENT, data: info });
});

router.post('/forgot-password/reset', async (req, res) => {
  limitIp(req, 30);
  const data = parse(z.object({ email, code, newPassword }), req.body);
  assertPasswordForEmail(data.newPassword, data.email);
  const user = await prisma.user.findUnique({ where: { email: data.email } });
  if (!user || !user.isActive || user.deletedAt) throw httpError(400, 'Kode tidak berlaku atau sudah kedaluwarsa. Minta kode baru.', { code: 'Kode kedaluwarsa' });
  await svc.consumeOtp(user.id, 'RESET_PASSWORD', data.code);
  await svc.setPassword(user.id, data.newPassword);
  res.json({ success: true, message: 'Kata sandi berhasil diganti. Silakan masuk dengan kata sandi baru.' });
});

// ---------- Ganti kata sandi (sudah login) ----------

router.post('/password/otp', requireAuth, async (req, res) => {
  const data = parse(z.object({ channel }), req.body);
  res.json({ success: true, data: await svc.issueOtp(req.user, 'CHANGE_PASSWORD', data.channel) });
});

router.post('/password', requireAuth, async (req, res) => {
  const data = parse(z.object({ code, newPassword }), req.body);
  assertPasswordForEmail(data.newPassword, req.user.email);
  const current = await prisma.user.findUnique({ where: { id: req.user.id }, select: { password: true } });
  if (await bcrypt.compare(data.newPassword, current.password)) {
    throw httpError(400, 'Kata sandi baru tidak boleh sama dengan yang lama.', { newPassword: 'Sama dengan kata sandi lama' });
  }
  await svc.consumeOtp(req.user.id, 'CHANGE_PASSWORD', data.code);
  const updated = await svc.setPassword(req.user.id, data.newPassword);
  const user = await prisma.user.findUnique({ where: { id: updated.id }, select: publicUserSelect });
  // Perangkat lain otomatis keluar; perangkat ini dapat token baru.
  res.json({ success: true, message: 'Kata sandi berhasil diganti.', data: { token: signToken(updated), user } });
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
  const user = await prisma.user.findUnique({ where: { id: req.user.id } });
  // 400, bukan 401: 401 membuat aplikasi otomatis logout.
  if (!(await bcrypt.compare(data.password, user.password))) throw httpError(400, 'Kata sandi salah.', { password: 'Kata sandi salah' });
  await svc.softDeleteUser(user, { reason: data.reason, by: 'SELF' });
  res.json({ success: true, message: 'Akun berhasil dihapus.' });
});

module.exports = router;
