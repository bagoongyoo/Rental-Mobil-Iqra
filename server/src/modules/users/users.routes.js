// Manajemen pengguna (Dev 1), khusus admin.
// GET    /api/users?role=CUSTOMER|DRIVER&q=   daftar pelanggan / driver (tanpa akun terhapus)
// GET    /api/users?deleted=1&role=&q=        daftar akun terhapus (pelanggan + driver jika role kosong)
// PATCH  /api/users/:id/status { isActive }   blokir / aktifkan akun
// DELETE /api/users/:id { reason? }           hapus akun pelanggan / driver (soft delete)
// POST   /api/users/drivers                   admin membuat akun driver (langsung disetujui)
const { Router } = require('express');
const { z } = require('zod');
const { requireAuth, requireRole } = require('../../middleware/auth.middleware');
const { zPassword } = require('../../utils/password');
const { zName, zEmail, zPhone } = require('../../utils/identity');
const { httpError } = require('../../utils/httpError');
const svc = require('./users.service');

const router = Router();
router.use(requireAuth, requireRole('ADMIN'));

const listSchema = z.object({
  role: z.enum(['CUSTOMER', 'DRIVER']).optional(),
  q: z.string().trim().max(100).optional(),
  deleted: z.enum(['0', '1']).default('0'),
});

router.get('/', async (req, res) => {
  const parsed = listSchema.safeParse(req.query || {});
  if (!parsed.success) throw httpError(400, 'Filter tidak valid.');
  const deleted = parsed.data.deleted === '1';
  // Daftar aktif selalu per peran; daftar terhapus boleh gabungan pelanggan + driver.
  const role = parsed.data.role || (deleted ? undefined : 'CUSTOMER');
  res.json({ success: true, data: await svc.listUsers({ role, q: parsed.data.q, deleted }) });
});

const createDriverSchema = z.object({
  name: zName,
  email: zEmail,
  phone: zPhone,
  password: zPassword,
  licenseNumber: z.string().trim().min(5, 'No. SIM minimal 5 karakter').max(30),
  address: z.string().trim().max(255).optional(),
});

router.post('/drivers', async (req, res) => {
  const parsed = createDriverSchema.safeParse(req.body || {});
  if (!parsed.success) throw httpError(400, parsed.error.issues[0]?.message || 'Data tidak valid.');
  const driver = await svc.createDriver(parsed.data);
  res.status(201).json({ success: true, message: 'Akun driver dibuat dan bisa langsung masuk.', data: driver });
});

const userId = (req) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) throw httpError(400, 'ID pengguna tidak valid.');
  return id;
};

router.patch('/:id/status', async (req, res) => {
  const id = userId(req);
  const parsed = z.object({ isActive: z.boolean() }).safeParse(req.body || {});
  if (!parsed.success) throw httpError(400, 'isActive wajib bernilai true/false.');
  const updated = await svc.setActive(id, parsed.data.isActive);
  res.json({ success: true, message: updated.isActive ? 'Akun diaktifkan.' : 'Akun diblokir.', data: updated });
});

// Hapus akun pelanggan / driver. Ditolak jika masih ada pesanan aktif; tagihan belum dibayar dibatalkan.
router.delete('/:id', async (req, res) => {
  const id = userId(req);
  const parsed = z.object({ reason: z.string().trim().max(255).optional() }).safeParse(req.body || {});
  if (!parsed.success) throw httpError(400, 'Alasan maksimal 255 karakter.');
  const result = await svc.deleteUser(id, parsed.data.reason);
  res.json({ success: true, message: 'Akun dihapus. Data dan riwayatnya tetap tersimpan.', data: result });
});

module.exports = router;
