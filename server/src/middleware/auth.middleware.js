const jwt = require('jsonwebtoken');
const prisma = require('../config/db');

/** Versi kata sandi: berubah tiap kata sandi diganti, ikut disimpan di token (klaim `pwd`). */
const passwordVersion = (user) => (user.passwordChangedAt ? new Date(user.passwordChangedAt).getTime() : 0);

function deny(res, status, message) {
  return res.status(status).json({ success: false, message });
}

/** Error autentikasi dengan kode (dipakai juga oleh Socket.IO, mis. "ACCOUNT_BLOCKED: ..."). */
function authError(status, code, message) {
  const err = new Error(message);
  err.statusCode = status;
  err.code = code;
  return err;
}

/**
 * Verifikasi token login dan baca ulang akun dari database. Dipakai requireAuth (HTTP) dan
 * Socket.IO, sehingga blokir, hapus akun, dan ganti kata sandi langsung berlaku di keduanya.
 * @returns akun { id, email, role, name, phone, isApproved }
 */
async function authenticateToken(token) {
  if (!token) throw authError(401, 'AUTH_REQUIRED', 'Akses ditolak. Token autentikasi tidak ditemukan.');
  let decoded;
  try {
    // Hanya HS256 yang diterima (mencegah token dengan algoritma lain/"none").
    decoded = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
  } catch {
    throw authError(401, 'AUTH_INVALID', 'Token tidak valid atau sudah kedaluwarsa.');
  }
  const user = await prisma.user.findUnique({
    where: { id: Number(decoded.id) },
    select: { id: true, email: true, role: true, name: true, phone: true, isActive: true, isApproved: true, deletedAt: true, passwordChangedAt: true },
  });
  if (!user || user.deletedAt) throw authError(401, 'AUTH_INVALID', 'Akun tidak ditemukan atau sudah dihapus.');
  // Token yang dibuat sebelum kata sandi diganti tidak berlaku lagi (perangkat lain otomatis keluar).
  if ((decoded.pwd || 0) !== passwordVersion(user)) throw authError(401, 'AUTH_INVALID', 'Sesi berakhir karena kata sandi diganti. Silakan masuk lagi.');
  if (!user.isActive) throw authError(403, 'ACCOUNT_BLOCKED', 'Akun Anda diblokir. Hubungi admin.');
  return { id: user.id, email: user.email, role: user.role, name: user.name, phone: user.phone, isApproved: user.isApproved };
}

/**
 * Middleware untuk memverifikasi token JWT dari header Authorization: Bearer <token>.
 */
async function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  try {
    const { isApproved: _a, ...user } = await authenticateToken(header.startsWith('Bearer ') ? header.slice(7) : null);
    req.user = user;
    return next();
  } catch (error) {
    if (error.code && error.statusCode) return deny(res, error.statusCode, error.message);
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
  authenticateToken,
  requireAuth,
  requireRole,
  passwordVersion,
};
