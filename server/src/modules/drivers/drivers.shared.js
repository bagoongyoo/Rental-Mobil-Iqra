// Bagian bersama modul driver: lokasi penyimpanan foto, kompres WebP, dan cek akun driver aktif.
const fs = require('fs/promises');
const path = require('path');
const sharp = require('sharp');
const prisma = require('../../config/db');
const { httpError } = require('../../utils/httpError');

const DRIVER_STORAGE_DIR = path.join(__dirname, '../../../storage/drivers');
const CONDITION_STORAGE_DIR = path.join(__dirname, '../../../storage/condition-photos');
const MAX_CONDITION_PHOTO_BYTES = 1048576; // 1 MB

const CONDITION_SLOTS = [
  { key: 'front', field: 'frontPhoto', label: 'Tampak Depan' },
  { key: 'back', field: 'backPhoto', label: 'Tampak Belakang' },
  { key: 'left', field: 'leftPhoto', label: 'Sisi Kiri' },
  { key: 'right', field: 'rightPhoto', label: 'Sisi Kanan' },
];

/**
 * Kompres foto SIM / profil driver menjadi WebP dan simpan secara privat di server/storage/drivers/
 */
async function saveCompressedWebp(buffer, prefix) {
  if (!buffer) return null;
  await fs.mkdir(DRIVER_STORAGE_DIR, { recursive: true });
  const fileName = `${prefix}-${Date.now()}-${Math.round(Math.random() * 1e6)}.webp`;
  const fullPath = path.join(DRIVER_STORAGE_DIR, fileName);

  await sharp(buffer)
    .resize({ width: 1200, withoutEnlargement: true })
    .webp({ quality: 80 })
    .toFile(fullPath);

  return `storage/drivers/${fileName}`;
}

/**
 * Pastikan akun driver valid, tidak diblokir Admin (isActive = true), dan sudah disetujui (isApproved = true).
 * Terintegrasi langsung dengan status blokir/aktif dari Dev 1 (PATCH /api/users/:id/status)
 * maupun akun driver dari seed / POST /api/users/drivers / POST /api/auth/register.
 */
async function assertActiveApprovedDriver(driverUserId) {
  const user = await prisma.user.findUnique({
    where: { id: Number(driverUserId) },
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      address: true,
      role: true,
      isActive: true,
      isApproved: true,
      driverProfile: true,
    },
  });

  if (!user || user.role !== 'DRIVER') {
    throw httpError(404, 'Profil driver tidak ditemukan.');
  }

  if (!user.isActive) {
    throw httpError(403, 'Akun driver Anda sedang diblokir. Hubungi admin.');
  }

  const approvalStatus = user.driverProfile?.approvalStatus;
  if (!user.isApproved || (approvalStatus && approvalStatus !== 'APPROVED')) {
    const message =
      approvalStatus === 'REJECTED'
        ? 'Pendaftaran akun driver Anda ditolak oleh Admin.'
        : 'Akun driver Anda masih menunggu persetujuan admin.';
    throw httpError(403, message);
  }

  return user;
}

module.exports = {
  DRIVER_STORAGE_DIR,
  CONDITION_STORAGE_DIR,
  MAX_CONDITION_PHOTO_BYTES,
  CONDITION_SLOTS,
  saveCompressedWebp,
  assertActiveApprovedDriver,
};
