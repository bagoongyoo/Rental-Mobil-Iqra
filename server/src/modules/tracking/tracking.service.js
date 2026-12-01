const prisma = require('../../config/db');
const { getIO } = require('../../sockets');
const { ownedDriverOrderId, isValidCoord } = require('../../utils/orderAccess');
const { httpError } = require('../../utils/httpError');

/**
 * Simpan lokasi terakhir per driver (DriverProfile) dan riwayat ringkas per order (DriverLocationLog)
 */
async function recordDriverLocation(driverUserId, { orderId, lat, lng, accuracy = null, name = null }) {
  const parsedLat = Number(lat);
  const parsedLng = Number(lng);

  if (!isValidCoord(parsedLat, parsedLng)) {
    throw httpError(400, 'Koordinat latitude dan longitude wajib berupa angka yang valid.');
  }

  const now = new Date();
  // Lokasi hanya dikaitkan & disiarkan ke pesanan yang memang ditugaskan ke driver ini.
  const parsedOrderId = await ownedDriverOrderId(driverUserId, orderId);

  const [profile, logEntry] = await Promise.all([
    prisma.driverProfile.upsert({
      where: { userId: Number(driverUserId) },
      update: {
        lastLat: parsedLat,
        lastLng: parsedLng,
        lastLocationAt: now,
      },
      create: {
        userId: Number(driverUserId),
        licenseNumber: `SIM-${driverUserId}`,
        lastLat: parsedLat,
        lastLng: parsedLng,
        lastLocationAt: now,
      },
    }),
    prisma.driverLocationLog.create({
      data: {
        driverId: Number(driverUserId),
        orderId: parsedOrderId,
        lat: parsedLat,
        lng: parsedLng,
        recordedAt: now,
      },
    }),
  ]);

  const parsedAccuracy = accuracy != null && Number.isFinite(Number(accuracy)) ? Number(accuracy) : null;
  const locationUpdate = {
    driverId: Number(driverUserId),
    name,
    orderId: parsedOrderId,
    lat: parsedLat,
    lng: parsedLng,
    accuracy: parsedAccuracy,
    timestamp: now.toISOString(),
  };

  // Broadcast realtime via Socket.IO ke Admin dan ke pelanggan di room order terkait
  const io = getIO();
  if (io) {
    io.to('role:ADMIN').emit('driver:location:update', locationUpdate);
    if (parsedOrderId) {
      io.to(`order:${parsedOrderId}`).emit('driver:location:update', locationUpdate);
    }
  }

  return { profile, logEntry, locationUpdate };
}

/**
 * Ambil posisi terakhir semua driver aktif untuk peta Leaflet Admin
 */
async function getActiveDriversForAdminMap() {
  const drivers = await prisma.user.findMany({
    where: {
      role: 'DRIVER',
      isActive: true,
      isApproved: true,
    },
    select: {
      id: true,
      name: true,
      phone: true,
      driverProfile: true,
      driverOrders: {
        where: {
          status: { in: ['CONFIRMED', 'ONGOING'] },
        },
        include: {
          customer: { select: { id: true, name: true, phone: true } },
          carType: { select: { id: true, name: true } },
          carUnit: { select: { id: true, plateNumber: true, color: true } },
        },
        orderBy: { startTime: 'asc' },
        take: 1,
      },
    },
  });

  return drivers.map((d) => {
    const activeOrder = d.driverOrders[0] || null;
    return {
      driverId: d.id,
      name: d.name,
      phone: d.phone,
      isReady: d.driverProfile?.isReady || false,
      lat: d.driverProfile?.lastLat ?? null,
      lng: d.driverProfile?.lastLng ?? null,
      lastLocationAt: d.driverProfile?.lastLocationAt ?? null,
      activeOrder: activeOrder
        ? {
            id: activeOrder.id,
            orderCode: activeOrder.orderCode,
            status: activeOrder.status,
            customerName: activeOrder.customer?.name,
            carName: activeOrder.carType?.name,
            plateNumber: activeOrder.carUnit?.plateNumber,
            pickupAddress: activeOrder.pickupAddress,
          }
        : null,
    };
  });
}

/**
 * Ambil lokasi driver & riwayat koordinat ringkas untuk 1 order tertentu (dipakai Admin / Pelanggan)
 */
async function getOrderTracking(orderId, requesterUser = null) {
  const order = await prisma.order.findUnique({
    where: { id: Number(orderId) },
    include: {
      driver: {
        select: {
          id: true,
          name: true,
          phone: true,
          driverProfile: true,
        },
      },
      carType: { select: { id: true, name: true } },
      carUnit: { select: { id: true, plateNumber: true, color: true } },
      locationLogs: {
        orderBy: { recordedAt: 'desc' },
        take: 50,
      },
    },
  });

  if (!order) {
    throw httpError(404, 'Order tidak ditemukan.');
  }

  const notOwner =
    (requesterUser?.role === 'CUSTOMER' && order.customerId !== requesterUser.id) ||
    (requesterUser?.role === 'DRIVER' && order.driverId !== requesterUser.id);
  if (notOwner) {
    throw httpError(403, 'Anda tidak memiliki izin melihat lokasi order ini.');
  }

  return {
    orderId: order.id,
    orderCode: order.orderCode,
    status: order.status,
    carName: order.carType?.name || null,
    plateNumber: order.carUnit?.plateNumber || null,
    driver: order.driver
      ? {
          id: order.driver.id,
          name: order.driver.name,
          phone: order.driver.phone,
          lat: order.driver.driverProfile?.lastLat ?? null,
          lng: order.driver.driverProfile?.lastLng ?? null,
          lastLocationAt: order.driver.driverProfile?.lastLocationAt ?? null,
        }
      : null,
    history: order.locationLogs.map((l) => ({
      id: l.id,
      lat: l.lat,
      lng: l.lng,
      recordedAt: l.recordedAt,
    })),
  };
}

module.exports = {
  recordDriverLocation,
  getActiveDriversForAdminMap,
  getOrderTracking,
};
