// Tugas driver: daftar tugas, status siap jalan, mulai & selesaikan tugas.
const prisma = require('../../config/db');
const ordersService = require('../orders/orders.service');
const trackingService = require('../tracking/tracking.service');
const { getIO } = require('../../sockets');
const { httpError } = require('../../utils/httpError');
const { assertActiveApprovedDriver } = require('./drivers.shared');
const { assertAttendanceForStatus } = require('./drivers.attendance.service');

/**
 * Ringkas metadata absensi pada tiap tugas driver agar frontend tahu progresnya
 * dan order SELF_DRIVE yang sudah serah terima kunci tampil dengan status khusus di Riwayat.
 */
function formatDriverTask(order) {
  const attendances = (order.attendances || []).map((a) => ({
    id: a.id,
    type: a.type,
    status: a.status,
    capturedAt: a.capturedAt,
    hasConditionPhoto: Boolean(a.conditionPhotoPath),
  }));
  const handoverRecord =
    order.serviceType === 'SELF_DRIVE'
      ? attendances.find((a) => a.type === 'PICKUP' && a.status !== 'REJECTED') || null
      : null;

  return {
    ...order,
    attendances,
    driverHandoverDone: Boolean(handoverRecord),
    driverHandoverAt: handoverRecord?.capturedAt || null,
  };
}

/**
 * Ambil daftar tugas driver (hari ini / aktif / riwayat).
 * Khusus SELF_DRIVE yang sudah mengunggah foto serah terima kunci (PICKUP tidak ditolak):
 * otomatis keluar dari 'today'/'active' dan masuk ke 'history' walaupun status order masih ONGOING.
 */
async function getDriverTasks(driverUserId, filter = 'today') {
  await assertActiveApprovedDriver(driverUserId);
  const where = {
    driverId: Number(driverUserId),
  };

  const selfDriveHandoverDoneCond = {
    serviceType: 'SELF_DRIVE',
    attendances: {
      some: {
        type: 'PICKUP',
        status: { not: 'REJECTED' },
      },
    },
  };

  if (filter === 'today') {
    const now = new Date();
    const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0);
    const endOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59);

    where.OR = [
      { status: { in: ['CONFIRMED', 'ONGOING'] } },
      {
        startTime: { lte: endOfDay },
        endTime: { gte: startOfDay },
      },
    ];
    where.NOT = selfDriveHandoverDoneCond;
  } else if (filter === 'active') {
    where.status = { in: ['CONFIRMED', 'ONGOING'] };
    where.NOT = selfDriveHandoverDoneCond;
  } else if (filter === 'history') {
    where.OR = [
      { status: { in: ['COMPLETED', 'CANCELLED'] } },
      {
        status: 'ONGOING',
        ...selfDriveHandoverDoneCond,
      },
    ];
  }

  const orders = await prisma.order.findMany({
    where,
    include: {
      customer: {
        select: { id: true, name: true, email: true, phone: true },
      },
      carType: true,
      carUnit: true,
      attendances: {
        select: { id: true, type: true, status: true, capturedAt: true, conditionPhotoPath: true },
      },
    },
    orderBy: filter === 'history' ? { updatedAt: 'desc' } : { startTime: 'asc' },
  });

  return orders.map(formatDriverTask);
}

/**
 * Ubah status "Siap Jalan" (isReady) pada panel driver.
 * Wajib memberikan izin lokasi GPS (gpsGranted === true dan koordinat lat/lng) sebelum bisa siap jalan!
 */
async function updateReadyStatus(driverUserId, { isReady, gpsGranted, lat, lng }) {
  await assertActiveApprovedDriver(driverUserId);

  if (isReady) {
    if (!gpsGranted || typeof Number(lat) !== 'number' || Number.isNaN(Number(lat)) || Number.isNaN(Number(lng))) {
      throw httpError(400, 'Izin lokasi (Geolocation GPS) wajib diaktifkan sebelum mengubah status menjadi "Siap Jalan".');
    }
  }

  const now = new Date();
  const profile = await prisma.driverProfile.upsert({
    where: { userId: Number(driverUserId) },
    create: {
      userId: Number(driverUserId),
      licenseNumber: `SIM-${driverUserId}`,
      approvalStatus: 'APPROVED',
      isReady: Boolean(isReady),
      ...(lat !== undefined && lng !== undefined
        ? {
            lastLat: Number(lat),
            lastLng: Number(lng),
            lastLocationAt: now,
          }
        : {}),
    },
    update: {
      isReady: Boolean(isReady),
      ...(lat !== undefined && lng !== undefined
        ? {
            lastLat: Number(lat),
            lastLng: Number(lng),
            lastLocationAt: now,
          }
        : {}),
    },
  });

  if (isReady && lat !== undefined && lng !== undefined) {
    await trackingService.recordDriverLocation(driverUserId, {
      lat: Number(lat),
      lng: Number(lng),
    });
  }

  const io = getIO();
  if (io) {
    io.to('role:ADMIN').emit('driver:status', {
      driverId: Number(driverUserId),
      isReady: profile.isReady,
      lat: profile.lastLat ?? null,
      lng: profile.lastLng ?? null,
      at: now.toISOString(),
    });
  }

  return profile;
}

/**
 * Driver menekan tombol "Mulai Tugas" / "Mulai Antar" (CONFIRMED → ONGOING).
 * - WITH_DRIVER: wajib izin lokasi (GPS) aktif & simpan titik awal live tracking setelah PICKUP + foto kondisi.
 * - SELF_DRIVE: wajib CHECK_IN (ambil kunci di pool) + foto kondisi; TIDAK memerlukan live GPS selama perjalanan antar.
 */
async function startTask(driverUserId, orderId, { gpsGranted, lat, lng } = {}) {
  await assertActiveApprovedDriver(driverUserId);

  const order = await ordersService.getOrderById(orderId);
  if (order.driverId !== Number(driverUserId)) {
    throw httpError(403, 'Order ini tidak ditugaskan kepada Anda.');
  }

  if (order.status !== 'CONFIRMED') {
    throw httpError(400, `Tugas hanya dapat dimulai jika berstatus CONFIRMED (status saat ini: ${order.status}).`);
  }

  const isSelfDrive = order.serviceType === 'SELF_DRIVE';
  const hasCoords =
    gpsGranted &&
    lat !== undefined &&
    lng !== undefined &&
    !Number.isNaN(Number(lat)) &&
    !Number.isNaN(Number(lng));

  if (!isSelfDrive && !hasCoords) {
    throw httpError(400, 'Tidak dapat memulai tugas: Anda wajib mengizinkan akses lokasi (GPS) terlebih dahulu.');
  }

  // Cek syarat absen + foto kondisi sesuai jenis layanan (WITH_DRIVER vs SELF_DRIVE).
  await assertAttendanceForStatus(order.id, 'ONGOING', order.serviceType);

  // Untuk WITH_DRIVER: simpan titik GPS awal keberangkatan agar live tracking aktif.
  // Untuk SELF_DRIVE: tidak perlu melacak GPS di perjalanan (GPS dipakai lagi saat penyerahan kunci ke client).
  if (!isSelfDrive && hasCoords) {
    await prisma.driverProfile.upsert({
      where: { userId: Number(driverUserId) },
      create: {
        userId: Number(driverUserId),
        licenseNumber: `SIM-${driverUserId}`,
        approvalStatus: 'APPROVED',
        isReady: true,
        lastLat: Number(lat),
        lastLng: Number(lng),
        lastLocationAt: new Date(),
      },
      update: {
        isReady: true,
        lastLat: Number(lat),
        lastLng: Number(lng),
        lastLocationAt: new Date(),
      },
    });

    await trackingService.recordDriverLocation(driverUserId, {
      orderId: order.id,
      lat: Number(lat),
      lng: Number(lng),
    });
  }

  return ordersService.updateOrderStatus(order.id, 'ONGOING');
}

/**
 * Driver menekan tombol "Selesai Tugas" (ONGOING → COMPLETED).
 * Khusus WITH_DRIVER: wajib absen jemput + absen pulang di pool.
 * Untuk SELF_DRIVE, tugas antar selesai saat foto serah terima kunci (order tetap ONGOING hingga Admin tutup).
 */
async function completeTask(driverUserId, orderId, { lat, lng, notes } = {}) {
  await assertActiveApprovedDriver(driverUserId);

  const order = await ordersService.getOrderById(orderId);
  if (order.driverId !== Number(driverUserId)) {
    throw httpError(403, 'Order ini tidak ditugaskan kepada Anda.');
  }

  if (order.serviceType === 'SELF_DRIVE') {
    throw httpError(400, 'Pesanan lepas kunci diselesaikan oleh Admin setelah mobil dikembalikan pelanggan.');
  }

  if (order.status !== 'ONGOING') {
    throw httpError(400, `Tugas hanya dapat diselesaikan jika sedang berstatus ONGOING (status saat ini: ${order.status}).`);
  }
  // Absen jemput + absen pulang di pool wajib sudah tersimpan di server.
  await assertAttendanceForStatus(order.id, 'COMPLETED', order.serviceType);

  if (lat !== undefined && lng !== undefined && !Number.isNaN(Number(lat)) && !Number.isNaN(Number(lng))) {
    await trackingService.recordDriverLocation(driverUserId, {
      orderId: order.id,
      lat: Number(lat),
      lng: Number(lng),
    });
  }

  // Catatan driver ditambahkan di bawah catatan pelanggan, tidak menimpanya.
  const driverNote = typeof notes === 'string' ? notes.trim().slice(0, 500) : '';
  return ordersService.updateOrderStatus(order.id, 'COMPLETED', {
    expectedStatus: 'ONGOING',
    notes: driverNote ? [order.notes, `Catatan driver: ${driverNote}`].filter(Boolean).join('\n') : undefined,
  });
}

module.exports = {
  getDriverTasks,
  updateReadyStatus,
  startTask,
  completeTask,
};
