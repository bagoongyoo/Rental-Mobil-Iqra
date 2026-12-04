const { Server } = require('socket.io');
const { userCanAccessOrder } = require('../utils/orderAccess');
const { authenticateToken } = require('../middleware/auth.middleware');

let ioInstance = null;

function isAllowedSocketOrigin(origin) {
  if (!origin) return true;
  const configuredOrigins = String(process.env.CLIENT_URL || 'http://localhost:5173')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  if (configuredOrigins.includes(origin)) return true;
  if (process.env.NODE_ENV !== 'production') {
    // Development: Vite (517x) atau website hasil build yang dilayani server ini sendiri (PORT, default 5000).
    const ownPort = String(process.env.PORT || 5000);
    const m = /^https?:\/\/(localhost|127\.0\.0\.1):(\d+)$/.exec(origin);
    return Boolean(m) && (/^517\d$/.test(m[2]) || m[2] === ownPort);
  }
  return false;
}

/**
 * Inisialisasi Socket.IO Server (Dev 3 - Realtime Lokasi Driver & Status Order)
 */
function initSocket(httpServer) {
  ioInstance = new Server(httpServer, {
    // Pesan socket hanya JSON kecil (lokasi, status); tolak kiriman besar.
    maxHttpBufferSize: 64 * 1024,
    cors: {
      origin: (origin, callback) => {
        if (isAllowedSocketOrigin(origin)) {
          return callback(null, true);
        }
        return callback(new Error(`Origin Socket.IO tidak diizinkan: ${origin}`));
      },
      methods: ['GET', 'POST'],
      credentials: true,
    },
  });

  // Middleware autentikasi JWT untuk koneksi Socket.IO (sinkron dengan status akun Dev 1)
  ioInstance.use(async (socket, next) => {
    try {
      const token =
        socket.handshake.auth?.token ||
        (socket.handshake.headers?.authorization?.startsWith('Bearer ')
          ? socket.handshake.headers.authorization.split(' ')[1]
          : null);

      if (!token) {
        return next(new Error('AUTH_REQUIRED: Token JWT diperlukan untuk koneksi Socket.IO'));
      }

      // Verifikasi yang sama dengan requireAuth (middleware/auth.middleware.js).
      const dbUser = await authenticateToken(token);
      if (dbUser.role === 'DRIVER' && !dbUser.isApproved) {
        return next(new Error('DRIVER_UNAPPROVED: Akun driver belum disetujui oleh Admin'));
      }

      socket.user = {
        id: dbUser.id,
        email: dbUser.email,
        role: dbUser.role,
        name: dbUser.name,
      };
      return next();
    } catch (err) {
      return next(new Error(`${err.code || 'AUTH_INVALID'}: ${err.code ? err.message : 'Token JWT tidak valid atau kedaluwarsa'}`));
    }
  });

  ioInstance.on('connection', (socket) => {
    const { id: userId, role } = socket.user;

    // Otomatis gabung ke room pribadi user dan room per role
    socket.join(`user:${userId}`);
    socket.join(`role:${role}`);

    // Pelanggan / Driver / Admin bergabung ke room spesifik order.
    // Hanya pemilik pesanan, driver yang ditugaskan, atau admin (lokasi driver bersifat pribadi).
    socket.on('order:join', async (orderId, ack) => {
      try {
        const allowed = await userCanAccessOrder(socket.user, orderId);
        if (allowed) socket.join(`order:${Number(orderId)}`);
        if (typeof ack === 'function') ack({ success: allowed });
      } catch (error) {
        console.error('[Socket order:join Error]:', error.message);
        if (typeof ack === 'function') ack({ success: false });
      }
    });

    socket.on('order:leave', (orderId) => {
      if (orderId) {
        socket.leave(`order:${orderId}`);
      }
    });

    // Driver mengirim lokasi GPS live (misal tiap 10 detik)
    // Batasi banjir data: lokasi dari satu driver paling cepat tiap 2 detik.
    let lastLocationAt = 0;
    socket.on('driver:location', async (payload, ack) => {
      try {
        const nowMs = Date.now();
        if (nowMs - lastLocationAt < 2000) {
          if (typeof ack === 'function') ack({ success: false, message: 'Terlalu sering, tunggu sebentar.' });
          return;
        }
        lastLocationAt = nowMs;
        if (role !== 'DRIVER') {
          if (typeof ack === 'function') ack({ success: false, message: 'Hanya driver yang dapat mengirim lokasi' });
          return;
        }

        // Simpan & siarkan lewat fungsi yang sama dengan endpoint REST (tracking.service), supaya
        // aturan validasi koordinat & kepemilikan pesanan hanya ditulis sekali.
        // require di dalam handler: tracking.service sendiri memakai getIO() dari file ini.
        const { recordDriverLocation } = require('../modules/tracking/tracking.service');
        const { orderId, lat, lng, accuracy } = payload || {};
        const { locationUpdate } = await recordDriverLocation(userId, { orderId, lat, lng, accuracy, name: socket.user.name });

        if (typeof ack === 'function') ack({ success: true, data: locationUpdate });
      } catch (error) {
        console.error('[Socket driver:location Error]:', error.message);
        if (typeof ack === 'function') ack({ success: false, message: error.message });
      }
    });

    socket.on('disconnect', () => {
      if (role === 'DRIVER') {
        ioInstance.to('role:ADMIN').emit('driver:offline', {
          driverId: Number(userId),
          name: socket.user.name || null,
          at: new Date().toISOString(),
        });
      }
    });
  });

  return ioInstance;
}

/**
 * Mengambil instance Socket.IO dari service/controller lain
 */
function getIO() {
  return ioInstance;
}

/**
 * Helper untuk broadcast perubahan status order secara realtime ke Pelanggan, Driver, dan Admin
 */
function emitOrderStatusUpdate(order) {
  if (!ioInstance || !order) return;

  const payload = {
    orderId: order.id,
    orderCode: order.orderCode,
    status: order.status,
    carUnitId: order.carUnitId || null,
    driverId: order.driverId || null,
    updatedAt: order.updatedAt || new Date().toISOString(),
    // Hanya data ringkas; client memuat ulang detail lewat API. Data internal seperti
    // driverProfile (nomor SIM, path file foto) dan email tidak ikut disiarkan.
    order: {
      id: order.id,
      orderCode: order.orderCode,
      status: order.status,
      startTime: order.startTime,
      endTime: order.endTime,
      cancelReason: order.cancelReason || null,
      carType: order.carType ? { id: order.carType.id, name: order.carType.name } : null,
      carUnit: order.carUnit ? { id: order.carUnit.id, plateNumber: order.carUnit.plateNumber, color: order.carUnit.color } : null,
      driver: order.driver ? { id: order.driver.id, name: order.driver.name, phone: order.driver.phone } : null,
      paymentStatus: order.payment?.status || null,
    },
  };

  ioInstance.to(`order:${order.id}`).emit('order:status:update', payload);
  if (order.customerId) {
    ioInstance.to(`user:${order.customerId}`).emit('order:status:update', payload);
  }
  if (order.driverId) {
    ioInstance.to(`user:${order.driverId}`).emit('order:status:update', payload);
  }
  ioInstance.to('role:ADMIN').emit('order:status:update', payload);
}

module.exports = {
  initSocket,
  getIO,
  emitOrderStatusUpdate,
};
