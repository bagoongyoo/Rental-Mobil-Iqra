// Absen driver per tugas (Dev 3):
// - WITH_DRIVER (2 tahap): absen jemput + foto kondisi mobil di lokasi (PICKUP) → absen pulang di pool (CHECK_OUT).
// - SELF_DRIVE diantar driver (2 tahap ketat): absen ambil kunci + foto kondisi mobil di pool (CHECK_IN)
//   → foto serah terima kunci bersama client + GPS & timestamp (PICKUP). Order tetap ONGOING sampai Admin tutup.
//
// Yang dijaga di SERVER (bukan di browser):
//   - foto absen wajib, diproses ulang ke WebP dan disimpan privat (storage/attendance/order-<id>/);
//   - urutan absen mengikuti jenis layanan & tetap anti-deadlock bila Admin telanjur mengubah status ke ONGOING;
//   - jarak ke pool / titik jemput / titik antar dihitung server dari koordinat yang dikirim; di luar radius ditolak;
//   - status tugas driver (mulai / selesai) baru boleh berubah bila absen yang dibutuhkan sudah ada.
// Yang TIDAK bisa dijamin server: kecocokan wajah & GPS asli (bisa dipalsukan aplikasi lain).
// Karena itu setiap absen berstatus PENDING sampai admin membandingkan foto absen dengan foto profil.
const fs = require('fs/promises');
const path = require('path');
const sharp = require('sharp');
const prisma = require('../../config/db');
const { httpError } = require('../../utils/httpError');
const { isValidCoord } = require('../../utils/orderAccess');
const { getIO } = require('../../sockets');
const { assertActiveApprovedDriver } = require('./drivers.shared');

const ATTENDANCE_DIR = path.join(__dirname, '../../../storage/attendance');
const TYPES = ['CHECK_IN', 'PICKUP', 'CHECK_OUT'];

function typeLabelFor(type, serviceType) {
  if (serviceType === 'SELF_DRIVE') {
    if (type === 'CHECK_IN') return 'Absen ambil kunci di pool';
    if (type === 'PICKUP') return 'Foto serah terima kunci';
    if (type === 'CHECK_OUT') return 'Absen pulang';
  }
  return { CHECK_IN: 'Absen masuk', PICKUP: 'Absen jemput', CHECK_OUT: 'Absen pulang' }[type] || 'Absen';
}

/** Jenis absen yang menyimpan foto kondisi mobil & odometer berdasarkan layanan order. */
function conditionAnchorType(serviceType) {
  return serviceType === 'SELF_DRIVE' ? 'CHECK_IN' : 'PICKUP';
}
// Toleransi akurasi GPS: titik di tepi radius tidak langsung ditolak karena GPS meleset beberapa meter.
const MAX_ACCURACY_SLACK_M = 50;

const num = (raw, fallback) => {
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
};

/** Titik pool & radius dari server/.env (POOL_*, PICKUP_RADIUS_METERS). Ini yang dipakai menolak / menerima. */
function getAttendanceConfig() {
  return {
    pool: {
      name: String(process.env.POOL_NAME || 'Pool Utama Rental Mobil Iqra Palu').trim(),
      lat: num(process.env.POOL_LAT, -0.8917),
      lng: num(process.env.POOL_LNG, 119.8707),
      radiusMeters: Math.max(20, num(process.env.POOL_RADIUS_METERS, 150)),
    },
    pickupRadiusMeters: Math.max(30, num(process.env.PICKUP_RADIUS_METERS, 200)),
  };
}

function distanceMeters(lat1, lng1, lat2, lng2) {
  const rad = (d) => (d * Math.PI) / 180;
  const a =
    Math.sin(rad(lat2 - lat1) / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
  return 2 * 6371000 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** Titik tujuan absen. PICKUP memakai pin pelanggan; null bila pelanggan hanya mengisi alamat. */
function targetFor(type, order, config = getAttendanceConfig()) {
  if (type === 'PICKUP') {
    if (order.pickupLat == null || order.pickupLng == null) return null;
    const label = order.serviceType === 'SELF_DRIVE' ? 'Titik serah terima kunci' : 'Titik jemput pelanggan';
    return { name: label, lat: order.pickupLat, lng: order.pickupLng, radiusMeters: config.pickupRadiusMeters };
  }
  return config.pool;
}

/** Field absen yang aman dikirim ke browser (tanpa path file di disk). */
function toPublic(a) {
  if (!a) return null;
  return {
    id: a.id,
    orderId: a.orderId,
    driverId: a.driverId,
    type: a.type,
    lat: a.lat,
    lng: a.lng,
    accuracy: a.accuracy,
    targetLat: a.targetLat,
    targetLng: a.targetLng,
    distanceMeters: a.distanceMeters,
    radiusMeters: a.radiusMeters,
    withinRadius: a.withinRadius,
    hasConditionPhoto: Boolean(a.conditionPhotoPath),
    odometerKm: a.odometerKm,
    notes: a.notes,
    status: a.status,
    reviewNote: a.reviewNote,
    reviewedAt: a.reviewedAt,
    reviewedBy: a.reviewedBy ? { id: a.reviewedBy.id, name: a.reviewedBy.name } : undefined,
    capturedAt: a.capturedAt,
    updatedAt: a.updatedAt,
  };
}

async function loadDriverOrder(driverId, orderId) {
  const id = Number(orderId);
  if (!Number.isInteger(id) || id <= 0) throw httpError(400, 'ID pesanan tidak valid.');
  const order = await prisma.order.findUnique({
    where: { id },
    select: { id: true, orderCode: true, status: true, driverId: true, serviceType: true, pickupLat: true, pickupLng: true },
  });
  if (!order) throw httpError(404, 'Pesanan tidak ditemukan.');
  if (order.driverId !== Number(driverId)) throw httpError(403, 'Pesanan ini tidak ditugaskan kepada Anda.');
  return order;
}

async function savePhoto(orderId, prefix, file) {
  if (!file?.buffer) throw httpError(400, 'Foto wajib diambil dari kamera.');
  if (!/^image\//.test(file.mimetype || '')) throw httpError(400, 'File harus berupa gambar.');
  const dir = path.join(ATTENDANCE_DIR, `order-${orderId}`);
  await fs.mkdir(dir, { recursive: true });
  const fileName = `${prefix}-${Date.now()}.webp`;
  try {
    // Diproses ulang: file bukan gambar ditolak, metadata EXIF (termasuk GPS kamera) terbuang.
    await sharp(file.buffer).rotate().resize({ width: 1280, withoutEnlargement: true }).webp({ quality: 80 }).toFile(path.join(dir, fileName));
  } catch {
    throw httpError(400, 'File bukan gambar yang valid.');
  }
  return `order-${orderId}/${fileName}`;
}

async function removeFile(relPath) {
  if (!relPath) return;
  const resolved = path.resolve(ATTENDANCE_DIR, relPath);
  if (resolved.startsWith(path.resolve(ATTENDANCE_DIR) + path.sep)) await fs.rm(resolved, { force: true });
}

/** Absen yang dianggap ada: tersimpan dan belum ditolak admin. */
const isValidRecord = (a) => Boolean(a) && a.status !== 'REJECTED';

/**
 * Rekam satu absen (atau ganti foto absen yang belum disetujui).
 * @param {{ type, lat, lng, accuracy, notes }} body
 */
async function recordAttendance(driverId, orderId, body = {}, file) {
  await assertActiveApprovedDriver(driverId);
  const type = String(body.type || '').toUpperCase();
  if (!TYPES.includes(type)) throw httpError(400, 'Jenis absen harus CHECK_IN, PICKUP, atau CHECK_OUT.');

  const lat = Number(body.lat);
  const lng = Number(body.lng);
  if (!isValidCoord(lat, lng)) throw httpError(400, 'Lokasi GPS wajib aktif saat absen.', { lat: 'GPS belum terkunci' });
  const accuracy = body.accuracy != null && body.accuracy !== '' && Number.isFinite(Number(body.accuracy)) ? Number(body.accuracy) : null;

  const order = await loadDriverOrder(driverId, orderId);
  const existing = await prisma.driverAttendance.findMany({ where: { orderId: order.id } });
  const byType = Object.fromEntries(existing.map((a) => [a.type, a]));
  const isSelfDrive = order.serviceType === 'SELF_DRIVE';
  const label = typeLabelFor(type, order.serviceType);

  // Urutan absen mengikuti jenis layanan & anti-deadlock bila Admin telanjur klik ONGOING.
  if (isSelfDrive) {
    if (type === 'CHECK_OUT') {
      throw httpError(409, 'Tugas antar lepas kunci selesai setelah serah terima kunci bersama client. Penutupan sewa dilakukan oleh Admin.');
    }
    if (type === 'CHECK_IN') {
      if (!['CONFIRMED', 'ONGOING'].includes(order.status)) {
        throw httpError(409, 'Absen ambil kunci di pool hanya bisa dilakukan saat pesanan Dikonfirmasi atau Berjalan.');
      }
      if (isValidRecord(byType.PICKUP)) {
        throw httpError(409, 'Serah terima kunci ke client sudah tercatat; absen ambil kunci di pool tidak bisa diubah.');
      }
    }
    if (type === 'PICKUP') {
      if (order.status !== 'ONGOING') {
        throw httpError(409, 'Klik "Mulai Antar" setelah absen ambil kunci & foto kondisi di pool terlebih dahulu.');
      }
      if (!isValidRecord(byType.CHECK_IN)) {
        throw httpError(409, 'Wajib lakukan absen ambil kunci di pool terlebih dahulu sebelum serah terima kunci ke client.');
      }
      if (!byType.CHECK_IN.conditionPhotoPath) {
        throw httpError(409, 'Ambil foto kondisi mobil di pool terlebih dahulu sebelum serah terima kunci ke client.');
      }
    }
  } else {
    // WITH_DRIVER: absen awal menyatu di PICKUP (lokasi jemput) + foto kondisi mobil → pulang di pool (CHECK_OUT).
    if (type === 'CHECK_IN') {
      throw httpError(409, 'Untuk layanan Dengan Driver, absen awal menyatu pada Absen Jemput di lokasi pelanggan.');
    }
    if (type === 'PICKUP') {
      if (!['CONFIRMED', 'ONGOING'].includes(order.status)) {
        throw httpError(409, 'Absen jemput hanya bisa dilakukan saat pesanan Dikonfirmasi atau Berjalan.');
      }
      if (isValidRecord(byType.CHECK_OUT)) {
        throw httpError(409, 'Absen pulang di pool sudah tercatat; absen jemput tidak bisa diganti.');
      }
    }
    if (type === 'CHECK_OUT') {
      if (order.status !== 'ONGOING') {
        throw httpError(409, 'Absen pulang hanya bisa saat perjalanan berlangsung.');
      }
      if (!isValidRecord(byType.PICKUP)) {
        throw httpError(409, 'Lakukan absen jemput di lokasi pelanggan terlebih dahulu.');
      }
    }
  }

  if (byType[type]?.status === 'APPROVED') {
    throw httpError(409, `${label} sudah disetujui admin dan tidak bisa diganti.`);
  }

  // Jarak dihitung server; di luar radius ditolak.
  const target = targetFor(type, order);
  let distance = null;
  let withinRadius = null;
  if (target) {
    distance = Math.round(distanceMeters(lat, lng, target.lat, target.lng));
    const slack = Math.min(accuracy ?? 0, MAX_ACCURACY_SLACK_M);
    withinRadius = distance - slack <= target.radiusMeters;
    if (!withinRadius) {
      throw httpError(422, `Anda berada ${distance} m dari ${target.name}. Absen hanya bisa dalam radius ${target.radiusMeters} m.`, {
        distanceMeters: distance,
        radiusMeters: target.radiusMeters,
      });
    }
  }

  const photoPath = await savePhoto(order.id, type.toLowerCase(), file);
  const data = {
    photoPath,
    lat,
    lng,
    accuracy,
    targetLat: target?.lat ?? null,
    targetLng: target?.lng ?? null,
    distanceMeters: distance,
    radiusMeters: target?.radiusMeters ?? null,
    withinRadius,
    notes: typeof body.notes === 'string' ? body.notes.trim().slice(0, 500) || null : null,
    // Foto baru = harus dicek admin lagi.
    status: 'PENDING',
    reviewNote: null,
    reviewedAt: null,
    reviewedById: null,
    capturedAt: new Date(),
  };

  const saved = await prisma.driverAttendance.upsert({
    where: { orderId_type: { orderId: order.id, type } },
    create: { orderId: order.id, driverId: Number(driverId), type, ...data },
    update: data,
  });
  if (byType[type]?.photoPath && byType[type].photoPath !== photoPath) await removeFile(byType[type].photoPath);

  getIO()?.to('role:ADMIN').emit('attendance:new', {
    id: saved.id,
    orderId: order.id,
    orderCode: order.orderCode,
    serviceType: order.serviceType,
    type,
    driverId: Number(driverId),
  });
  // Pada SELF_DRIVE, begitu foto serah terima kunci (PICKUP) tersimpan, tugas antar driver selesai
  // dan driver langsung bebas (order.status tetap ONGOING). Beri sinyal refresh ke driver & admin.
  if (isSelfDrive && type === 'PICKUP') {
    getIO()?.to(`user:${driverId}`).emit('booking:updated', { orderId: order.id, handoverCompleted: true });
    getIO()?.to('role:ADMIN').emit('booking:updated', { orderId: order.id, handoverCompleted: true });
  }
  return toPublic(saved);
}

/**
 * Foto kondisi mobil + odometer:
 * - SELF_DRIVE: ditempel ke CHECK_IN (ambil kunci di pool)
 * - WITH_DRIVER: ditempel ke PICKUP (absen jemput di lokasi pelanggan)
 */
async function recordCheckInCondition(driverId, orderId, body = {}, file) {
  await assertActiveApprovedDriver(driverId);
  const order = await loadDriverOrder(driverId, orderId);
  if (!['CONFIRMED', 'ONGOING'].includes(order.status)) {
    throw httpError(409, 'Foto kondisi mobil hanya bisa diunggah saat pesanan Dikonfirmasi atau Berjalan.');
  }

  const anchorType = conditionAnchorType(order.serviceType);
  const existing = await prisma.driverAttendance.findMany({ where: { orderId: order.id } });
  const byType = Object.fromEntries(existing.map((a) => [a.type, a]));

  if (order.serviceType === 'SELF_DRIVE' && isValidRecord(byType.PICKUP)) {
    throw httpError(409, 'Serah terima kunci sudah tercatat; foto kondisi mobil di pool tidak bisa diganti.');
  }
  if (order.serviceType === 'WITH_DRIVER' && isValidRecord(byType.CHECK_OUT)) {
    throw httpError(409, 'Absen pulang sudah tercatat; foto kondisi mobil tidak bisa diganti.');
  }

  const anchor = byType[anchorType];
  if (!isValidRecord(anchor)) {
    throw httpError(
      409,
      order.serviceType === 'SELF_DRIVE'
        ? 'Lakukan absen ambil kunci di pool terlebih dahulu.'
        : 'Lakukan absen jemput di lokasi pelanggan terlebih dahulu.'
    );
  }

  const odometer = body.odometerKm === '' || body.odometerKm == null ? null : Number(body.odometerKm);
  if (odometer != null && (!Number.isInteger(odometer) || odometer < 0 || odometer > 9_999_999)) {
    throw httpError(400, 'Odometer harus angka bulat (km).', { odometerKm: 'Angka tidak valid' });
  }

  const conditionPhotoPath = await savePhoto(order.id, 'condition', file);
  const saved = await prisma.driverAttendance.update({
    where: { id: anchor.id },
    data: {
      conditionPhotoPath,
      odometerKm: odometer,
      ...(typeof body.notes === 'string' ? { notes: body.notes.trim().slice(0, 500) || null } : {}),
    },
  });
  if (anchor.conditionPhotoPath) await removeFile(anchor.conditionPhotoPath);
  return toPublic(saved);
}

/** Absen satu pesanan + titik tujuan, untuk driver yang ditugaskan atau admin. */
async function getOrderAttendance(user, orderId) {
  const id = Number(orderId);
  if (!Number.isInteger(id) || id <= 0) throw httpError(400, 'ID pesanan tidak valid.');
  const order = await prisma.order.findUnique({
    where: { id },
    select: { id: true, orderCode: true, status: true, serviceType: true, driverId: true, pickupLat: true, pickupLng: true, pickupAddress: true },
  });
  if (!order) throw httpError(404, 'Pesanan tidak ditemukan.');
  if (user.role === 'DRIVER' && order.driverId !== Number(user.id)) throw httpError(403, 'Pesanan ini tidak ditugaskan kepada Anda.');

  const config = getAttendanceConfig();
  const records = await prisma.driverAttendance.findMany({
    where: { orderId: order.id },
    include: { reviewedBy: { select: { id: true, name: true } } },
  });
  const pickupRecord = records.find((r) => r.type === 'PICKUP');
  const pickup = targetFor('PICKUP', order, config);
  return {
    orderId: order.id,
    orderCode: order.orderCode,
    status: order.status,
    serviceType: order.serviceType,
    handoverCompleted: order.serviceType === 'SELF_DRIVE' && isValidRecord(pickupRecord),
    config: { pool: config.pool, pickup: pickup ? { ...pickup, address: order.pickupAddress } : null },
    records: Object.fromEntries(TYPES.map((t) => [t, toPublic(records.find((r) => r.type === t))])),
  };
}

/** Path foto absen di disk. kind: 'face' (foto wajah) atau 'condition' (foto kondisi mobil). */
async function getAttendancePhotoPath(user, attendanceId, kind = 'face') {
  const id = Number(attendanceId);
  if (!Number.isInteger(id) || id <= 0) throw httpError(400, 'ID absen tidak valid.');
  const a = await prisma.driverAttendance.findUnique({ where: { id } });
  if (!a) throw httpError(404, 'Absen tidak ditemukan.');
  if (user.role === 'DRIVER' && a.driverId !== Number(user.id)) throw httpError(403, 'Anda tidak memiliki akses ke foto ini.');
  const rel = kind === 'condition' ? a.conditionPhotoPath : a.photoPath;
  if (!rel) throw httpError(404, 'Foto belum tersedia.');
  const resolved = path.resolve(ATTENDANCE_DIR, rel);
  if (!resolved.startsWith(path.resolve(ATTENDANCE_DIR) + path.sep)) throw httpError(403, 'Path foto tidak valid.');
  await fs.access(resolved).catch(() => {
    throw httpError(404, 'File foto tidak ditemukan di penyimpanan.');
  });
  return resolved;
}

// ---------- Admin: antrian verifikasi ----------

async function listAttendanceForAdmin({ status = 'PENDING', type, driverId } = {}) {
  const s = String(status).toUpperCase();
  if (!['PENDING', 'APPROVED', 'REJECTED', 'ALL'].includes(s)) throw httpError(400, 'Status tidak valid.');
  const t = type ? String(type).toUpperCase() : null;
  if (t && !TYPES.includes(t)) throw httpError(400, 'Jenis absen tidak valid.');
  let dId = null;
  if (driverId != null && String(driverId).trim() !== '') {
    dId = Number(driverId);
    if (!Number.isInteger(dId) || dId <= 0) throw httpError(400, 'ID driver tidak valid.');
  }

  const items = await prisma.driverAttendance.findMany({
    where: {
      ...(s === 'ALL' ? {} : { status: s }),
      ...(t ? { type: t } : {}),
      ...(dId ? { driverId: dId } : {}),
    },
    include: {
      driver: { select: { id: true, name: true, phone: true, driverProfile: { select: { photoFilePath: true } } } },
      order: {
        select: {
          id: true,
          orderCode: true,
          status: true,
          serviceType: true,
          pickupAddress: true,
          customer: { select: { name: true } },
          carUnit: { select: { plateNumber: true } },
        },
      },
      reviewedBy: { select: { id: true, name: true } },
    },
    orderBy: { capturedAt: s === 'PENDING' ? 'asc' : 'desc' },
    take: 200,
  });

  return items.map((a) => ({
    ...toPublic(a),
    driver: { id: a.driver.id, name: a.driver.name, phone: a.driver.phone, hasProfilePhoto: Boolean(a.driver.driverProfile?.photoFilePath) },
    order: {
      id: a.order.id,
      orderCode: a.order.orderCode,
      status: a.order.status,
      serviceType: a.order.serviceType,
      pickupAddress: a.order.pickupAddress,
      customerName: a.order.customer?.name || null,
      plateNumber: a.order.carUnit?.plateNumber || null,
    },
  }));
}

async function reviewAttendance(adminId, attendanceId, { status, reviewNote } = {}) {
  const id = Number(attendanceId);
  if (!Number.isInteger(id) || id <= 0) throw httpError(400, 'ID absen tidak valid.');
  const s = String(status || '').toUpperCase();
  if (!['APPROVED', 'REJECTED'].includes(s)) throw httpError(400, 'Status harus APPROVED atau REJECTED.');
  const note = typeof reviewNote === 'string' ? reviewNote.trim().slice(0, 255) : '';
  if (s === 'REJECTED' && note.length < 3) throw httpError(400, 'Isi alasan penolakan (dilihat driver).', { reviewNote: 'Wajib diisi' });

  const existing = await prisma.driverAttendance.findUnique({ where: { id } });
  if (!existing) throw httpError(404, 'Absen tidak ditemukan.');

  const saved = await prisma.driverAttendance.update({
    where: { id },
    data: { status: s, reviewNote: note || null, reviewedAt: new Date(), reviewedById: Number(adminId) },
    include: {
      reviewedBy: { select: { id: true, name: true } },
      order: { select: { serviceType: true } },
    },
  });
  getIO()?.to(`user:${saved.driverId}`).emit('attendance:reviewed', {
    id: saved.id,
    orderId: saved.orderId,
    type: saved.type,
    status: s,
    reviewNote: note || null,
  });
  // Jika admin menolak bukti serah terima kunci SELF_DRIVE, tugas otomatis balik ke tab Aktif driver.
  if (saved.order?.serviceType === 'SELF_DRIVE' && saved.type === 'PICKUP') {
    getIO()?.to(`user:${saved.driverId}`).emit('booking:updated', { orderId: saved.orderId, handoverStatus: s });
  }
  return toPublic(saved);
}

// ---------- Syarat perubahan status tugas oleh driver ----------

/**
 * Syarat perubahan status tugas oleh driver:
 * - WITH_DRIVER:
 *     ONGOING   → wajib absen jemput (PICKUP) + foto kondisi mobil (pada PICKUP atau legacy CHECK_IN)
 *     COMPLETED → wajib absen jemput (PICKUP) + absen pulang di pool (CHECK_OUT)
 * - SELF_DRIVE (diantar driver):
 *     ONGOING   → wajib absen ambil kunci di pool (CHECK_IN) + foto kondisi mobil
 *     COMPLETED → ditutup oleh Admin saat mobil kembali (bukan oleh driver)
 */
async function assertAttendanceForStatus(orderId, nextStatus, serviceType = null) {
  if (!['ONGOING', 'COMPLETED'].includes(nextStatus)) return;
  let resolvedServiceType = serviceType;
  if (!resolvedServiceType) {
    const order = await prisma.order.findUnique({ where: { id: Number(orderId) }, select: { serviceType: true } });
    resolvedServiceType = order?.serviceType || 'WITH_DRIVER';
  }
  const records = await prisma.driverAttendance.findMany({ where: { orderId: Number(orderId) } });
  const byType = Object.fromEntries(records.map((a) => [a.type, a]));

  if (resolvedServiceType === 'SELF_DRIVE') {
    if (nextStatus === 'ONGOING') {
      if (!isValidRecord(byType.CHECK_IN)) {
        throw httpError(409, 'Pengantaran belum bisa dimulai: lakukan absen ambil kunci di pool terlebih dahulu.');
      }
      if (!byType.CHECK_IN.conditionPhotoPath) {
        throw httpError(409, 'Pengantaran belum bisa dimulai: ambil foto kondisi mobil di pool terlebih dahulu.');
      }
    }
    return;
  }

  if (nextStatus === 'ONGOING') {
    if (!isValidRecord(byType.PICKUP)) {
      throw httpError(409, 'Perjalanan belum bisa dimulai: lakukan absen jemput di lokasi pelanggan terlebih dahulu.');
    }
    const hasCondition = Boolean(byType.PICKUP.conditionPhotoPath || byType.CHECK_IN?.conditionPhotoPath);
    if (!hasCondition) {
      throw httpError(409, 'Perjalanan belum bisa dimulai: ambil foto kondisi mobil terlebih dahulu.');
    }
  }
  if (nextStatus === 'COMPLETED') {
    if (!isValidRecord(byType.PICKUP)) {
      throw httpError(409, 'Tugas belum bisa diselesaikan: absen jemput di lokasi pelanggan belum ada.');
    }
    if (!isValidRecord(byType.CHECK_OUT)) {
      throw httpError(409, 'Tugas belum bisa diselesaikan: lakukan absen pulang di pool terlebih dahulu.');
    }
  }
}

module.exports = {
  getAttendanceConfig,
  recordAttendance,
  recordCheckInCondition,
  getOrderAttendance,
  getAttendancePhotoPath,
  listAttendanceForAdmin,
  reviewAttendance,
  assertAttendanceForStatus,
};
