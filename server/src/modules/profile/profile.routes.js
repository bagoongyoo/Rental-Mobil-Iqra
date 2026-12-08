// Ubah profil sendiri, untuk semua peran (pelanggan, driver, admin):
// PATCH /api/profile   login   { name, phone, address? }  -> { user }
//
// Email tidak bisa diubah di sini: email dipakai untuk masuk dan menerima kode verifikasi (2FA / lupa
// kata sandi), jadi penggantiannya butuh alur verifikasi tersendiri.
// Aturan nama & telepon sama dengan pendaftaran (utils/identity).
const { Router } = require('express');
const { z } = require('zod');
const prisma = require('../../config/db');
const { requireAuth } = require('../../middleware/auth.middleware');
const { publicUserSelect } = require('../auth/auth.service');
const { zName, zPhone } = require('../../utils/identity');
const { httpError } = require('../../utils/httpError');

const router = Router();

const profileSchema = z.object({
  name: zName,
  phone: zPhone,
  // Alamat opsional; string kosong berarti dihapus.
  address: z
    .string()
    .trim()
    .max(255, 'Alamat maksimal 255 karakter.')
    .optional()
    .nullable()
    .transform((v) => (v ? v.replace(/\s+/g, ' ') : null)),
});

/** Validasi body; pesan error per kolom di `details` supaya form bisa menandai kolomnya. */
function parse(body) {
  const r = profileSchema.safeParse(body || {});
  if (r.success) return r.data;
  const details = {};
  for (const issue of r.error.issues) details[issue.path[0] ?? 'form'] ??= issue.message;
  throw httpError(400, r.error.issues[0]?.message || 'Data tidak valid.', details);
}

router.patch('/', requireAuth, async (req, res, next) => {
  try {
    const data = parse(req.body);
    const user = await prisma.user.update({ where: { id: req.user.id }, data, select: publicUserSelect });
    res.json({ success: true, message: 'Profil berhasil disimpan.', data: { user } });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
