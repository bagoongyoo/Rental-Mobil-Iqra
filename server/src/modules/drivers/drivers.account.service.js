// Akun driver: pendaftaran, login, daftar & persetujuan oleh admin, profil, foto profil.
const fs = require('fs/promises');
const path = require('path');
const bcrypt = require('bcryptjs');
const prisma = require('../../config/db');
const { signToken } = require('../auth/auth.service');
const { passwordProblem, compareWithTiming } = require('../../utils/password');
const {
  NAME_MESSAGE, EMAIL_MESSAGE, PHONE_MESSAGE,
  normalizeName, isValidName, normalizeEmail, isValidEmail, normalizePhone,
} = require('../../utils/identity');
const { httpError } = require('../../utils/httpError');
const { DRIVER_STORAGE_DIR, saveCompressedWebp, assertActiveApprovedDriver } = require('./drivers.shared');

/**
 * Pendaftaran Driver Baru:
 * Data diri, nomor SIM, foto SIM, foto profil.
 * Akun dibuat dengan isApproved = false & approvalStatus = PENDING (aktif hanya setelah disetujui Admin).
 */
async function registerDriver(payload, files = {}) {
  const name = normalizeName(payload?.name);
  const email = normalizeEmail(payload?.email);
  const password = String(payload?.password || '');
  const phone = payload?.phone ? normalizePhone(payload.phone) : null;
  const address = payload?.address ? String(payload.address).trim() : null;
  const licenseNumber = String(payload?.licenseNumber || '').trim();

  if (!name || !email || !password || !licenseNumber) {
    throw httpError(400, 'Nama, email, password, dan nomor SIM (licenseNumber) wajib diisi.');
  }

  // Aturan data diri & kata sandi yang sama dengan pendaftaran pelanggan (utils/identity, utils/password).
  const invalid = !isValidName(name) ? NAME_MESSAGE
    : !isValidEmail(email) ? EMAIL_MESSAGE
      : payload?.phone && !phone ? PHONE_MESSAGE
        : passwordProblem(password, { email });
  if (invalid) {
    throw httpError(400, invalid);
  }

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    throw httpError(409, 'Email sudah terdaftar. Gunakan email lain.');
  }

  const simTaken = await prisma.driverProfile.findFirst({
    where: { licenseNumber },
    select: { id: true },
  });
  if (simTaken) {
    throw httpError(409, 'No. SIM sudah terdaftar pada driver lain.');
  }

  const hashedPassword = await bcrypt.hash(password, 10);
  const simBuffer = files.simPhoto?.[0]?.buffer || null;
  const photoBuffer = files.profilePhoto?.[0]?.buffer || null;

  const [simFilePath, photoFilePath] = await Promise.all([
    saveCompressedWebp(simBuffer, 'sim'),
    saveCompressedWebp(photoBuffer, 'driver-photo'),
  ]);

  const createdDriver = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        name,
        email,
        password: hashedPassword,
        phone,
        address,
        role: 'DRIVER',
        isActive: true,
        isApproved: false, // Wajib disetujui admin terlebih dahulu
        driverProfile: {
          create: {
            licenseNumber,
            simFilePath,
            photoFilePath,
            approvalStatus: 'PENDING',
            isReady: false,
          },
        },
      },
      include: {
        driverProfile: true,
      },
    });

    const docsToCreate = [];
    if (simFilePath) {
      docsToCreate.push({
        userId: user.id,
        type: 'SIM',
        filePath: simFilePath,
        status: 'PENDING',
      });
    }
    if (photoFilePath) {
      docsToCreate.push({
        userId: user.id,
        type: 'PHOTO',
        filePath: photoFilePath,
        status: 'PENDING',
      });
    }

    if (docsToCreate.length > 0) {
      await tx.userDocument.createMany({ data: docsToCreate });
    }

    return user;
  });

  const { password: _, ...safeUser } = createdDriver;
  return safeUser;
}

/**
 * Login khusus Driver:
 * Mendukung akun driver dari pendaftaran Dev 3, seed Dev 1 (driver@example.com / SEED_DRIVER_EMAIL),
 * pembuatan admin Dev 1 (POST /api/users/drivers), maupun pendaftaran Dev 1 (/api/auth/register).
 * Ditolak jika diblokir (isActive = false) atau belum disetujui Admin.
 */
async function loginDriver({ email, password }) {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  if (!normalizedEmail || !password) {
    throw httpError(400, 'Email dan password wajib diisi.');
  }

  const user = await prisma.user.findUnique({
    where: { email: normalizedEmail },
    include: { driverProfile: true },
  });

  // compareWithTiming: waktu jawab sama walau email tidak terdaftar / bukan driver.
  const usable = user && user.role === 'DRIVER' && !user.deletedAt;
  const isPasswordMatch = await compareWithTiming(password, usable ? user.password : null);
  if (!usable) {
    throw httpError(401, 'Email atau password driver tidak valid.');
  }

  if (!isPasswordMatch) {
    throw httpError(401, 'Email atau password driver tidak valid.');
  }

  if (!user.isActive) {
    throw httpError(403, 'Akun Anda diblokir. Hubungi admin.');
  }

  // Syarat wajib Dev 3: Login driver ditolak jika belum disetujui admin
  const approvalStatus = user.driverProfile?.approvalStatus;
  if (!user.isApproved || (approvalStatus && approvalStatus !== 'APPROVED')) {
    const status = approvalStatus || 'PENDING';
    const message =
      status === 'REJECTED'
        ? 'Pendaftaran akun driver Anda ditolak oleh Admin.'
        : 'Akun driver Anda masih menunggu persetujuan admin.';
    throw httpError(403, message);
  }

  // Jika akun driver berasal dari Dev 1 (/api/auth/register) dan sudah disetujui tanpa baris driverProfile, pastikan barisnya ada
  let driverProfile = user.driverProfile;
  if (!driverProfile) {
    driverProfile = await prisma.driverProfile.create({
      data: {
        userId: user.id,
        licenseNumber: `SIM-${user.id}`,
        approvalStatus: 'APPROVED',
        isReady: false,
      },
    });
  }

  // Token dibuat oleh fungsi yang sama dengan login umum (auth.service), isi token seragam.
  const token = signToken(user);

  // Jangan kirim data internal akun (hash, riwayat hapus akun) ke browser.
  const { password: _, passwordChangedAt: _pc, deletedAt: _d, deletedEmail: _de, deleteReason: _dr, deletedBy: _db, ...safeUser } = user;
  return {
    token,
    user: {
      ...safeUser,
      driverProfile,
    },
  };
}

/**
 * Daftar semua driver (untuk panel Admin melakukan verifikasi pendaftaran driver)
 */
async function listAllDrivers(filters = {}) {
  // Akun yang sudah dihapus tampil di tab "Akun terhapus" admin (GET /api/users?deleted=1), bukan di sini.
  const where = { role: 'DRIVER', deletedAt: null };
  if (filters.approvalStatus) {
    where.driverProfile = { approvalStatus: filters.approvalStatus };
  }

  return prisma.user.findMany({
    where,
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      address: true,
      role: true,
      isActive: true,
      isApproved: true,
      createdAt: true,
      driverProfile: true,
      documents: true,
    },
    orderBy: { createdAt: 'desc' },
  });
}

/**
 * Admin menyetujui atau menolak pendaftaran driver
 */
async function updateDriverApproval(driverUserId, { status, rejectionReason }) {
  const normalizedStatus = String(status || '').toUpperCase();
  if (!['APPROVED', 'REJECTED'].includes(normalizedStatus)) {
    throw httpError(400, 'Status persetujuan harus APPROVED atau REJECTED.');
  }

  const isApproved = normalizedStatus === 'APPROVED';

  const updated = await prisma.$transaction(async (tx) => {
    const user = await tx.user.update({
      where: { id: Number(driverUserId) },
      data: {
        isApproved,
        driverProfile: {
          upsert: {
            create: {
              licenseNumber: `SIM-${driverUserId}`,
              approvalStatus: normalizedStatus,
              isReady: false,
            },
            update: {
              approvalStatus: normalizedStatus,
              ...(isApproved ? {} : { isReady: false }),
            },
          },
        },
      },
      include: { driverProfile: true },
    });

    await tx.userDocument.updateMany({
      where: { userId: Number(driverUserId) },
      data: {
        status: normalizedStatus,
        rejectionReason: isApproved ? null : rejectionReason || null,
        verifiedAt: new Date(),
      },
    });

    return user;
  });

  const { password: _, ...safeUser } = updated;
  return safeUser;
}

/**
 * Ambil profil driver yang sedang login beserta status siap jalan
 */
async function getMyDriverProfile(driverUserId) {
  const user = await assertActiveApprovedDriver(driverUserId);
  if (!user.driverProfile) {
    const createdProfile = await prisma.driverProfile.create({
      data: {
        userId: user.id,
        licenseNumber: `SIM-${user.id}`,
        approvalStatus: 'APPROVED',
        isReady: false,
      },
    });
    return { ...user, driverProfile: createdProfile };
  }
  return user;
}

/**
 * Ambil path absolut foto profil driver yang tersimpan di server/storage/drivers/
 */
async function getDriverProfilePhotoPath(driverUserId) {
  const profile = await prisma.driverProfile.findUnique({
    where: { userId: Number(driverUserId) },
    select: { photoFilePath: true },
  });

  if (!profile?.photoFilePath) {
    throw httpError(404, 'Foto profil driver belum tersedia.');
  }

  const resolved = path.resolve(__dirname, '../../../', profile.photoFilePath);
  const allowedBase = path.resolve(DRIVER_STORAGE_DIR);
  if (!resolved.startsWith(allowedBase)) {
    throw httpError(403, 'Path foto profil tidak valid.');
  }

  await fs.access(resolved).catch(() => {
    throw httpError(404, 'File foto profil tidak ditemukan di penyimpanan.');
  });

  return resolved;
}

module.exports = {
  registerDriver,
  loginDriver,
  listAllDrivers,
  updateDriverApproval,
  getMyDriverProfile,
  getDriverProfilePhotoPath,
};
