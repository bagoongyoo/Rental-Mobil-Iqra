// Helper sesi lokal untuk menyinkronkan progres Absen Trip & daftar tugas simulasi (khusus mode dev)
// antara Daftar Tugas (/driver) dan halaman Absen Trip (/driver/absen).

const LEGACY_DEMO_STORAGE_KEY = 'iqra-driver-dev-demo-task-v1';
const DEMO_LIST_STORAGE_KEY = 'iqra-driver-dev-demo-tasks-v2';
const PROGRESS_STORAGE_KEY = 'iqra-driver-trip-progress-v1';

export const IS_DEV_MODE = Boolean(import.meta.env.DEV);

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

export function createDemoTaskOrder(existingTasks = []) {
  const maxSeq = existingTasks.reduce((max, item) => Math.max(max, extractDemoSeq(item)), 0);
  const nextSeq = maxSeq + 1;
  const tpl = DEMO_TEMPLATES[(nextSeq - 1) % DEMO_TEMPLATES.length];
  const now = new Date();
  const end = new Date(now.getTime() + 12 * 60 * 60 * 1000);
  const padded = String(nextSeq).padStart(3, '0');

  return {
    id: `local-demo-trip-${nextSeq}`,
    isDemo: true,
    orderCode: `SIM-TRIP-${padded}`,
    status: 'CONFIRMED',
    packageType: 'HOURS_12',
    serviceType: 'WITH_DRIVER',
    pickupCity: tpl.pickupCity,
    pickupAddress: tpl.pickupAddress,
    startTime: now.toISOString(),
    endTime: end.toISOString(),
    createdAt: now.toISOString(),
    notes: 'Tugas simulasi khusus development untuk menguji alur Scan Wajah → Foto Kondisi → Selesai di Pool.',
    carType: tpl.carType,
    carUnit: tpl.carUnit,
    customer: tpl.customer,
  };
}

function saveDevDemoTasks(list) {
  if (!IS_DEV_MODE || typeof localStorage === 'undefined') return;
  try {
    if (!Array.isArray(list) || list.length === 0) {
      localStorage.removeItem(DEMO_LIST_STORAGE_KEY);
    } else {
      localStorage.setItem(DEMO_LIST_STORAGE_KEY, JSON.stringify(list));
    }
  } catch {
    /* abaikan bila localStorage diblokir */
  }
}

/** Baca seluruh daftar tugas simulasi dev (aktif & riwayat) dari localStorage. */
export function loadDevDemoTasks() {
  if (!IS_DEV_MODE) return [];
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(DEMO_LIST_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed.filter((item) => item && item.isDemo && item.id);
      }
    }

    // Migrasi otomatis bila sebelumnya ada 1 tugas simulasi di sessionStorage agar Riwayat tidak hilang
    if (typeof sessionStorage !== 'undefined') {
      const legacyRaw = sessionStorage.getItem(LEGACY_DEMO_STORAGE_KEY);
      if (legacyRaw) {
        const legacyTask = JSON.parse(legacyRaw);
        if (legacyTask && legacyTask.id) {
          const migrated = [{ ...legacyTask, isDemo: true }];
          saveDevDemoTasks(migrated);
          sessionStorage.removeItem(LEGACY_DEMO_STORAGE_KEY);
          return migrated;
        }
      }
    }
  } catch {
    /* abaikan */
  }
  return [];
}

/** Tambah 1 tugas simulasi baru (CONFIRMED) tanpa menghapus tugas simulasi di Riwayat. */
export function addDevDemoTask() {
  const current = loadDevDemoTasks();
  const created = createDemoTaskOrder(current);
  const nextList = [created, ...current];
  saveDevDemoTasks(nextList);
  return { created, list: nextList };
}

/** Cari 1 tugas simulasi berdasarkan ID (atau '1' untuk kompatibilitas URL lama). */
export function findDevDemoTaskById(demoId) {
  const list = loadDevDemoTasks();
  if (list.length === 0) return null;
  if (!demoId || demoId === '1') {
    return list.find((t) => ['CONFIRMED', 'ONGOING'].includes(t.status)) || list[0];
  }
  return list.find((t) => String(t.id) === String(demoId)) || null;
}

/** Perbarui status 1 tugas simulasi berdasarkan ID tanpa memengaruhi tugas lainnya. */
export function updateDevDemoTaskStatusById(demoId, status) {
  const list = loadDevDemoTasks();
  let updatedTask = null;
  const nextList = list.map((item) => {
    if (String(item.id) === String(demoId)) {
      updatedTask = {
        ...item,
        status,
        ...(status === 'COMPLETED' ? { completedAt: new Date().toISOString() } : {}),
      };
      return updatedTask;
    }
    return item;
  });
  if (updatedTask) {
    saveDevDemoTasks(nextList);
  }
  return updatedTask;
}

/** Hapus 1 tugas simulasi tertentu (mis. yang aktif saja atau 1 item riwayat). */
export function removeDevDemoTaskById(demoId) {
  const list = loadDevDemoTasks();
  const nextList = list.filter((item) => String(item.id) !== String(demoId));
  saveDevDemoTasks(nextList);
  clearTripProgressMeta(demoId);
  return nextList;
}

function readAllProgressMap() {
  if (typeof sessionStorage === 'undefined') return {};
  try {
    const raw = sessionStorage.getItem(PROGRESS_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

/** Baca ringkasan progres trip per orderId (non-blob) agar tetap terjaga saat pindah halaman. */
export function loadTripProgressMeta(orderId) {
  if (orderId == null) return null;
  const map = readAllProgressMap();
  return map[String(orderId)] || null;
}

export function saveTripProgressMeta(orderId, patch) {
  if (orderId == null || typeof sessionStorage === 'undefined') return;
  try {
    const map = readAllProgressMap();
    const key = String(orderId);
    map[key] = { ...(map[key] || {}), ...patch };
    sessionStorage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    /* abaikan bila sessionStorage diblokir */
  }
}

export function clearTripProgressMeta(orderId) {
  if (orderId == null || typeof sessionStorage === 'undefined') return;
  try {
    const map = readAllProgressMap();
    delete map[String(orderId)];
    sessionStorage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    /* abaikan */
  }
}
