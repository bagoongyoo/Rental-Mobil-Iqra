// API modul driver (Dev 3). Semua permintaan lewat API client bersama (lib/api.js), jadi token,
// alamat server (VITE_API_URL), pesan error, dan logout otomatis saat sesi habis sama dengan
// bagian lain aplikasi. Nama fungsi dipertahankan supaya halaman driver tidak perlu berubah.
import { API_BASE, ApiError, api, apiBlob } from '../../../lib/api';

export const MAX_CONDITION_PHOTO_BYTES = 1048576; // 1 MB (1.048.576 bytes)

/** Pesan jaringan yang ramah untuk driver (api() memakai kode "network"). */
async function call(path, options) {
  try {
    return await api(path, options);
  } catch (err) {
    if (err instanceof ApiError && err.status === 0) {
      err.message = 'Tidak dapat terhubung ke server. Periksa koneksi internet Anda.';
    }
    throw err;
  }
}

/**
 * Kompres gambar menggunakan HTML5 Canvas hingga ukuran <= maxBytes (default 1 MB)
 */
export async function compressImageUnderLimit(file, maxBytes = MAX_CONDITION_PHOTO_BYTES) {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error('Gagal membaca file gambar untuk dikompres.'));
      element.src = objectUrl;
    });

    const maxDimensions = [1600, 1280, 1024, 800, 640];
    const qualities = [0.82, 0.72, 0.6, 0.48, 0.36];
    const cleanName = (file.name || 'foto').replace(/\.\w+$/, '');

    for (const maxDim of maxDimensions) {
      const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
      const width = Math.max(1, Math.round((img.width || 800) * scale));
      const height = Math.max(1, Math.round((img.height || 600) * scale));

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);

      for (const quality of qualities) {
        // eslint-disable-next-line no-await-in-loop
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
        if (blob && blob.size <= maxBytes) {
          return new File([blob], `${cleanName}-compressed.jpg`, { type: 'image/jpeg', lastModified: Date.now() });
        }
      }
    }

    throw new Error('Gambar terlalu besar untuk dikompres di bawah batas ukuran. Silakan pilih foto lain.');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/** Gambar privat dari API (dengan token) → { previewUrl, blob }, atau null bila gagal. */
export async function fetchAuthorizedAsset(path) {
  try {
    const blob = await apiBlob(path.replace(/^\/api/, ''));
    return { blob, previewUrl: URL.createObjectURL(blob) };
  } catch {
    return null;
  }
}

/** Cek koneksi internet ke server API sebelum driver memulai tugas. */
export async function checkServerConnectivity() {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return false;
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4000);
    const res = await fetch(`${API_BASE}/api/health`, { cache: 'no-store', signal: controller.signal });
    clearTimeout(timeout);
    return res.ok;
  } catch {
    return false;
  }
}

/** Pendaftaran driver baru (FormData: name, email, password, phone, address, licenseNumber, simPhoto, profilePhoto). */
export const registerDriverApi = (formData) => call('/drivers/register', { method: 'POST', body: formData, auth: false });

/** Login khusus driver. Login gagal tidak mengeluarkan sesi lain yang sedang aktif. */
export const loginDriverApi = ({ email, password }) =>
  call('/drivers/login', { method: 'POST', body: { email: String(email || '').trim().toLowerCase(), password }, auth: false });

export const getAuthMeApi = () => call('/auth/me');
export const getMyDriverProfileApi = () => call('/drivers/me');

/** Daftar tugas driver (filter: 'today' | 'active' | 'history'). */
export const getDriverTasksApi = (filter = 'today') => call('/drivers/me/tasks', { query: { filter } });

/** Ubah status Siap Jalan driver (wajib gpsGranted = true & koordinat lat/lng). */
export const setDriverReadyApi = ({ isReady, gpsGranted, lat, lng }) =>
  call('/drivers/me/ready', { method: 'PATCH', body: { isReady, gpsGranted, lat, lng } });

/** Mulai tugas order (CONFIRMED -> ONGOING). WITH_DRIVER wajib GPS aktif; SELF_DRIVE tanpa live GPS di perjalanan. */
export const startDriverTaskApi = (orderId, { gpsGranted = false, lat, lng } = {}) =>
  call(`/drivers/me/tasks/${orderId}/start`, { method: 'PATCH', body: { gpsGranted, lat, lng } });

/** Selesaikan tugas order (ONGOING -> COMPLETED). */
export const completeDriverTaskApi = (orderId, { lat, lng, notes } = {}) =>
  call(`/drivers/me/tasks/${orderId}/complete`, { method: 'PATCH', body: { lat, lng, notes } });

/** Metadata 4 foto kondisi unit yang sudah tersimpan. */
export const getDriverConditionPhotosApi = (orderId) => call(`/drivers/me/tasks/${orderId}/condition-photos`);

/** Unggah 4 foto kondisi unit (maks 1 MB per foto). */
export const uploadDriverConditionPhotosApi = (orderId, formData) =>
  call(`/drivers/me/tasks/${orderId}/condition-photos`, { method: 'POST', body: formData });

// ---------- Absen driver: masuk di pool → jemput di lokasi → pulang di pool ----------

/** Absen 1 tugas + titik dari server: { config: { pool, pickup }, records: { CHECK_IN, PICKUP, CHECK_OUT } }. */
export const getOrderAttendanceApi = (orderId) => call(`/drivers/me/tasks/${orderId}/attendance`);

/** Kirim foto absen + GPS (type: CHECK_IN | PICKUP | CHECK_OUT). Server menghitung jarak & menolak di luar radius. */
export function submitAttendanceApi(orderId, { type, file, coords, notes }) {
  const form = new FormData();
  form.append('type', type);
  form.append('photo', file);
  if (coords) {
    form.append('lat', coords.lat);
    form.append('lng', coords.lng);
    if (coords.accuracy != null) form.append('accuracy', Math.round(coords.accuracy));
  }
  if (notes) form.append('notes', notes);
  return call(`/drivers/me/tasks/${orderId}/attendance`, { method: 'POST', body: form });
}

/** Foto kondisi mobil + odometer (SELF_DRIVE ditempel ke CHECK_IN; WITH_DRIVER ditempel ke PICKUP). */
export function submitCheckInConditionApi(orderId, { file, odometerKm, notes }) {
  const form = new FormData();
  form.append('photo', file);
  if (odometerKm !== '' && odometerKm != null) form.append('odometerKm', odometerKm);
  if (notes) form.append('notes', notes);
  return call(`/drivers/me/tasks/${orderId}/attendance/condition`, { method: 'POST', body: form });
}

/** Path foto absen privat (ambil dengan fetchAuthorizedAsset). kind: 'face' | 'condition'. */
export const attendancePhotoPath = (attendanceId, kind = 'face') =>
  `/drivers/attendance/${attendanceId}/photo${kind === 'condition' ? '?kind=condition' : ''}`;

/** Admin: antrian verifikasi absen (status: PENDING | APPROVED | REJECTED | ALL). */
export const listAttendanceForAdminApi = ({ status = 'PENDING', type } = {}) => call('/drivers/attendance', { query: { status, type } });

/** Admin: setujui / tolak absen (tolak wajib alasan). */
export const reviewAttendanceApi = (attendanceId, { status, reviewNote }) =>
  call(`/drivers/attendance/${attendanceId}/review`, { method: 'PATCH', body: { status, reviewNote } });

/** Kirim lokasi GPS driver via HTTP (cadangan selain Socket.IO). */
export const sendDriverLocationHttpApi = ({ orderId, lat, lng }) =>
  call('/tracking/location', { method: 'POST', body: { orderId, lat, lng } });

/** Lokasi semua driver aktif untuk peta admin. */
export const getActiveDriversLocationsApi = () => call('/tracking/drivers');

/** Lokasi live driver & riwayat rute untuk 1 order (pelanggan / admin). */
export const getOrderTrackingApi = (orderId) => call(`/tracking/orders/${orderId}`);

/** Unit (plat) & driver bebas untuk penugasan admin. */
export const getAssignableResourcesApi = ({ carTypeId, startTime, endTime, excludeOrderId, serviceType }) =>
  call('/availability/resources', { query: { carTypeId, startTime, endTime, excludeOrderId, serviceType } });

/** Admin menugaskan plat unit & driver ke order yang sudah PAID. */
export const assignOrderUnitAndDriverApi = (orderId, { carUnitId, driverId }) =>
  call(`/orders/${orderId}/assign`, { method: 'PATCH', body: { carUnitId, driverId } });
