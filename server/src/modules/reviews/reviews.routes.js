// Rating & ulasan (Dev 2).
//   GET   /api/reviews/summary              publik: rata-rata tiap tipe mobil
//   GET   /api/reviews/car-types/:id        publik: ringkasan + ulasan terbaru 1 tipe mobil
//   POST  /api/reviews                      CUSTOMER: beri / ubah ulasan pesanan selesai
//   GET   /api/reviews/driver/me            DRIVER: nilai rata-rata & ulasan terbaru untuk dirinya
//   GET   /api/reviews/admin                ADMIN: semua ulasan + ringkasan per driver
//   PATCH /api/reviews/:id/visibility       ADMIN: sembunyikan / tampilkan ulasan
const express = require('express');
const { z } = require('zod');
const { requireAuth, requireRole } = require('../../middleware/auth.middleware');
const { httpError } = require('../../utils/httpError');
const reviews = require('./reviews.service');

const router = express.Router();

function parse(schema, body) {
  const result = schema.safeParse(body || {});
  if (!result.success) throw httpError(400, result.error.issues[0]?.message || 'Data tidak valid.');
  return result.data;
}

const id = (v) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw httpError(400, 'ID tidak valid.');
  return n;
};

const rating = z.coerce.number({ message: 'Pilih jumlah bintang.' }).int().min(1, 'Pilih 1–5 bintang.').max(5, 'Pilih 1–5 bintang.');
const reviewSchema = z.object({
  orderId: z.coerce.number().int().positive(),
  carRating: rating,
  driverRating: rating.optional().nullable(),
  comment: z.string().trim().max(1000, 'Ulasan maksimal 1000 karakter.').optional().nullable(),
});

router.get('/summary', async (req, res) => {
  res.set('Cache-Control', 'public, max-age=60');
  res.json({ success: true, data: await reviews.carTypeSummaries() });
});

router.get('/car-types/:id', async (req, res) => {
  res.json({ success: true, data: await reviews.carTypeReviews(id(req.params.id), { limit: req.query.limit }) });
});

router.post('/', requireAuth, requireRole('CUSTOMER'), async (req, res) => {
  const data = parse(reviewSchema, req.body);
  const review = await reviews.upsertReview(req.user.id, data);
  res.status(201).json({ success: true, data: review, message: 'Terima kasih atas ulasan Anda!' });
});

router.get('/driver/me', requireAuth, requireRole('DRIVER'), async (req, res) => {
  res.json({ success: true, data: await reviews.driverSummary(req.user.id, { withLatest: true }) });
});

router.get('/admin', requireAuth, requireRole('ADMIN'), async (req, res) => {
  const { rating: r, hidden, q } = req.query;
  res.json({ success: true, data: await reviews.adminList({ rating: r, hidden, q: q ? String(q).slice(0, 80) : undefined }) });
});

router.patch('/:id/visibility', requireAuth, requireRole('ADMIN'), async (req, res) => {
  const { isHidden } = parse(z.object({ isHidden: z.boolean() }), req.body);
  res.json({ success: true, data: await reviews.setHidden(id(req.params.id), isHidden) });
});

module.exports = router;
