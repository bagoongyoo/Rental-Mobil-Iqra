const jwt = require('jsonwebtoken');
const prisma = require('../config/db');

/** Versi kata sandi: berubah tiap kata sandi diganti, ikut disimpan di token (klaim `pwd`). */
const passwordVersion = (user) => (user.passwordChangedAt ? new Date(user.passwordChangedAt).getTime() : 0);

function deny(res, status, message) {
  return res.status(status).json({ success: false, message });
}

/**
 * Middleware untuk memverifikasi token JWT dari header Authorization: Bearer <token>.
 * Data pengguna dibaca ulang dari database, jadi blokir, hapus akun, dan ganti kata sandi
 * langsung berlaku di semua perangkat tanpa menunggu token kedaluwarsa.
 */
async function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return deny(res, 401, 'Akses ditolak. Token autentikasi tidak ditemukan.');
  }

  let decoded;
  try {
    // Hanya HS256 yang diterima (mencegah token dengan algoritma lain/"none").
    decoded = jwt.verify(authHeader.split(' ')[1], process.env.JWT_SECRET, { algorithms: ['HS256'] });
  } catch {
    return deny(res, 401, 'Token tidak valid atau sudah kedaluwarsa.');
  }

  try {
    const user = await prisma.user.findUnique({
      where: { id: Number(decoded.id) },
      select: { id: true, email: true, role: true, name: true, phone: true, isActive: true, deletedAt: true, passwordChangedAt: true },
    });
    if (!user || user.deletedAt) return deny(res, 401, 'Akun tidak ditemukan atau sudah dihapus.');
    // Token yang dibuat sebelum kata sandi diganti tidak berlaku lagi (perangkat lain otomatis keluar).
    if ((decoded.pwd || 0) !== passwordVersion(user)) return deny(res, 401, 'Sesi berakhir karena kata sandi diganti. Silakan masuk lagi.');
    if (!user.isActive) return deny(res, 403, 'Akun Anda diblokir. Hubungi admin.');

    req.user = { id: user.id, email: user.email, role: user.role, name: user.name, phone: user.phone };
    return next();
  } catch (error) {
    return next(error);
  }
}

/**
 * Middleware untuk membatasi akses berdasarkan Role (ADMIN, CUSTOMER, DRIVER)
 * Contoh pemakaian: router.get('/admin-only', requireAuth, requireRole('ADMIN'), handler)
 */
function requireRole(...allowedRoles) {
  const roles = allowedRoles.flat();
  return (req, res, next) => {
    if (!req.user) {
      return deny(res, 401, 'Silakan login terlebih dahulu.');
    }
    if (!roles.includes(req.user.role)) {
      return deny(res, 403, 'Anda tidak memiliki izin untuk mengakses resource ini.');
    }
    return next();
  };
}

module.exports = {
  requireAuth,
  requireRole,
  passwordVersion,
};
