// Titik pool & radius absen driver: SATU-SATUNYA sumber, dari server/.env (POOL_*, PICKUP_RADIUS_METERS).
// Server memakainya untuk menolak / menerima absen; website membacanya lewat GET /api/site (attendance)
// atau GET /api/drivers/me/tasks/:orderId/attendance (config), jadi tidak perlu variabel VITE_* di client.

// Kosong / tidak diisi = nilai bawaan (Number('') bernilai 0, jadi dicek dulu).
const num = (raw, fallback) => {
  if (raw == null || String(raw).trim() === '') return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
};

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

module.exports = { getAttendanceConfig };
