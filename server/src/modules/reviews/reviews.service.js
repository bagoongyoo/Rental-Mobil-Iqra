// Rating & ulasan (Dev 2): pelanggan menilai mobil (dan driver bila pakai driver) setelah pesanan selesai.
// Aturan:
// - hanya pemilik pesanan, hanya status COMPLETED, 1 ulasan per pesanan;
// - bisa diubah sampai REVIEW_EDIT_DAYS hari setelah pesanan selesai;
// - ulasan yang disembunyikan admin tidak tampil publik dan tidak dihitung rata-rata.
const prisma = require('../../config/db');
const { httpError } = require('../../utils/httpError');

const REVIEW_EDIT_DAYS = 30;

/** "Budi Santoso" → "Budi S." supaya nama lengkap pelanggan tidak tampil publik. */
function maskName(name = '') {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'Pelanggan';
  return parts.length === 1 ? parts[0] : `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.`;
}

const round1 = (n) => (n == null ? null : Math.round(n * 10) / 10);

function publicReview(r) {
  return {
    id: r.id,
    carRating: r.carRating,
    driverRating: r.driverRating,
    comment: r.comment,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    customerName: maskName(r.customer?.name),
    packageType: r.order?.packageType || null,
    serviceType: r.order?.serviceType || null,
  };
}

/** Buat atau ubah ulasan untuk pesanan milik pelanggan. */
async function upsertReview(customerId, { orderId, carRating, driverRating, comment }) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: { id: true, customerId: true, carTypeId: true, driverId: true, serviceType: true, status: true, endTime: true, updatedAt: true, review: true },
  });
  if (!order || order.customerId !== customerId) throw httpError(404, 'Pesanan tidak ditemukan.');
  if (order.status !== 'COMPLETED') throw httpError(400, 'Ulasan bisa diberikan setelah pesanan selesai.');

  const finishedAt = new Date(Math.max(order.endTime.getTime(), order.updatedAt.getTime()));
  if (order.review && Date.now() - finishedAt.getTime() > REVIEW_EDIT_DAYS * 86400000) {
    throw httpError(400, `Ulasan hanya bisa diubah sampai ${REVIEW_EDIT_DAYS} hari setelah pesanan selesai.`);
  }

  const withDriver = order.serviceType === 'WITH_DRIVER' && order.driverId;
  if (withDriver && !driverRating) throw httpError(400, 'Beri juga nilai untuk driver Anda.');

  const data = {
    carRating,
    driverRating: withDriver ? driverRating : null,
    comment: comment ? comment : null,
  };
  return prisma.review.upsert({
    where: { orderId: order.id },
    create: { ...data, orderId: order.id, customerId, carTypeId: order.carTypeId, driverId: withDriver ? order.driverId : null },
    update: data,
  });
}

/** Rata-rata & jumlah ulasan setiap tipe mobil: { [carTypeId]: { average, count } }. */
async function carTypeSummaries() {
  const rows = await prisma.review.groupBy({
    by: ['carTypeId'],
    where: { isHidden: false },
    _avg: { carRating: true },
    _count: { _all: true },
  });
  return Object.fromEntries(rows.map((r) => [r.carTypeId, { average: round1(r._avg.carRating), count: r._count._all }]));
}

/** Ringkasan + ulasan terbaru satu tipe mobil (publik). */
async function carTypeReviews(carTypeId, { limit = 10 } = {}) {
  const where = { carTypeId, isHidden: false };
  const [agg, dist, reviews] = await Promise.all([
    prisma.review.aggregate({ where, _avg: { carRating: true }, _count: { _all: true } }),
    prisma.review.groupBy({ by: ['carRating'], where, _count: { _all: true } }),
    prisma.review.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: Math.min(Math.max(Number(limit) || 10, 1), 50),
      include: { customer: { select: { name: true } }, order: { select: { packageType: true, serviceType: true } } },
    }),
  ]);
  const distribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const d of dist) distribution[d.carRating] = d._count._all;
  return {
    average: round1(agg._avg.carRating),
    count: agg._count._all,
    distribution,
    reviews: reviews.map(publicReview),
  };
}

/** Nilai rata-rata seorang driver (untuk dashboard driver & panel admin). */
async function driverSummary(driverId, { withLatest = false } = {}) {
  const where = { driverId, isHidden: false, driverRating: { not: null } };
  const [agg, latest] = await Promise.all([
    prisma.review.aggregate({ where, _avg: { driverRating: true }, _count: { _all: true } }),
    withLatest
      ? prisma.review.findMany({
          where,
          orderBy: { createdAt: 'desc' },
          take: 5,
          include: { customer: { select: { name: true } }, order: { select: { packageType: true, serviceType: true } } },
        })
      : [],
  ]);
  return {
    average: round1(agg._avg.driverRating),
    count: agg._count._all,
    ...(withLatest ? { latest: latest.map(publicReview) } : {}),
  };
}

/** Admin: semua ulasan + ringkasan. */
async function adminList({ rating, hidden, q } = {}) {
  const where = {};
  if (rating) where.carRating = Number(rating);
  if (hidden === 'true') where.isHidden = true;
  if (hidden === 'false') where.isHidden = false;
  if (q) {
    where.OR = [
      { comment: { contains: q } },
      { order: { orderCode: { contains: q } } },
      { customer: { name: { contains: q } } },
      { carType: { name: { contains: q } } },
      { driver: { name: { contains: q } } },
    ];
  }
  const [reviews, overall, drivers] = await Promise.all([
    prisma.review.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: {
        customer: { select: { id: true, name: true, email: true } },
        driver: { select: { id: true, name: true } },
        carType: { select: { id: true, name: true } },
        order: { select: { id: true, orderCode: true, packageType: true, serviceType: true, startTime: true } },
      },
    }),
    prisma.review.aggregate({ where: { isHidden: false }, _avg: { carRating: true, driverRating: true }, _count: { _all: true } }),
    prisma.review.groupBy({
      by: ['driverId'],
      where: { isHidden: false, driverId: { not: null }, driverRating: { not: null } },
      _avg: { driverRating: true },
      _count: { _all: true },
    }),
  ]);
  const driverNames = await prisma.user.findMany({
    where: { id: { in: drivers.map((d) => d.driverId) } },
    select: { id: true, name: true },
  });
  const nameOf = Object.fromEntries(driverNames.map((d) => [d.id, d.name]));
  return {
    reviews,
    summary: {
      count: overall._count._all,
      carAverage: round1(overall._avg.carRating),
      driverAverage: round1(overall._avg.driverRating),
      drivers: drivers
        .map((d) => ({ driverId: d.driverId, name: nameOf[d.driverId] || '-', average: round1(d._avg.driverRating), count: d._count._all }))
        .sort((a, b) => b.average - a.average || b.count - a.count),
    },
  };
}

async function setHidden(id, isHidden) {
  const review = await prisma.review.findUnique({ where: { id } });
  if (!review) throw httpError(404, 'Ulasan tidak ditemukan.');
  return prisma.review.update({ where: { id }, data: { isHidden } });
}

module.exports = {
  REVIEW_EDIT_DAYS,
  maskName,
  upsertReview,
  carTypeSummaries,
  carTypeReviews,
  driverSummary,
  adminList,
  setHidden,
};
