// Foto kondisi mobil (4 sisi) saat serah terima.
const fs = require('fs/promises');
const path = require('path');
const sharp = require('sharp');
const ordersService = require('../orders/orders.service');
const { httpError } = require('../../utils/httpError');
const { CONDITION_STORAGE_DIR, MAX_CONDITION_PHOTO_BYTES, CONDITION_SLOTS, assertActiveApprovedDriver } = require('./drivers.shared');

/**
 * Simpan 4 foto kondisi fisik kendaraan (Tampak Depan, Tampak Belakang, Sisi Kiri, Sisi Kanan)
 * dengan batas maksimal 1 MB (1.048.576 bytes) per foto.
 */
async function saveConditionPhotos(driverUserId, orderId, files = {}, { notes } = {}) {
  await assertActiveApprovedDriver(driverUserId);

  const order = await ordersService.getOrderById(orderId);
  if (order.driverId !== Number(driverUserId)) {
    throw httpError(403, 'Order ini tidak ditugaskan kepada Anda.');
  }

  if (!['CONFIRMED', 'ONGOING'].includes(order.status)) {
    throw httpError(400, `Unggah foto kondisi hanya berlaku untuk order berstatus CONFIRMED atau ONGOING (status saat ini: ${order.status}).`);
  }

  for (const slot of CONDITION_SLOTS) {
    const file = files?.[slot.field]?.[0];
    if (!file) {
      throw httpError(400, `Foto ${slot.label} wajib diunggah (4 sisi lengkap).`);
    }
    if (!file.mimetype?.startsWith('image/')) {
      throw httpError(400, `File ${slot.label} harus berupa gambar.`);
    }
    if (file.size > MAX_CONDITION_PHOTO_BYTES) {
      throw httpError(400, `Ukuran foto ${slot.label} melebihi batas maksimal 1 MB.`);
    }
  }

  const orderDir = path.join(CONDITION_STORAGE_DIR, `order-${order.id}`);
  await fs.mkdir(orderDir, { recursive: true });

  const photosMeta = {};
  for (const slot of CONDITION_SLOTS) {
    const file = files[slot.field][0];
    const fileName = `${slot.key}.webp`;
    const fullPath = path.join(orderDir, fileName);

    const info = await sharp(file.buffer)
      .rotate()
      .resize({ width: 1400, withoutEnlargement: true })
      .webp({ quality: 82 })
      .toFile(fullPath);

    photosMeta[slot.key] = {
      slot: slot.key,
      label: slot.label,
      fileName,
      size: info.size,
      originalSize: file.size,
    };
  }

  const metadata = {
    orderId: order.id,
    orderCode: order.orderCode,
    driverId: Number(driverUserId),
    notes: typeof notes === 'string' ? notes.trim() : '',
    uploadedAt: new Date().toISOString(),
    uploaded: true,
    photos: photosMeta,
  };

  await fs.writeFile(path.join(orderDir, 'meta.json'), JSON.stringify(metadata, null, 2), 'utf8');
  return metadata;
}

/**
 * Ambil metadata 4 foto kondisi fisik kendaraan untuk suatu order
 */
async function getConditionPhotos(requesterUser, orderId) {
  const order = await ordersService.getOrderById(orderId);
  if (requesterUser?.role === 'DRIVER' && order.driverId !== Number(requesterUser.id)) {
    throw httpError(403, 'Order ini tidak ditugaskan kepada Anda.');
  }

  const metaPath = path.join(CONDITION_STORAGE_DIR, `order-${order.id}`, 'meta.json');
  try {
    const raw = await fs.readFile(metaPath, 'utf8');
    return JSON.parse(raw);
  } catch {
    return {
      orderId: order.id,
      orderCode: order.orderCode,
      driverId: order.driverId,
      notes: '',
      uploadedAt: null,
      uploaded: false,
      photos: null,
    };
  }
}

/**
 * Ambil path absolut file foto kondisi per slot ('front' | 'back' | 'left' | 'right')
 */
async function getConditionPhotoFilePath(requesterUser, orderId, slotKey) {
  if (!CONDITION_SLOTS.some((s) => s.key === slotKey)) {
    throw httpError(400, 'Slot foto kondisi tidak valid.');
  }

  const order = await ordersService.getOrderById(orderId);
  if (requesterUser?.role === 'DRIVER' && order.driverId !== Number(requesterUser.id)) {
    throw httpError(403, 'Order ini tidak ditugaskan kepada Anda.');
  }

  const filePath = path.join(CONDITION_STORAGE_DIR, `order-${order.id}`, `${slotKey}.webp`);
  await fs.access(filePath).catch(() => {
    throw httpError(404, 'Foto kondisi belum tersedia.');
  });

  return filePath;
}

module.exports = {
  saveConditionPhotos,
  getConditionPhotos,
  getConditionPhotoFilePath,
};
