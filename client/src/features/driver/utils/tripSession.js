// Helper sesi lokal untuk menyinkronkan progres Absen Trip & daftar tugas simulasi (khusus mode dev)
// antara Daftar Tugas (/driver) dan halaman Absen Trip (/driver/absen).
// Seluruh data dipisah ketat per akun driver (driverId) agar riwayat tidak pernah tercampur antar driver.

const LEGACY_KEYS_LOCAL = ['iqra-driver-dev-demo-tasks-v2'];
const LEGACY_KEYS_SESSION = ['iqra-driver-dev-demo-task-v1', 'iqra-driver-trip-progress-v1'];

const DEMO_LIST_KEY_PREFIX = 'iqra-driver-dev-demo-tasks-v3:driver-';
const PROGRESS_KEY_PREFIX = 'iqra-driver-trip-progress-v2:driver-';

export const IS_DEV_MODE = Boolean(import.meta.env.DEV);

let legacyCleaned = false;

/** Bersihkan key global lama agar setiap akun driver mulai dari kondisi bersih tanpa riwayat bocor. */
function purgeLegacyGlobalKeys() {
  if (legacyCleaned) return;
  legacyCleaned = true;
  try {
    if (typeof localStorage !== 'undefined') {
      LEGACY_KEYS_LOCAL.forEach((k) => localStorage.removeItem(k));
    }
    if (typeof sessionStorage !== 'undefined') {
      LEGACY_KEYS_SESSION.forEach((k) => sessionStorage.removeItem(k));
    }
  } catch {
    /* abaikan bila storage diblokir */
  }
}

function normalizeDriverId(driverId) {
  const n = Number(driverId);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function demoStorageKey(driverId) {
  const id = normalizeDriverId(driverId);
  return id ? `${DEMO_LIST_KEY_PREFIX}${id}` : null;
}

function progressStorageKey(driverId) {
  const id = normalizeDriverId(driverId);
  return id ? `${PROGRESS_KEY_PREFIX}${id}` : null;
}

const DEMO_TEMPLATES = [
  {
    pickupCity: 'Palu',
    pickupAddress: 'Bandara Mutiara SIS Al-Jufri Palu',
    carType: { name: 'Toyota Avanza Veloz' },
    carUnit: { plateNumber: 'DN 1942 KLO', color: 'Putih', year: 2024 },
    customer: { name: 'Pelanggan Uji Lokal', phone: '081234567890' },
  },
  {
    pickupCity: 'Palu',
    pickupAddress: 'Hotel Santika Palu, Jl. Moh. Hatta No. 18',
    carType: { name: 'Toyota Innova Reborn' },
    carUnit: { plateNumber: 'DN 1488 RQA', color: 'Hitam', year: 2024 },
    customer: { name: 'Budi Pratama (Uji)', phone: '081345678901' },
  },
  {
    pickupCity: 'Palu',
    pickupAddress: 'Palu Grand Mall, Jl. Diponegoro',
    carType: { name: 'Mitsubishi Xpander' },
    carUnit: { plateNumber: 'DN 1730 MRL', color: 'Silver', year: 2023 },
    customer: { name: 'Siti Rahma (Uji)', phone: '082156789012' },
  },
  {
    pickupCity: 'Donggala',
    pickupAddress: 'Pelabuhan Pantoloan, Palu Utara',
    carType: { name: 'Honda Brio RS' },
    carUnit: { plateNumber: 'DN 1625 PAL', color: 'Abu-abu', year: 2024 },
    customer: { name: 'Andi Saputra (Uji)', phone: '085267890123' },
  },
];

function extractDemoSeq(task) {
  const codeMatch = String(task?.orderCode || '').match(/(\d+)$/);
  if (codeMatch) return Number(codeMatch[1]);
  const idMatch = String(task?.id || '').match(/(\d+)$/);
  if (idMatch) return Number(idMatch[1]);
  return 1;
}

export function createDemoTaskOrder(existingTasks = [], driverId = null, serviceType = 'WITH_DRIVER') {
  const ownerId = normalizeDriverId(driverId);
  const maxSeq = existingTasks.reduce((max, item) => Math.max(max, extractDemoSeq(item)), 0);
  const nextSeq = maxSeq + 1;
  const tpl = DEMO_TEMPLATES[(nextSeq - 1) % DEMO_TEMPLATES.length];
  const now = new Date();
  const isSelfDrive = serviceType === 'SELF_DRIVE';
  const end = new Date(now.getTime() + (isSelfDrive ? 3 * 24 : 12) * 60 * 60 * 1000);
  const padded = String(nextSeq).padStart(3, '0');

  return {
    id: `local-demo-trip-${ownerId || 'u'}-${nextSeq}`,
    driverId: ownerId,
    isDemo: true,
    orderCode: isSelfDrive ? `SIM-LK-${padded}` : `SIM-TRIP-${padded}`,
    status: 'CONFIRMED',
    packageType: isSelfDrive ? 'DAILY' : 'HOURS_12',
    serviceType: isSelfDrive ? 'SELF_DRIVE' : 'WITH_DRIVER',
    pickupCity: tpl.pickupCity,
    pickupAddress: tpl.pickupAddress,
    startTime: now.toISOString(),
    endTime: end.toISOString(),
    createdAt: now.toISOString(),
    notes: isSelfDrive
      ? 'Tugas simulasi Lepas Kunci (Ambil Kunci di Pool → Foto Kondisi → Serah Terima Kunci + Client).'
      : 'Tugas simulasi Dengan Driver (Absen Jemput + Foto Kondisi → Absen Pulang di Pool).',
    carType: tpl.carType,
    carUnit: tpl.carUnit,
    customer: tpl.customer,
    driverHandoverDone: false,
  };
}

function saveDevDemoTasks(driverId, list) {
  const key = demoStorageKey(driverId);
  if (!IS_DEV_MODE || !key || typeof localStorage === 'undefined') return;
  try {
    if (!Array.isArray(list) || list.length === 0) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, JSON.stringify(list));
    }
  } catch {
    /* abaikan bila localStorage diblokir */
  }
}

/** Baca daftar tugas simulasi dev khusus milik driverId tertentu dari localStorage. */
export function loadDevDemoTasks(driverId) {
  purgeLegacyGlobalKeys();
  const id = normalizeDriverId(driverId);
  const key = demoStorageKey(id);
  if (!IS_DEV_MODE || !key || typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item) => item && item.isDemo && item.id && Number(item.driverId) === id);
  } catch {
    return [];
  }
}

/** Tambah 1 tugas simulasi baru (CONFIRMED) khusus milik driverId tanpa menghapus riwayat akun tersebut. */
export function addDevDemoTask(driverId, serviceType = 'WITH_DRIVER') {
  const id = normalizeDriverId(driverId);
  if (!id) return { created: null, list: [] };
  const current = loadDevDemoTasks(id);
  const created = createDemoTaskOrder(current, id, serviceType);
  const nextList = [created, ...current];
  saveDevDemoTasks(id, nextList);
  return { created, list: nextList };
}

/** Cari 1 tugas simulasi milik driverId berdasarkan ID. */
export function findDevDemoTaskById(driverId, demoId) {
  const list = loadDevDemoTasks(driverId);
  if (list.length === 0) return null;
  if (!demoId || demoId === '1') {
    return list.find((t) => ['CONFIRMED', 'ONGOING'].includes(t.status) && !t.driverHandoverDone) || list[0];
  }
  return list.find((t) => String(t.id) === String(demoId)) || null;
}

/** Perbarui status 1 tugas simulasi milik driverId berdasarkan ID. */
export function updateDevDemoTaskStatusById(driverId, demoId, status, extra = {}) {
  const list = loadDevDemoTasks(driverId);
  let updatedTask = null;
  const nextList = list.map((item) => {
    if (String(item.id) === String(demoId)) {
      updatedTask = {
        ...item,
        status,
        ...extra,
        ...(status === 'COMPLETED' ? { completedAt: new Date().toISOString() } : {}),
      };
      return updatedTask;
    }
    return item;
  });
  if (updatedTask) {
    saveDevDemoTasks(driverId, nextList);
  }
  return updatedTask;
}

/** Hapus 1 tugas simulasi milik driverId tertentu. */
export function removeDevDemoTaskById(driverId, demoId) {
  const list = loadDevDemoTasks(driverId);
  const nextList = list.filter((item) => String(item.id) !== String(demoId));
  saveDevDemoTasks(driverId, nextList);
  clearTripProgressMeta(driverId, demoId);
  return nextList;
}

function readAllProgressMap(driverId) {
  purgeLegacyGlobalKeys();
  const key = progressStorageKey(driverId);
  if (!key || typeof sessionStorage === 'undefined') return {};
  try {
    const raw = sessionStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

/** Baca ringkasan progres trip per driverId & orderId agar tidak bocor saat ganti akun. */
export function loadTripProgressMeta(driverId, orderId) {
  if (orderId == null || !normalizeDriverId(driverId)) return null;
  const map = readAllProgressMap(driverId);
  return map[String(orderId)] || null;
}

export function saveTripProgressMeta(driverId, orderId, patch) {
  const key = progressStorageKey(driverId);
  if (orderId == null || !key || typeof sessionStorage === 'undefined') return;
  try {
    const map = readAllProgressMap(driverId);
    const orderKey = String(orderId);
    map[orderKey] = { ...(map[orderKey] || {}), ...patch };
    sessionStorage.setItem(key, JSON.stringify(map));
  } catch {
    /* abaikan bila sessionStorage diblokir */
  }
}

export function clearTripProgressMeta(driverId, orderId) {
  const key = progressStorageKey(driverId);
  if (orderId == null || !key || typeof sessionStorage === 'undefined') return;
  try {
    const map = readAllProgressMap(driverId);
    delete map[String(orderId)];
    sessionStorage.setItem(key, JSON.stringify(map));
  } catch {
    /* abaikan */
  }
}
