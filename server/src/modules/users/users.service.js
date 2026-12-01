// Manajemen pengguna oleh admin (Dev 1): logika & akses database. Validasi input ada di users.routes.js.
const bcrypt = require('bcryptjs');
const prisma = require('../../config/db');
const { softDeleteUser } = require('../account/account.service');
const { passwordProblem } = require('../../utils/password');
const { httpError } = require('../../utils/httpError');

/** Daftar pelanggan / driver (aktif atau terhapus) dengan tanda "pernah dihapus". */
async function listUsers({ role, q, deleted }) {
  const users = await prisma.user.findMany({
    where: {
      ...(role ? { role } : { role: { in: ['CUSTOMER', 'DRIVER'] } }),
      deletedAt: deleted ? { not: null } : null,
      ...(q && {
        OR: [
          { name: { contains: q } },
          { email: { contains: q } },
          { phone: { contains: q } },
          ...(deleted ? [{ deletedEmail: { contains: q } }] : []),
        ],
      }),
    },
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
      deletedAt: true,
      deletedEmail: true,
      deleteReason: true,
      deletedBy: true,
      documents: { where: { type: { in: ['KTP', 'SIM'] } }, select: { id: true, type: true, status: true } },
      driverProfile: { select: { approvalStatus: true, isReady: true, licenseNumber: true, lastLocationAt: true } },
      _count: { select: { customerOrders: true, driverOrders: true } },
    },
    orderBy: deleted ? { deletedAt: 'desc' } : { createdAt: 'desc' },
    take: 200,
  });

  // Tandai akun aktif yang email/HP-nya sama dengan akun yang pernah dihapus (mis. daftar ulang).
  let isPreviouslyDeleted = () => false;
  if (!deleted && users.length) {
    const emails = users.map((u) => u.email);
    const phones = users.map((u) => u.phone).filter(Boolean);
    const past = await prisma.user.findMany({
      where: { deletedAt: { not: null }, OR: [{ deletedEmail: { in: emails } }, ...(phones.length ? [{ phone: { in: phones } }] : [])] },
      select: { deletedEmail: true, phone: true },
    });
    const pastEmails = new Set(past.map((p) => p.deletedEmail));
    const pastPhones = new Set(past.map((p) => p.phone).filter(Boolean));
    isPreviouslyDeleted = (u) => pastEmails.has(u.email) || (u.phone && pastPhones.has(u.phone));
  }

  return users.map(({ _count, ...u }) => ({
    ...u,
    orderCount: u.role === 'DRIVER' ? _count.driverOrders : _count.customerOrders,
    ...(deleted ? {} : { previouslyDeleted: isPreviouslyDeleted(u) }),
  }));
}

/** Akun driver buatan admin langsung disetujui, jadi driver bisa langsung masuk. */
async function createDriver({ licenseNumber, password, ...data }) {
  const weak = passwordProblem(password, { email: data.email });
  if (weak) throw httpError(400, weak);

  const emailTaken = await prisma.user.findUnique({ where: { email: data.email }, select: { id: true } });
  if (emailTaken) throw httpError(409, 'Email sudah dipakai akun lain.');
  const simTaken = await prisma.driverProfile.findFirst({ where: { licenseNumber }, select: { id: true } });
  if (simTaken) throw httpError(409, 'No. SIM sudah terdaftar pada driver lain.');

  try {
    return await prisma.user.create({
      data: {
        ...data,
        password: await bcrypt.hash(password, 10),
        role: 'DRIVER',
        isActive: true,
        isApproved: true,
        driverProfile: { create: { licenseNumber, approvalStatus: 'APPROVED' } },
      },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        role: true,
        isActive: true,
        isApproved: true,
        createdAt: true,
        driverProfile: { select: { approvalStatus: true, isReady: true, licenseNumber: true } },
      },
    });
  } catch (err) {
    if (err?.code === 'P2002') throw httpError(409, 'Email sudah dipakai akun lain.');
    throw err;
  }
}

/** Blokir / aktifkan akun pelanggan atau driver. */
async function setActive(id, isActive) {
  const user = await prisma.user.findUnique({ where: { id }, select: { id: true, role: true, deletedAt: true } });
  if (!user) throw httpError(404, 'Pengguna tidak ditemukan.');
  if (user.role === 'ADMIN') throw httpError(403, 'Akun admin tidak bisa diblokir dari sini.');
  if (user.deletedAt) throw httpError(409, 'Akun ini sudah dihapus dan tidak bisa diaktifkan lagi.');

  const updated = await prisma.user.update({
    where: { id },
    data: { isActive },
    select: { id: true, name: true, isActive: true },
  });
  // Driver yang diblokir otomatis tidak lagi "siap jalan".
  if (!isActive && user.role === 'DRIVER') {
    await prisma.driverProfile.updateMany({ where: { userId: id }, data: { isReady: false } });
  }
  return updated;
}

/** Hapus akun (soft delete); ditolak bila masih ada pesanan aktif. */
async function deleteUser(id, reason) {
  const user = await prisma.user.findUnique({ where: { id } });
  if (!user) throw httpError(404, 'Pengguna tidak ditemukan.');
  return softDeleteUser(user, { reason, by: 'ADMIN' });
}

module.exports = { listUsers, createDriver, setActive, deleteUser };
