// Ringkasan dashboard admin (Dev 1).
// GET /api/dashboard → angka ringkas, daftar tugas, pesanan terbaru, pengingat servis.
const { Router } = require('express');
const { requireAuth, requireRole } = require('../../middleware/auth.middleware');
const dashboard = require('./dashboard.service');

const router = Router();
router.use(requireAuth, requireRole('ADMIN'));

router.get('/', async (req, res) => {
  res.json({ success: true, data: await dashboard.summary() });
});

module.exports = router;
