// Utilitas geofencing: titik pool (absen pulang) dan titik jemput pelanggan (absen mulai) — Dev 3.
// Catatan: pengecekan di sini hanya untuk tampilan. Penentu akhirnya harus di server
// (koordinat bisa dipalsukan dari browser).
// Titik pool & radius TIDAK disimpan di client: semuanya dari server/.env (POOL_*, PICKUP_RADIUS_METERS),
// dibaca lewat GET /api/site (useSite().attendance) atau GET .../attendance (config).

const EARTH_RADIUS_METERS = 6371000;

function toRadians(deg) {
  return (deg * Math.PI) / 180;
}

/** Hitung jarak dua titik GPS dalam meter menggunakan rumus Haversine. */
export function calculateDistanceMeters(lat1, lng1, lat2, lng2) {
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_METERS * c;
}

export function formatDistanceMeters(meters) {
  if (meters == null || !Number.isFinite(meters)) return '-';
  if (meters >= 1000) return `${(meters / 1000).toFixed(2)} km`;
  return `${Math.round(meters)} m`;
}

/**
 * Evaluasi apakah koordinat driver saat ini berada di dalam radius titik tujuan (pool / titik jemput).
 * `target` = { name, lat, lng, radiusMeters } dari server; null selama konfigurasi belum termuat.
 */
export function evaluatePoolGeofence(coords, target) {
  const pool = target || null;
  if (!pool || !coords || !Number.isFinite(Number(coords.lat)) || !Number.isFinite(Number(coords.lng))) {
    return {
      hasLocation: false,
      withinRadius: false,
      distanceMeters: null,
      formattedDistance: '-',
      pool,
    };
  }

  const distanceMeters = calculateDistanceMeters(Number(coords.lat), Number(coords.lng), pool.lat, pool.lng);
  return {
    hasLocation: true,
    withinRadius: distanceMeters <= pool.radiusMeters,
    distanceMeters: Math.round(distanceMeters),
    formattedDistance: formatDistanceMeters(distanceMeters),
    pool,
  };
}

export function buildPoolDirectionsUrl(pool) {
  return `https://www.google.com/maps/dir/?api=1&destination=${pool.lat},${pool.lng}`;
}

// ---------- Titik penjemputan (absen mulai trip) ----------

/**
 * Titik jemput pesanan. Server menyimpan pin pelanggan sebagai tautan Google Maps di `notes`
 * ("Titik lokasi: https://maps.google.com/?q=lat,lng"), jadi dibaca dari sana bila kolom lat/lng belum ada.
 * @param {number} [radiusMeters]  radius absen jemput dari server (useSite().attendance.pickupRadiusMeters)
 * @returns {{ name, lat, lng, radiusMeters } | null}  null bila pelanggan hanya mengisi alamat manual
 */
export function getPickupPoint(order, radiusMeters = null) {
  if (!order) return null;
  let lat = order.pickupLat != null ? Number(order.pickupLat) : null;
  let lng = order.pickupLng != null ? Number(order.pickupLng) : null;
  if (lat == null || lng == null) {
    const m = String(order.notes || '').match(/maps\.google\.com\/\?q=(-?[\d.]+),(-?[\d.]+)/);
    if (m) {
      lat = Number(m[1]);
      lng = Number(m[2]);
    }
  }
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return {
    name: order.pickupAddress ? `Titik jemput (${order.pickupAddress})` : 'Titik jemput pelanggan',
    lat,
    lng,
    radiusMeters,
  };
}
