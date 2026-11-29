// Aturan siapa boleh melihat sebuah pesanan (dipakai Socket.IO dan tracking):
// ADMIN semua pesanan, CUSTOMER pesanan miliknya, DRIVER pesanan yang ditugaskan kepadanya.
const prisma = require('../config/db');

function canAccessOrder(user, order) {
  if (!user || !order) return false;
  if (user.role === 'ADMIN') return true;
  if (user.role === 'CUSTOMER') return order.customerId === Number(user.id);
  if (user.role === 'DRIVER') return order.driverId === Number(user.id);
  return false;
}

/** true jika `user` boleh mengakses pesanan `orderId`. */
async function userCanAccessOrder(user, orderId) {
  const id = Number(orderId);
  if (!Number.isInteger(id) || id <= 0) return false;
  if (user?.role === 'ADMIN') return true;
  const order = await prisma.order.findUnique({ where: { id }, select: { customerId: true, driverId: true } });
  return canAccessOrder(user, order);
}

/**
 * orderId yang dikirim driver bersama lokasinya, hanya jika pesanan itu memang tugasnya.
 * Selain itu null: lokasi tetap tersimpan sebagai posisi driver, tetapi tidak disiarkan ke pesanan lain.
 */
async function ownedDriverOrderId(driverId, orderId) {
  const id = Number(orderId);
  if (!orderId || !Number.isInteger(id) || id <= 0) return null;
  const order = await prisma.order.findUnique({ where: { id }, select: { driverId: true } });
  return order && order.driverId === Number(driverId) ? id : null;
}

/** Koordinat GPS yang masuk akal (lintang -90..90, bujur -180..180). */
const isValidCoord = (lat, lng) =>
  Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;

module.exports = { canAccessOrder, userCanAccessOrder, ownedDriverOrderId, isValidCoord };
