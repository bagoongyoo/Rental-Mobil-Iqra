// Helper dashboard driver (dipakai halaman & komponen di folder ini).
import { MAX_CONDITION_PHOTO_BYTES } from '../api/driverApi';

export const PHOTO_SLOTS = [
  { key: 'front', formField: 'frontPhoto' },
  { key: 'back', formField: 'backPhoto' },
  { key: 'left', formField: 'leftPhoto' },
  { key: 'right', formField: 'rightPhoto' },
];

export const STATUS_TONE = { CONFIRMED: 'blue', ONGOING: 'brand', COMPLETED: 'slate', CANCELLED: 'red' };

export function getDriverInitials(name) {
  if (!name || typeof name !== 'string') return '—';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '—';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function formatBytes(bytes) {
  if (typeof bytes !== 'number' || Number.isNaN(bytes)) return '0 KB';
  if (bytes >= MAX_CONDITION_PHOTO_BYTES) return `${(bytes / MAX_CONDITION_PHOTO_BYTES).toFixed(2)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function sanitizeUiError(message, fallback) {
  if (!message || typeof message !== 'string') return fallback;
  if (/Invalid `prisma\.|Can't reach database server|ECONNREFUSED/i.test(message)) {
    return fallback;
  }
  return message;
}

export function extractPickupMeta(task) {
  if (!task) return { hasPin: false, lat: null, lng: null, cleanNotes: '' };
  // Titik jemput tersimpan di kolom pickupLat/pickupLng (bukan lagi teks di catatan).
  const lat = task.pickupLat != null ? Number(task.pickupLat) : null;
  const lng = task.pickupLng != null ? Number(task.pickupLng) : null;
  const hasPin = lat != null && lng != null && !Number.isNaN(lat) && !Number.isNaN(lng);
  return { hasPin, lat, lng, cleanNotes: (task.notes || '').trim() };
}

export function buildPickupMapsUrl(task) {
  const { hasPin, lat, lng } = extractPickupMeta(task);
  if (hasPin) return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
  const query = [task?.pickupAddress, task?.pickupCity].filter(Boolean).join(', ');
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(query || 'Palu')}`;
}

export function createEmptySlots() {
  return { front: null, back: null, left: null, right: null };
}
