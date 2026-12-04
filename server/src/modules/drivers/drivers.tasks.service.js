// Tugas driver: daftar tugas, status siap jalan, mulai & selesaikan tugas.
const prisma = require('../../config/db');
const ordersService = require('../orders/orders.service');
const trackingService = require('../tracking/tracking.service');
const { getIO } = require('../../sockets');
const { httpError } = require('../../utils/httpError');
const { assertActiveApprovedDriver } = require('./drivers.shared');
const { assertAttendanceForStatus } = require('./drivers.attendance.service');

/**
 * Ambil daftar tugas driver (hari ini / aktif / semua)
 */
async function getDriverTasks(driverUserId, filter = 'today') {
  await assertActiveApprovedDriver(driverUserId);
  const where = {
    driverId: Number(driverUserId),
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
  } else if (filter === 'active') {
    where.status = { in: ['CONFIRMED', 'ONGOING'] };
  } else if (filter === 'history') {
    where.status = { in: ['COMPLETED', 'CANCELLED'] };
  }

  return prisma.order.findMany({
    where,
    include: {
      customer: {
        select: { id: true, name: true, email: true, phone: true },
      },
      carType: true,
      carUnit: true,
    },
    orderBy: { startTime: 'asc' },
  });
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
 * Driver menekan tombol "Mulai Tugas" (CONFIRMED → ONGOING).
 * Syarat: Izin lokasi (GPS) wajib aktif & dikirimkan bersama koordinat awal.
 */
async function startTask(driverUserId, orderId, { gpsGranted, lat, lng }) {
  await assertActiveApprovedDriver(driverUserId);

  if (!gpsGranted || lat === undefined || lng === undefined || Number.isNaN(Number(lat)) || Number.isNaN(Number(lng))) {
    throw httpError(400, 'Tidak dapat memulai tugas: Anda wajib mengizinkan akses lokasi (GPS) terlebih dahulu.');
  }

  const order = await ordersService.getOrderById(orderId);
  if (order.driverId !== Number(driverUserId)) {
    throw httpError(403, 'Order ini tidak ditugaskan kepada Anda.');
  }

  if (order.status !== 'CONFIRMED') {
    throw httpError(400, `Tugas hanya dapat dimulai jika berstatus CONFIRMED (status saat ini: ${order.status}).`);
  }
  // Absen masuk di pool + foto kondisi mobil wajib sudah tersimpan di server.
  await assertAttendanceForStatus(order.id, 'ONGOING');

  // Pastikan status driver siap jalan & simpan titik GPS awal keberangkatan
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

  return ordersService.updateOrderStatus(order.id, 'ONGOING');
}

/**
 * Driver menekan tombol "Selesai Tugas" (ONGOING → COMPLETED).
 */
async function completeTask(driverUserId, orderId, { lat, lng, notes } = {}) {
  await assertActiveApprovedDriver(driverUserId);

  const order = await ordersService.getOrderById(orderId);
  if (order.driverId !== Number(driverUserId)) {
    throw httpError(403, 'Order ini tidak ditugaskan kepada Anda.');
  }

  if (order.status !== 'ONGOING') {
    throw httpError(400, `Tugas hanya dapat diselesaikan jika sedang berstatus ONGOING (status saat ini: ${order.status}).`);
  }
  // Absen jemput + absen pulang di pool wajib sudah tersimpan di server.
  await assertAttendanceForStatus(order.id, 'COMPLETED');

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
