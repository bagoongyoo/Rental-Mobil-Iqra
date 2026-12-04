// Utilitas geofencing: titik pool (absen pulang) dan titik jemput pelanggan (absen mulai) — Dev 3.
// Catatan: pengecekan di sini hanya untuk tampilan. Penentu akhirnya harus di server
// (koordinat bisa dipalsukan dari browser).
// Koordinat & radius dibaca dari variabel lingkungan (.env):
//   VITE_POOL_NAME, VITE_POOL_LAT, VITE_POOL_LNG, VITE_POOL_RADIUS_METERS

const EARTH_RADIUS_METERS = 6371000;

function parseEnvNumber(raw, fallback) {
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

export function getPoolConfig() {
  const env = typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env : {};
  return {
    name: String(env.VITE_POOL_NAME || 'Pool Utama Rental Mobil Iqra Palu').trim(),
    lat: parseEnvNumber(env.VITE_POOL_LAT, -0.8917),
    lng: parseEnvNumber(env.VITE_POOL_LNG, 119.8707),
    radiusMeters: Math.max(20, parseEnvNumber(env.VITE_POOL_RADIUS_METERS, 150)),
  };
}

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

/** Evaluasi apakah koordinat driver saat ini berada di dalam radius pool. */
export function evaluatePoolGeofence(coords, customPool) {
  const pool = customPool || getPoolConfig();
  if (!coords || !Number.isFinite(Number(coords.lat)) || !Number.isFinite(Number(coords.lng))) {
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

export function buildPoolDirectionsUrl(pool = getPoolConfig()) {
  return `https://www.google.com/maps/dir/?api=1&destination=${pool.lat},${pool.lng}`;
}

// ---------- Titik penjemputan (absen mulai trip) ----------

/** Radius absen di titik jemput (meter), dari VITE_PICKUP_RADIUS_METERS, default 200 m. */
export function getPickupRadiusMeters() {
  const env = typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env : {};
  return Math.max(30, parseEnvNumber(env.VITE_PICKUP_RADIUS_METERS, 200));
}

/**
 * Titik jemput pesanan. Server menyimpan pin pelanggan sebagai tautan Google Maps di `notes`
 * ("Titik lokasi: https://maps.google.com/?q=lat,lng"), jadi dibaca dari sana bila kolom lat/lng belum ada.
 * @returns {{ name, lat, lng, radiusMeters } | null}  null bila pelanggan hanya mengisi alamat manual
 */
export function getPickupPoint(order) {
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
    radiusMeters: getPickupRadiusMeters(),
  };
}
