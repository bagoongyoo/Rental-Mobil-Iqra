// Halaman Absen Trip Driver (Dev 3 — Tampilan Per Tahap):
// Hanya dapat diakses ketika ada tugas aktif yang masuk di Daftar Tugas
// (dibuka lewat kotak tugas: /driver/absen?orderId=<id> atau /driver/absen?demo=… khusus dev).
//
// Alur otomatis menyesuaikan jenis layanan (serviceType):
// 1. WITH_DRIVER (Penumpang Bersama Driver — 2 Tahap Utama):
//    - Tahap 1a: Absen Jemput di lokasi pelanggan (PICKUP, radius pin pelanggan dicek server;
//                tetap bisa dilakukan walau Admin telanjur klik ONGOING).
//    - Tahap 1b: Foto Kondisi Mobil & Odometer → Mulai Perjalanan (CONFIRMED → ONGOING, live GPS aktif).
//    - Tahap 2:  Sedang Jalan (lokasi terkirim otomatis tiap 10 detik) → Absen Pulang di Pool (CHECK_OUT) → COMPLETED.
//
// 2. SELF_DRIVE (Lepas Kunci — Diantar Driver — 2 Tahap Ketat, Tanpa Live GPS di Jalan):
//    - Tahap 1a: Absen Ambil Kunci & Mobil di Pool (CHECK_IN, radius pool dicek server;
//                wajib sebelum serah terima, tetap bisa dilakukan walau Admin telanjur klik ONGOING).
//    - Tahap 1b: Foto Kondisi Mobil & Odometer → Mulai Antar ke Client (tanpa live GPS selama perjalanan).
//    - Tahap 2:  Penyerahan Kunci Bersama Client (PICKUP, GPS aktif lagi untuk validasi lokasi + watermark timestamp,
//                kamera depan/belakang bebas tanpa bingkai oval) → Tugas Antar Selesai & masuk Riwayat
//                (status order tetap ONGOING sampai mobil dikembalikan ke Admin).
import { useState, useEffect, useCallback, useRef } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Camera,
  Car,
  Check,
  CheckCircle2,
  Eye,
  Flag,
  FlaskConical,
  KeyRound,
  Lock,
  MapPin,
  Navigation,
  Phone,
  Play,
  Radio,
  RefreshCw,
  RotateCcw,
  ScanFace,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import {
  attendancePhotoPath,
  completeDriverTaskApi,
  fetchAuthorizedAsset,
  getDriverTasksApi,
  getMyDriverProfileApi,
  getOrderAttendanceApi,
  startDriverTaskApi,
  submitAttendanceApi,
  submitCheckInConditionApi,
} from '../api/driverApi';
import { connectSocket } from '../../../lib/socket';
import { formatTime } from '../../../lib/format';
import { useDriverLiveLocation } from '../hooks/useDriverLiveLocation';
import { useAuth } from '../../../lib/auth';
import { Badge, Button, Select, Skeleton } from '../../../components/ui';
import { FaceAttendanceModal } from '../components/FaceAttendanceModal';
import { ConditionCameraModal } from '../components/ConditionCameraModal';
import { HandoverCameraModal } from '../components/HandoverCameraModal';
import { getPickupPoint } from '../utils/geofence';
import { useSite } from '../../../lib/site';
import {
  IS_DEV_MODE,
  addDevDemoTask,
  clearTripProgressMeta,
  findDevDemoTaskById,
  loadTripProgressMeta,
  saveTripProgressMeta,
  updateDevDemoTaskStatusById,
} from '../utils/tripSession';

function createEmptyTripRecord() {
  return {
    checkIn: null,
    conditionPhoto: null,
    pickup: null,
    notes: '',
    odometerKm: '',
    tripStartedAt: null,
    checkOut: null,
    completedAt: null,
  };
}

function formatKb(bytes) {
  if (!bytes || Number.isNaN(bytes)) return '0 KB';
  if (bytes >= 1048576) return `${(bytes / 1048576).toFixed(2)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function dedupeActiveOrders(todayList = [], activeList = []) {
  const map = new Map();
  [...todayList, ...activeList].forEach((order) => {
    if (order?.id != null && ['CONFIRMED', 'ONGOING'].includes(order.status) && !order.driverHandoverDone) {
      map.set(String(order.id), order);
    }
  });
  return Array.from(map.values());
}

function buildPickupMapsUrl(order) {
  const pin = getPickupPoint(order);
  if (pin) return `https://www.google.com/maps/dir/?api=1&destination=${pin.lat},${pin.lng}`;
  const query = [order?.pickupAddress, order?.pickupCity].filter(Boolean).join(', ');
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(query || 'Palu')}`;
}

const REVIEW_BADGE = {
  PENDING: ['Menunggu verifikasi admin', 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200'],
  APPROVED: ['Disetujui admin', 'bg-brand-100 text-brand-800 dark:bg-brand-900/50 dark:text-brand-200'],
  REJECTED: ['Ditolak admin', 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-200'],
};

function AttendanceStatusBadges({ server, local }) {
  if (!server && !local) return null;
  const [label, cls] = REVIEW_BADGE[server?.status || 'PENDING'];
  return (
    <span className="mt-1 flex flex-col gap-1">
      <span className="flex flex-wrap gap-1">
        <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${cls}`}>{label}</span>
        {server ? (
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            Tersimpan di server{server.distanceMeters != null ? ` · ${server.distanceMeters} m` : ''}
          </span>
        ) : (
          <span className="rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-700 dark:bg-red-900/40 dark:text-red-200">
            Belum terkirim ke server
          </span>
        )}
      </span>
      {server?.status === 'REJECTED' && server.reviewNote && (
        <span className="text-[11px] font-semibold text-red-700 dark:text-red-300">Alasan: {server.reviewNote}</span>
      )}
    </span>
  );
}

/** Foto absen: pratinjau lokal bila ada, kalau tidak (mis. halaman dimuat ulang) ambil dari server. */
function AttendanceThumb({ localUrl, serverId, kind = 'face', alt, className, onOpen }) {
  const [serverUrl, setServerUrl] = useState(null);
  useEffect(() => {
    if (localUrl || !serverId) return undefined;
    let url = null;
    let alive = true;
    fetchAuthorizedAsset(attendancePhotoPath(serverId, kind)).then((asset) => {
      if (!asset?.previewUrl) return;
      if (!alive) return URL.revokeObjectURL(asset.previewUrl);
      url = asset.previewUrl;
      setServerUrl(url);
    });
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [localUrl, serverId, kind]);
  const src = localUrl || serverUrl;
  return (
    <button type="button" onClick={() => src && onOpen?.(src)} className={`relative shrink-0 overflow-hidden bg-slate-900 ${className}`}>
      {src ? <img src={src} alt={alt} className="h-full w-full object-cover" /> : <ScanFace className="m-auto h-5 w-5 text-slate-500" />}
      {src && (
        <span className="absolute right-1 bottom-1 grid h-5 w-5 place-items-center rounded-full bg-slate-950/75 text-white">
          <Eye className="h-3 w-3" />
        </span>
      )}
    </button>
  );
}

export function DriverAttendancePage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const requestedOrderId = searchParams.get('orderId');
  const demoParam = searchParams.get('demo');
  const requestedDemo = IS_DEV_MODE && Boolean(demoParam);

  const authUser = useAuth((s) => s.user);
  const setAuthUser = useAuth((s) => s.setUser);

  const [profile, setProfile] = useState(null);
  const currentDriverId = profile?.id || (authUser?.role === 'DRIVER' ? authUser.id : null);
  const [activeOrders, setActiveOrders] = useState([]);
  const [demoOrder, setDemoOrder] = useState(() =>
    requestedDemo ? findDevDemoTaskById(authUser?.role === 'DRIVER' ? authUser.id : null, demoParam) : null
  );
  const [selectedOrderId, setSelectedOrderId] = useState(requestedOrderId || null);
  const [completedOrderSnapshot, setCompletedOrderSnapshot] = useState(null);
  const [loading, setLoading] = useState(true);
  const [statusNotice, setStatusNotice] = useState(null);
  const [actionLoading, setActionLoading] = useState(false);

  // Override opsional bila driver menekan "Ulangi Absen" dari tahap Foto Kondisi
  const [revisitFirstStep, setRevisitFirstStep] = useState(false);

  const [tripByOrder, setTripByOrder] = useState({});
  const [faceModalMode, setFaceModalMode] = useState(null); // null | 'check_in' | 'pickup' | 'check_out'
  const [handoverModalOpen, setHandoverModalOpen] = useState(false);
  const [conditionCameraOpen, setConditionCameraOpen] = useState(false);
  const [zoomedPhoto, setZoomedPhoto] = useState(null);
  const [simulatedCoords, setSimulatedCoords] = useState(null);
  const [serverAttendance, setServerAttendance] = useState(null);

  const tripByOrderRef = useRef(tripByOrder);
  tripByOrderRef.current = tripByOrder;

  useEffect(() => {
    return () => {
      Object.values(tripByOrderRef.current).forEach((rec) => {
        if (rec?.checkIn?.previewUrl) URL.revokeObjectURL(rec.checkIn.previewUrl);
        if (rec?.conditionPhoto?.previewUrl) URL.revokeObjectURL(rec.conditionPhoto.previewUrl);
        if (rec?.pickup?.previewUrl) URL.revokeObjectURL(rec.pickup.previewUrl);
        if (rec?.checkOut?.previewUrl) URL.revokeObjectURL(rec.checkOut.previewUrl);
      });
    };
  }, []);

  const loadOrders = useCallback(async () => {
    setLoading(true);
    try {
      const [profRes, todayRes, activeRes] = await Promise.all([
        getMyDriverProfileApi().catch(() => null),
        getDriverTasksApi('today').catch(() => ({ data: [] })),
        getDriverTasksApi('active').catch(() => ({ data: [] })),
      ]);

      const nextProf = profRes?.data || null;
      const list = dedupeActiveOrders(todayRes?.data || [], activeRes?.data || []);

      if (nextProf) {
        setProfile(nextProf);
        setAuthUser(nextProf);
      }

      setActiveOrders(list);

      const resolvedDriverId = nextProf?.id || (authUser?.role === 'DRIVER' ? authUser.id : null);
      if (requestedDemo) {
        setDemoOrder(findDevDemoTaskById(resolvedDriverId, demoParam));
      } else if (list.length > 0) {
        setSelectedOrderId((prev) => {
          if (requestedOrderId && list.some((o) => String(o.id) === String(requestedOrderId))) {
            return String(requestedOrderId);
          }
          if (prev && list.some((o) => String(o.id) === String(prev))) return prev;
          const ongoing = list.find((o) => o.status === 'ONGOING');
          return String((ongoing || list[0]).id);
        });
      } else {
        setSelectedOrderId(null);
      }
    } finally {
      setLoading(false);
    }
  }, [authUser?.id, authUser?.role, demoParam, requestedDemo, requestedOrderId, setAuthUser]);

  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  const displayProfile = profile || (authUser?.role === 'DRIVER' ? authUser : null);
  const driverName = displayProfile?.name || 'Mitra Driver';

  let currentOrder = null;
  if (requestedDemo) {
    currentOrder = demoOrder;
  } else if (requestedOrderId) {
    currentOrder =
      activeOrders.find((o) => String(o.id) === String(requestedOrderId)) ||
      (completedOrderSnapshot && String(completedOrderSnapshot.id) === String(requestedOrderId)
        ? completedOrderSnapshot
        : null);
  } else {
    currentOrder =
      activeOrders.find((o) => String(o.id) === String(selectedOrderId)) ||
      activeOrders[0] ||
      completedOrderSnapshot ||
      null;
  }

  const orderKey = currentOrder ? String(currentOrder.id) : null;
  const isDemo = Boolean(currentOrder?.isDemo);
  const realOrderId = currentOrder && !isDemo ? currentOrder.id : null;
  const isSelfDrive = currentOrder?.serviceType === 'SELF_DRIVE';

  const loadAttendance = useCallback(async () => {
    if (!realOrderId) return null;
    try {
      const res = await getOrderAttendanceApi(realOrderId);
      setServerAttendance(res.data);
      return res.data;
    } catch {
      return null;
    }
  }, [realOrderId]);

  useEffect(() => {
    setServerAttendance(null);
    loadAttendance();
  }, [loadAttendance]);

  const authToken = useAuth((s) => s.token);
  useEffect(() => {
    if (!realOrderId) return undefined;
    const socket = connectSocket(authToken);
    if (!socket) return undefined;
    const onReviewed = (p) => String(p?.orderId) === String(realOrderId) && loadAttendance();
    socket.on('attendance:reviewed', onReviewed);
    return () => socket.off('attendance:reviewed', onReviewed);
  }, [realOrderId, authToken, loadAttendance]);

  const records = serverAttendance?.records || {};
  // Titik pool & radius hanya dari server (POOL_* di server/.env): dari data absen order ini,
  // atau GET /api/site untuk order demo / sebelum data absen termuat. null = belum termuat.
  const siteAttendance = useSite().attendance;
  const poolConfig = serverAttendance?.config?.pool || siteAttendance?.pool || null;
  const pickupPoint = serverAttendance
    ? serverAttendance.config?.pickup
      ? {
          ...serverAttendance.config.pickup,
          name: isSelfDrive
            ? `Titik serah terima (${currentOrder?.pickupAddress || 'pelanggan'})`
            : `Titik jemput (${currentOrder?.pickupAddress || 'pelanggan'})`,
        }
      : null
    : siteAttendance
      ? getPickupPoint(currentOrder, siteAttendance.pickupRadiusMeters)
      : null;

  const savedMeta = orderKey ? loadTripProgressMeta(currentDriverId, orderKey) : null;
  const trip = (orderKey && tripByOrder[orderKey]) || {
    ...createEmptyTripRecord(),
    odometerKm: savedMeta?.odometerKm || '',
    notes: savedMeta?.notes || '',
    tripStartedAt: savedMeta?.tripStartedAt || null,
    completedAt: savedMeta?.completedAt || null,
  };

  const updateTrip = (updater) => {
    if (!orderKey) return;
    setTripByOrder((prev) => {
      const current = prev[orderKey] || {
        ...createEmptyTripRecord(),
        odometerKm: savedMeta?.odometerKm || '',
        notes: savedMeta?.notes || '',
        tripStartedAt: savedMeta?.tripStartedAt || null,
        completedAt: savedMeta?.completedAt || null,
      };
      const next = typeof updater === 'function' ? updater(current) : { ...current, ...updater };
      return { ...prev, [orderKey]: next };
    });
  };

  const valid = (r) => Boolean(r) && r.status !== 'REJECTED';

  // Status selesai di sisi driver:
  // - WITH_DRIVER: order COMPLETED (atau sudah CHECK_OUT)
  // - SELF_DRIVE: foto serah terima kunci (PICKUP != REJECTED) sudah tersimpan (order tetap ONGOING!)
  const isTripCompleted = Boolean(
    currentOrder &&
      (isSelfDrive
        ? currentOrder.status === 'COMPLETED' ||
          currentOrder.driverHandoverDone ||
          serverAttendance?.handoverCompleted ||
          (isDemo ? Boolean(trip.pickup || trip.completedAt) : valid(records.PICKUP))
        : currentOrder.status === 'COMPLETED' || (trip.completedAt && (trip.checkOut || valid(records.CHECK_OUT))))
  );

  const isOrderOngoing = Boolean(
    currentOrder && !isTripCompleted && (Boolean(trip.tripStartedAt) || currentOrder.status === 'ONGOING')
  );

  // Tahap 1 anchor:
  // - SELF_DRIVE: CHECK_IN (ambil kunci & mobil di pool)
  // - WITH_DRIVER: PICKUP (absen jemput di lokasi pelanggan)
  const hasFirstAttendance = isSelfDrive
    ? isDemo
      ? Boolean(trip.checkIn) || isTripCompleted
      : valid(records.CHECK_IN) || isTripCompleted
    : isDemo
      ? Boolean(trip.pickup) || isTripCompleted
      : valid(records.PICKUP) || isTripCompleted;

  const hasConditionSubmittedOnServer = isSelfDrive
    ? Boolean(records.CHECK_IN?.hasConditionPhoto)
    : Boolean(records.PICKUP?.hasConditionPhoto || records.CHECK_IN?.hasConditionPhoto);

  const hasLocalOrServerCondition =
    Boolean(trip.conditionPhoto?.file) ||
    (isDemo ? Boolean(savedMeta?.hasConditionPhoto) : hasConditionSubmittedOnServer) ||
    isTripCompleted;

  const isConditionPhaseDone = isDemo
    ? Boolean(trip.tripStartedAt) || isTripCompleted
    : (hasConditionSubmittedOnServer && isOrderOngoing) || isTripCompleted;

  // Penentuan stage aktif (1 layar = 1 tahap):
  // 1. first_attendance  → SELF_DRIVE: Ambil Kunci di Pool (CHECK_IN) | WITH_DRIVER: Absen Jemput (PICKUP)
  // 2. condition_photo   → Foto Kondisi Mobil & Odometer → Mulai Antar / Mulai Perjalanan
  // 3. second_stage      → SELF_DRIVE: Serah Terima Kunci Bersama Client | WITH_DRIVER: Sedang Jalan & Pulang Pool
  // 4. completed         → Ringkasan 2 bukti + status verifikasi admin
  const activeStage = isTripCompleted
    ? 'completed'
    : !hasFirstAttendance || revisitFirstStep
      ? 'first_attendance'
      : !isConditionPhaseDone
        ? 'condition_photo'
        : 'second_stage';

  const stageStepNumber = { first_attendance: 1, condition_photo: 2, second_stage: 3, completed: 4 }[activeStage];

  // Live GPS tracking selama perjalanan HANYA untuk WITH_DRIVER saat sedang jalan membawa penumpang.
  // Untuk SELF_DRIVE: tidak melacak GPS di perjalanan (GPS hanya diambil on-demand saat absen pool & serah kunci).
  const shouldStreamLiveGps = !isSelfDrive && activeStage === 'second_stage' && Boolean(realOrderId);

  const {
    coords: liveCoords,
    isGpsGranted,
    lastSentAt,
    requestLocationPermission,
  } = useDriverLiveLocation({
    activeOrderId: shouldStreamLiveGps ? realOrderId : null,
    isTaskOngoing: shouldStreamLiveGps,
    shareLocation: false,
  });
  const effectiveCoords = simulatedCoords || liveCoords;

  const ensureGps = async () => {
    try {
      return await requestLocationPermission();
    } catch {
      return effectiveCoords;
    }
  };

  const handleOpenFaceModal = async (mode) => {
    setStatusNotice(null);
    if (!effectiveCoords) {
      await ensureGps();
    }
    setFaceModalMode(mode);
  };

  const handleOpenHandoverModal = async () => {
    setStatusNotice(null);
    // GPS dipakai lagi saat penyerahan kunci ke client (validasi lokasi + watermark)
    if (!effectiveCoords) {
      await ensureGps();
    }
    setHandoverModalOpen(true);
  };

  const handleOpenConditionCamera = async () => {
    setStatusNotice(null);
    if (!effectiveCoords) {
      await ensureGps();
    }
    setConditionCameraOpen(true);
  };

  const handleSimulateTarget = (target) => {
    if (simulatedCoords || !target) {
      setSimulatedCoords(null);
      return;
    }
    setSimulatedCoords({
      lat: Number((target.lat + 0.0001).toFixed(6)),
      lng: Number((target.lng + 0.0001).toFixed(6)),
      accuracy: 12,
      timestamp: new Date().toISOString(),
    });
  };

  const TRIP_KEY = { check_in: 'checkIn', pickup: 'pickup', check_out: 'checkOut' };
  const SERVER_TYPE = { check_in: 'CHECK_IN', pickup: 'PICKUP', check_out: 'CHECK_OUT' };

  const keepLocal = (mode, payload, server) =>
    updateTrip((prev) => {
      const key = TRIP_KEY[mode];
      if (prev[key]?.previewUrl && prev[key].previewUrl !== payload.previewUrl) URL.revokeObjectURL(prev[key].previewUrl);
      return { ...prev, [key]: { ...payload, syncedToServer: Boolean(server), server: server || null } };
    });

  /** Dipanggil pop-up kamera wajah (SELF_DRIVE: check_in; WITH_DRIVER: pickup & check_out). */
  const handleFaceConfirm = async (payload) => {
    if (!currentOrder) return;
    const mode = payload.mode;

    let server = null;
    if (!isDemo) {
      const res = await submitAttendanceApi(currentOrder.id, {
        type: SERVER_TYPE[mode],
        file: payload.file,
        coords: payload.coords,
      });
      server = res.data;
      setServerAttendance((prev) => (prev ? { ...prev, records: { ...prev.records, [SERVER_TYPE[mode]]: server } } : prev));
    }

    if (mode === 'check_in') {
      keepLocal(mode, payload, server);
      saveTripProgressMeta(currentDriverId, currentOrder.id, {
        checkInAt: payload.formattedTime || new Date().toISOString(),
      });
      setFaceModalMode(null);
      setRevisitFirstStep(false);
      setStatusNotice({
        type: 'success',
        text: 'Absen ambil kunci di pool tersimpan. Lanjut ambil 1 foto kondisi mobil & odometer.',
      });
      return;
    }

    if (mode === 'pickup') {
      // WITH_DRIVER Tahap 1a: absen jemput menyatu di awal → lanjut foto kondisi mobil
      keepLocal(mode, payload, server);
      saveTripProgressMeta(currentDriverId, currentOrder.id, {
        pickupAt: payload.formattedTime || new Date().toISOString(),
      });
      setFaceModalMode(null);
      setRevisitFirstStep(false);
      setStatusNotice({
        type: 'success',
        text: 'Absen jemput tersimpan. Lanjut ambil 1 foto kondisi mobil & odometer untuk mulai perjalanan.',
      });
      return;
    }

    // WITH_DRIVER Tahap 2: Absen pulang di pool → selesaikan tugas (COMPLETED)
    keepLocal(mode, payload, server);
    setFaceModalMode(null);
    setActionLoading(true);
    try {
      if (!isDemo && currentOrder.status === 'ONGOING') {
        await completeDriverTaskApi(currentOrder.id, {
          lat: payload.coords?.lat,
          lng: payload.coords?.lng,
          notes: trip.notes ? `Kondisi: ${trip.notes.trim()}` : undefined,
        });
      }

      const completedAt = new Date().toISOString();
      const finishedSnapshot = { ...currentOrder, status: 'COMPLETED' };
      setCompletedOrderSnapshot(finishedSnapshot);

      if (currentOrder.isDemo) {
        const updatedDemo = updateDevDemoTaskStatusById(currentDriverId, currentOrder.id, 'COMPLETED');
        if (updatedDemo) setDemoOrder(updatedDemo);
      } else {
        clearTripProgressMeta(currentDriverId, currentOrder.id);
      }

      updateTrip({ completedAt });
      setStatusNotice({
        type: 'success',
        text: `Trip #${currentOrder.orderCode} selesai. Bukti absen jemput & pulang tersimpan menunggu verifikasi admin.`,
      });
      if (!isDemo) {
        await loadOrders();
        await loadAttendance();
      }
    } catch (err) {
      setStatusNotice({
        type: 'error',
        text: `${err.message || 'Gagal menyelesaikan trip.'} Absen pulang sudah tersimpan, tekan "Absen Pulang di Pool" lagi.`,
      });
    } finally {
      setActionLoading(false);
    }
  };

  /** Dipanggil pop-up kamera serah terima kunci (khusus SELF_DRIVE Tahap 2 → PICKUP). */
  const handleHandoverConfirm = async (payload) => {
    if (!currentOrder) return;
    let server = null;
    if (!isDemo) {
      const res = await submitAttendanceApi(currentOrder.id, {
        type: 'PICKUP',
        file: payload.file,
        coords: payload.coords,
      });
      server = res.data;
      setServerAttendance((prev) =>
        prev
          ? { ...prev, handoverCompleted: true, records: { ...prev.records, PICKUP: server } }
          : prev
      );
    }

    keepLocal('pickup', payload, server);
    setHandoverModalOpen(false);

    const completedAt = new Date().toISOString();
    const finishedSnapshot = {
      ...currentOrder,
      status: 'ONGOING',
      driverHandoverDone: true,
      driverHandoverAt: completedAt,
    };
    setCompletedOrderSnapshot(finishedSnapshot);

    if (currentOrder.isDemo) {
      const updatedDemo = updateDevDemoTaskStatusById(currentDriverId, currentOrder.id, 'ONGOING', {
        driverHandoverDone: true,
        driverHandoverAt: completedAt,
      });
      if (updatedDemo) setDemoOrder(updatedDemo);
    } else {
      clearTripProgressMeta(currentDriverId, currentOrder.id);
    }

    updateTrip({ completedAt });
    setStatusNotice({
      type: 'success',
      text: `Kunci #${currentOrder.orderCode} berhasil diserahkan ke client. Tugas antar Anda selesai & masuk ke Riwayat; status sewa mobil tetap Berjalan hingga dikembalikan ke Admin.`,
    });

    if (!isDemo) {
      await loadOrders();
      await loadAttendance();
    }
  };

  const handleConditionPhotoConfirm = (photoPayload) => {
    if (!currentOrder) return;
    setConditionCameraOpen(false);
    updateTrip((prev) => {
      if (prev.conditionPhoto?.previewUrl) URL.revokeObjectURL(prev.conditionPhoto.previewUrl);
      return { ...prev, conditionPhoto: photoPayload };
    });
    saveTripProgressMeta(currentDriverId, currentOrder.id, { hasConditionPhoto: true });
    setStatusNotice({
      type: 'success',
      text: isSelfDrive
        ? 'Foto kondisi mobil ber-watermark tersimpan. Anda siap mengantar mobil ke client.'
        : 'Foto kondisi mobil ber-watermark tersimpan. Anda siap memulai perjalanan bersama penumpang.',
    });
  };

  const handleRemoveConditionPhoto = () => {
    if (!currentOrder) return;
    updateTrip((prev) => {
      if (prev.conditionPhoto?.previewUrl) URL.revokeObjectURL(prev.conditionPhoto.previewUrl);
      return { ...prev, conditionPhoto: null };
    });
    saveTripProgressMeta(currentDriverId, currentOrder.id, { hasConditionPhoto: false });
  };

  const handleStartAfterCondition = async () => {
    if (!currentOrder || !hasFirstAttendance || !hasLocalOrServerCondition) return;
    setStatusNotice(null);
    setActionLoading(true);
    try {
      let gps = effectiveCoords;
      if (!isSelfDrive && !isDemo && currentOrder.status === 'CONFIRMED') {
        gps = (await ensureGps()) || effectiveCoords;
        if (!gps?.lat || !gps?.lng) {
          setStatusNotice({
            type: 'error',
            text: 'Aktifkan izin lokasi (GPS) terlebih dahulu agar perjalanan bersama penumpang terpantau admin.',
          });
          return;
        }
      }

      if (!isDemo) {
        if (trip.conditionPhoto?.file) {
          const res = await submitCheckInConditionApi(currentOrder.id, {
            file: trip.conditionPhoto.file,
            odometerKm: trip.odometerKm,
            notes: trip.notes,
          });
          const anchorKey = isSelfDrive ? 'CHECK_IN' : 'PICKUP';
          setServerAttendance((prev) =>
            prev ? { ...prev, records: { ...prev.records, [anchorKey]: res.data } } : prev
          );
        }

        // Hanya panggil startTask jika status masih CONFIRMED.
        // Bila Admin sudah telanjur klik ONGOING, langsung lanjut tanpa error (anti-deadlock).
        if (currentOrder.status === 'CONFIRMED') {
          if (isSelfDrive) {
            await startDriverTaskApi(currentOrder.id, { gpsGranted: false });
          } else {
            await startDriverTaskApi(currentOrder.id, { gpsGranted: true, lat: gps.lat, lng: gps.lng });
          }
        }
      }

      const startedAt = new Date().toISOString();
      updateTrip({ tripStartedAt: startedAt });
      saveTripProgressMeta(currentDriverId, currentOrder.id, {
        tripStartedAt: startedAt,
        odometerKm: trip.odometerKm,
        notes: trip.notes,
        hasConditionPhoto: true,
      });

      if (currentOrder.isDemo) {
        const updatedDemo = updateDevDemoTaskStatusById(currentDriverId, currentOrder.id, 'ONGOING');
        if (updatedDemo) setDemoOrder(updatedDemo);
      } else {
        setActiveOrders((prev) =>
          prev.map((o) => (String(o.id) === String(currentOrder.id) ? { ...o, status: 'ONGOING' } : o))
        );
      }

      setStatusNotice({
        type: 'success',
        text: isSelfDrive
          ? `Pengantaran #${currentOrder.orderCode} dimulai (tanpa live GPS di jalan). Foto serah terima kunci bersama client setibanya di lokasi.`
          : `Perjalanan #${currentOrder.orderCode} dimulai. Lokasi GPS aktif selama membawa penumpang hingga absen pulang di pool.`,
      });
    } catch (err) {
      setStatusNotice({ type: 'error', text: err.message || 'Gagal memulai tugas.' });
    } finally {
      setActionLoading(false);
    }
  };

  const handleCreateAnotherDemoTrip = (serviceType = 'WITH_DRIVER') => {
    if (!currentDriverId) return;
    const { created } = addDevDemoTask(currentDriverId, serviceType);
    if (!created) return;
    setDemoOrder(created);
    setCompletedOrderSnapshot(null);
    setRevisitFirstStep(false);
    setStatusNotice({
      type: 'success',
      text: `Tugas uji baru #${created.orderCode} dibuat. Riwayat sebelumnya tetap tersimpan.`,
    });
    navigate(`/driver/absen?demo=${encodeURIComponent(created.id)}`, { replace: true });
  };

  const handleResetDemoTrip = () => {
    if (!currentOrder?.isDemo) return;
    updateTrip((prev) => {
      if (prev.checkIn?.previewUrl) URL.revokeObjectURL(prev.checkIn.previewUrl);
      if (prev.conditionPhoto?.previewUrl) URL.revokeObjectURL(prev.conditionPhoto.previewUrl);
      if (prev.pickup?.previewUrl) URL.revokeObjectURL(prev.pickup.previewUrl);
      if (prev.checkOut?.previewUrl) URL.revokeObjectURL(prev.checkOut.previewUrl);
      return createEmptyTripRecord();
    });
    clearTripProgressMeta(currentDriverId, currentOrder.id);
    const updatedDemo = updateDevDemoTaskStatusById(currentDriverId, currentOrder.id, 'CONFIRMED', {
      driverHandoverDone: false,
      driverHandoverAt: null,
    });
    if (updatedDemo) setDemoOrder(updatedDemo);
    setCompletedOrderSnapshot(null);
    setRevisitFirstStep(false);
    setStatusNotice(null);
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-md md:max-w-2xl">
        <div className="card space-y-4 p-5" role="status" aria-busy="true">
          <div className="flex gap-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-2 flex-1 rounded-full" />)}</div>
          <Skeleton className="h-6 w-2/3" />
          <Skeleton className="h-40 w-full rounded-2xl" />
          <Skeleton className="h-11 w-full rounded-xl" />
        </div>
      </div>
    );
  }

  if (!currentOrder) {
    return (
      <div className="stagger mx-auto max-w-md space-y-4 md:max-w-2xl">
        <Link
          to="/driver"
          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl px-2 text-sm font-semibold text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" /> Kembali ke Daftar Tugas
        </Link>

        <section className="anim-fade-up rounded-[28px] border border-[#EAE3D4] bg-white p-6 text-center shadow-2xs dark:border-white/[0.08] dark:bg-[#151E19]">
          <span className="anim-float mx-auto grid h-14 w-14 place-items-center rounded-full bg-[#F5EFDF] text-[#1D5039] dark:bg-[#E5DECD] dark:text-[#121C17]">
            <Lock className="h-6 w-6" />
          </span>
          <h1 className="mt-4 text-lg font-bold tracking-tight text-[#13261D] dark:text-white">
            Belum Ada Tugas
          </h1>
          <p className="mx-auto mt-1 max-w-xs text-xs text-[#6C6B5A] dark:text-[#A69A80]">
            Absen terbuka otomatis saat ada tugas masuk.
          </p>
          <div className="mt-5 flex flex-col justify-center gap-2 sm:flex-row">
            <Link
              to="/driver"
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-[#22352B] px-5 text-sm font-bold text-[#FFFFFF] transition hover:bg-[#31453B] dark:bg-[#E5DECD] dark:text-[#121C17]"
            >
              <ArrowLeft className="h-4 w-4" /> Kembali
            </Link>
            <Button variant="secondary" onClick={loadOrders} className="min-h-11 rounded-full">
              <RefreshCw className="h-4 w-4" /> Cek Lagi
            </Button>
          </div>
        </section>
      </div>
    );
  }

  const stageHeaderTitle = isSelfDrive
    ? {
        first_attendance: '1/3 · Ambil Kunci di Pool',
        condition_photo: '2/3 · Foto Kondisi Mobil',
        second_stage: '3/3 · Serah Terima Kunci',
        completed: 'Kunci Diserahkan',
      }[activeStage]
    : {
        first_attendance: '1/3 · Absen Jemput',
        condition_photo: '2/3 · Foto Kondisi Mobil',
        second_stage: '3/3 · Jalan & Pulang Pool',
        completed: 'Trip Selesai',
      }[activeStage];

  const stepperSteps = isSelfDrive
    ? [
        { num: 1, label: 'Ambil Kunci', icon: ScanFace, done: stageStepNumber > 1, active: stageStepNumber === 1 },
        { num: 2, label: 'Foto Mobil', icon: Camera, done: stageStepNumber > 2, active: stageStepNumber === 2 },
        { num: 3, label: 'Serah Kunci', icon: KeyRound, done: stageStepNumber > 3, active: stageStepNumber === 3 },
      ]
    : [
        { num: 1, label: 'Jemput', icon: MapPin, done: stageStepNumber > 1, active: stageStepNumber === 1 },
        { num: 2, label: 'Foto Mobil', icon: Camera, done: stageStepNumber > 2, active: stageStepNumber === 2 },
        { num: 3, label: 'Pulang Pool', icon: Flag, done: stageStepNumber > 3, active: stageStepNumber === 3 },
      ];

  const openPhoto = (title, meta) => (url) => setZoomedPhoto({ url, title, meta });
  const firstLocal = isSelfDrive ? trip.checkIn : trip.pickup;
  const firstServer = isSelfDrive ? records.CHECK_IN : records.PICKUP;
  const firstLabel = isSelfDrive ? 'Absen Ambil Kunci di Pool' : 'Absen Jemput di Lokasi';

  return (
    <div className="stagger mx-auto max-w-md space-y-4 md:max-w-2xl">
      {/* Tautan kembali */}
      <div className="flex items-center justify-between gap-2">
        <Link
          to="/driver"
          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl px-2 text-sm font-semibold text-[#626150] transition hover:bg-[#F1EBDB] hover:text-[#13261D] dark:text-[#A69A80] dark:hover:bg-white/[0.06] dark:hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" /> Kembali
        </Link>
        <div className="flex items-center gap-1.5">
          <Badge tone={isSelfDrive ? 'blue' : 'brand'}>
            {isSelfDrive ? 'Lepas Kunci · Antar' : 'Dengan Driver'}
          </Badge>
          {currentOrder.isDemo && <Badge tone="violet">Simulasi</Badge>}
        </div>
      </div>

      {/* SHELL UTAMA */}
      <div className="overflow-hidden rounded-[30px] border border-[#E6E0D0] bg-[#F1EBDB] p-2 shadow-[0_10px_28px_rgba(16,52,42,0.08)] dark:border-white/[0.08] dark:bg-[#0E1713] dark:shadow-[0_14px_34px_rgba(0,0,0,0.35)]">
        {/* Header kartu progres */}
        <section className="driver-hero-dark rounded-[24px] border border-white/[0.08] p-5 text-white">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="rounded-full bg-[#E5DECD] px-2.5 py-0.5 text-[11px] font-bold text-[#121C17]">
                  {stageHeaderTitle}
                </span>
                {currentOrder.isDemo && (
                  <span className="rounded-full bg-white/12 px-2 py-0.5 text-[10px] font-bold text-[#9DC0AD]">
                    Uji Lokal
                  </span>
                )}
              </div>
              <h1 className="driver-display mt-2 truncate text-2xl font-bold tracking-tight text-white tabular-nums">
                #{currentOrder.orderCode}
              </h1>
              <p className="mt-0.5 truncate text-xs text-[#AEA388]">
                {currentOrder.carType?.name || 'Unit Rental'} ·{' '}
                <span className="font-mono font-bold text-white/90">{currentOrder.carUnit?.plateNumber || '-'}</span>
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {!requestedOrderId && !currentOrder.isDemo && activeOrders.length > 1 && (
                <Select
                  size="sm"
                  align="right"
                  className="w-32 text-slate-900"
                  aria-label="Pilih pesanan aktif"
                  value={String(currentOrder.id)}
                  onChange={(v) => {
                    setSelectedOrderId(String(v));
                    setRevisitFirstStep(false);
                  }}
                  options={activeOrders.map((ord) => ({ value: String(ord.id), label: `#${ord.orderCode}` }))}
                />
              )}
              <button
                type="button"
                onClick={loadOrders}
                aria-label="Muat ulang data trip"
                className="grid h-9 w-9 place-items-center rounded-full bg-white/10 text-white transition hover:bg-white/15"
              >
                <RefreshCw className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Stepper 3 langkah ringkas */}
          <div className="mt-4 flex items-center" aria-label="Progres tahap absen">
            {stepperSteps.map((step, index, steps) => {
              const Icon = step.icon;
              return (
                <div key={step.num} className={`flex items-center ${index < steps.length - 1 ? 'flex-1' : ''}`}>
                  <div className="flex flex-col items-center gap-1">
                    <span
                      className={`grid h-8 w-8 shrink-0 place-items-center rounded-full transition ${
                        step.done
                          ? 'bg-[#E5DECD] text-[#121C17]'
                          : step.active
                            ? 'bg-white text-[#121C17] shadow-sm ring-4 ring-[#91B8A3]/30'
                            : 'border border-white/15 bg-white/[0.06] text-[#A69A80]'
                      }`}
                    >
                      {step.done ? <Check className="h-4 w-4 stroke-[2.5]" /> : <Icon className="h-4 w-4" />}
                    </span>
                    <span
                      className={`text-[10px] font-semibold whitespace-nowrap ${
                        step.active || step.done ? 'text-white' : 'text-[#A69A80]'
                      }`}
                    >
                      {step.label}
                    </span>
                  </div>
                  {index < steps.length - 1 && (
                    <span
                      className={`mx-2 -mt-4 flex-1 border-t-2 border-dashed ${
                        step.done ? 'border-[#91B8A3]/85' : 'border-white/15'
                      }`}
                    />
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* LAYAR STAGE AKTIF */}
        <div className="mt-2 space-y-4 rounded-[24px] bg-white p-5 text-[#13261D] dark:bg-[#151E19] dark:text-[#F9F3E3]">
          {statusNotice && (
            <div
              role={statusNotice.type === 'success' ? 'status' : 'alert'}
              className={`flex items-start gap-2.5 rounded-2xl border px-3.5 py-3 text-sm ${
                statusNotice.type === 'success'
                  ? 'border-[#E0D8C5] bg-[#F5EFDF] text-[#174933] dark:border-[#91B8A3]/35 dark:bg-[#1F2823] dark:text-[#9DC0AD]'
                  : 'border-red-200 bg-red-50 text-red-700 dark:border-red-900/50 dark:bg-red-950/50 dark:text-red-300'
              }`}
            >
              {statusNotice.type === 'success' ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              ) : (
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              )}
              <p className="min-w-0 flex-1">{statusNotice.text}</p>
            </div>
          )}

          {/* ================= STAGE 1: ABSEN AWAL =================
              SELF_DRIVE  → Ambil Kunci & Mobil di Pool (CHECK_IN)
              WITH_DRIVER → Absen Jemput di Lokasi Pelanggan (PICKUP) */}
          {activeStage === 'first_attendance' && (
            <section className="anim-fade-up space-y-4">
              <div className="flex flex-col items-center pt-2 text-center">
                <span className="grid h-16 w-16 place-items-center rounded-full bg-[#F5EFDF] text-[#1D5039] shadow-2xs dark:bg-[#E5DECD] dark:text-[#121C17]">
                  {isSelfDrive ? <KeyRound className="h-8 w-8" /> : <MapPin className="h-8 w-8" />}
                </span>
                <h2 className="mt-3 text-xl font-bold tracking-tight text-[#13261D] dark:text-white">
                  {isSelfDrive ? 'Absen Ambil Kunci di Pool' : 'Absen Jemput Pelanggan'}
                </h2>
                <p className="mt-1 max-w-xs text-xs text-[#6C6B5A] dark:text-[#A69A80]">
                  {isSelfDrive
                    ? 'Wajib dilakukan di pool saat mengambil kunci & unit sebelum diantar ke client.'
                    : 'Absen awal menyatu di lokasi penjemputan pelanggan sebelum perjalanan dimulai.'}
                </p>
              </div>

              {isSelfDrive ? (
                <div className="flex items-start gap-2 rounded-2xl border border-[#EAE3D4] bg-[#F9F3E3] p-3 text-xs dark:border-white/[0.08] dark:bg-white/[0.04]">
                  <Flag className="mt-0.5 h-4 w-4 shrink-0 text-[#1D5039] dark:text-[#9DC0AD]" />
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-[#13261D] dark:text-white">{poolConfig?.name || 'Pool'}</p>
                    <p className="mt-0.5 text-[11px] text-[#6C6B5A] dark:text-[#AEA388]">
                      {poolConfig
                        ? `Wajib berada dalam radius ${poolConfig.radiusMeters} m dari pool (dicek server).`
                        : 'Memuat titik pool…'}
                    </p>
                  </div>
                </div>
              ) : (
                <div className="space-y-2 rounded-2xl border border-[#EAE3D4] bg-[#F9F3E3] p-3.5 text-xs dark:border-white/[0.08] dark:bg-white/[0.04]">
                  <div className="flex items-start gap-2">
                    <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                    <div className="min-w-0 flex-1">
                      <p className="font-bold text-[#13261D] dark:text-white">{currentOrder.customer?.name || 'Pelanggan'}</p>
                      <p className="mt-0.5 text-[#6C6B5A] dark:text-[#AEA388]">{currentOrder.pickupAddress || '-'}</p>
                      <p className="mt-1 text-[11px] text-[#6C6B5A] dark:text-[#AEA388]">
                        {pickupPoint
                          ? `Absen jemput hanya bisa dalam radius ${pickupPoint.radiusMeters} m dari pin pelanggan (dicek server).`
                          : 'Pelanggan tidak memasang pin: koordinat GPS Anda tetap dicatat untuk dicek admin.'}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <Button as="a" href={buildPickupMapsUrl(currentOrder)} target="_blank" rel="noreferrer" variant="secondary" size="sm" className="min-h-9 flex-1 rounded-full">
                      <Navigation className="h-3.5 w-3.5" /> Arah ke Lokasi
                    </Button>
                    {currentOrder.customer?.phone && (
                      <Button as="a" href={`tel:${currentOrder.customer.phone}`} variant="secondary" size="sm" className="min-h-9 flex-1 rounded-full">
                        <Phone className="h-3.5 w-3.5" /> Telpon
                      </Button>
                    )}
                  </div>
                </div>
              )}

              {/* Absen sebelumnya ditolak admin → harus diulang */}
              {firstServer?.status === 'REJECTED' && (
                <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-3 text-xs text-red-800 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-200">
                  <p className="font-bold">{firstLabel} ditolak admin. Silakan absen ulang.</p>
                  {firstServer.reviewNote && <p className="mt-0.5">Alasan: {firstServer.reviewNote}</p>}
                </div>
              )}

              {(firstLocal || valid(firstServer)) && (
                <div className="flex items-center gap-3 rounded-2xl border border-[#E0D8C5] bg-[#FAF4E4] p-2.5 dark:border-[#91B8A3]/25 dark:bg-[#1F2823]">
                  <AttendanceThumb
                    localUrl={firstLocal?.previewUrl}
                    serverId={firstServer?.id}
                    alt={firstLabel}
                    className="h-14 w-12 rounded-xl"
                    onOpen={openPhoto(firstLabel, firstLocal?.formattedTime)}
                  />
                  <div className="min-w-0 flex-1 text-xs">
                    <p className="inline-flex items-center gap-1 font-bold text-[#184A34] dark:text-[#9DC0AD]">
                      <ShieldCheck className="h-3.5 w-3.5" /> {firstLabel} diambil
                    </p>
                    <p className="mt-0.5 truncate text-[#6C6B5A] tabular-nums dark:text-[#AEA388]">
                      {firstLocal?.formattedTime || ''}
                    </p>
                    <AttendanceStatusBadges server={firstLocal?.server || firstServer} local={firstLocal} />
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => handleOpenFaceModal(isSelfDrive ? 'check_in' : 'pickup')}
                  className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-[#22352B] px-5 text-sm font-bold text-[#FFFFFF] shadow-sm transition hover:bg-[#31453B] dark:bg-[#E5DECD] dark:text-[#121C17] dark:hover:bg-[#D7CEB8]"
                >
                  <ScanFace className="h-5 w-5" />
                  {hasFirstAttendance
                    ? 'Absen Ulang'
                    : isSelfDrive
                      ? 'Buka Kamera Absen Pool'
                      : 'Buka Kamera Absen Jemput'}
                </button>

                {hasFirstAttendance && (
                  <Button
                    variant="secondary"
                    size="sm"
                    className="min-h-10 w-full rounded-full"
                    onClick={() => setRevisitFirstStep(false)}
                  >
                    Lanjut Foto Mobil <ArrowRight className="h-4 w-4" />
                  </Button>
                )}
              </div>
            </section>
          )}

          {/* ================= STAGE 2: FOTO KONDISI MOBIL & ODOMETER ================= */}
          {activeStage === 'condition_photo' && (
            <section className="anim-fade-up space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold tracking-tight text-[#13261D] dark:text-white">
                    Foto Kondisi Mobil
                  </h2>
                  <p className="text-xs text-[#6C6B5A] dark:text-[#A69A80]">
                    {isSelfDrive
                      ? '1 foto kondisi unit & odometer sebelum keluar pool'
                      : '1 foto kondisi unit & odometer saat penjemputan'}
                  </p>
                </div>
                <Badge tone={hasLocalOrServerCondition ? 'brand' : 'slate'} className="shrink-0 tabular-nums">
                  {hasLocalOrServerCondition ? '1/1' : '0/1'}
                </Badge>
              </div>

              {/* Ringkasan kecil Tahap 1 */}
              <div className="flex items-center justify-between gap-2 rounded-2xl border border-brand-200/80 bg-brand-50/50 px-3 py-2 text-xs dark:border-brand-800/60 dark:bg-brand-950/30">
                <div className="flex min-w-0 items-center gap-2">
                  <AttendanceThumb
                    localUrl={firstLocal?.previewUrl}
                    serverId={firstServer?.id}
                    alt={firstLabel}
                    className="h-9 w-9 rounded-full ring-2 ring-brand-500/40"
                    onOpen={openPhoto(firstLabel, firstLocal?.formattedTime)}
                  />
                  <div className="min-w-0">
                    <p className="truncate font-bold text-brand-800 dark:text-brand-200">
                      Tahap 1 · {firstLabel}
                    </p>
                    <AttendanceStatusBadges server={firstLocal?.server || firstServer} local={firstLocal} />
                  </div>
                </div>
                {firstServer?.status !== 'APPROVED' && (
                  <button
                    type="button"
                    onClick={() => {
                      setStatusNotice(null);
                      setRevisitFirstStep(true);
                    }}
                    className="inline-flex min-h-8 shrink-0 items-center gap-1 rounded-lg px-2 text-[11px] font-bold text-brand-700 transition hover:bg-brand-100/70 dark:text-brand-300 dark:hover:bg-brand-900/50"
                  >
                    <RotateCcw className="h-3 w-3" /> Ulangi
                  </button>
                )}
              </div>

              {/* Slot 1 Foto Kondisi Mobil */}
              {trip.conditionPhoto?.previewUrl ? (
                <div className="space-y-2.5 rounded-2xl border border-brand-500/60 bg-slate-50/70 p-2.5 dark:bg-slate-800/40">
                  <div className="relative aspect-[4/3] w-full overflow-hidden rounded-xl bg-slate-950">
                    <img
                      src={trip.conditionPhoto.previewUrl}
                      alt="Foto kondisi mobil ber-watermark"
                      onClick={() =>
                        setZoomedPhoto({
                          url: trip.conditionPhoto.previewUrl,
                          title: 'Foto Kondisi Mobil',
                          meta: `${trip.conditionPhoto.formattedTime} · ${formatKb(trip.conditionPhoto.size)}`,
                        })
                      }
                      className="h-full w-full cursor-pointer object-cover"
                    />
                    <span className="absolute top-2 left-2 rounded-full bg-slate-950/80 px-2.5 py-0.5 text-[11px] font-bold text-white tabular-nums">
                      {formatKb(trip.conditionPhoto.size)}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setZoomedPhoto({
                          url: trip.conditionPhoto.previewUrl,
                          title: 'Foto Kondisi Mobil',
                          meta: `${trip.conditionPhoto.formattedTime} · ${formatKb(trip.conditionPhoto.size)}`,
                        })
                      }
                      aria-label="Perbesar foto kondisi mobil"
                      className="absolute right-2 bottom-2 grid h-10 w-10 place-items-center rounded-full bg-slate-950/75 text-white hover:bg-slate-950"
                    >
                      <Eye className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={handleRemoveConditionPhoto}
                      aria-label="Hapus foto kondisi mobil"
                      className="absolute top-2 right-2 grid h-10 w-10 place-items-center rounded-full bg-slate-950/75 text-white hover:bg-red-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>

                  <Button type="button" size="sm" variant="secondary" className="min-h-10 w-full" onClick={handleOpenConditionCamera}>
                    <Camera className="h-4 w-4" /> Ambil Ulang via Kamera
                  </Button>
                </div>
              ) : hasConditionSubmittedOnServer && firstServer?.id ? (
                <div className="flex items-center gap-3 rounded-2xl border border-brand-500/50 bg-brand-50/40 p-3 dark:bg-brand-950/30">
                  <AttendanceThumb
                    serverId={firstServer.id}
                    kind="condition"
                    alt="Foto kondisi mobil tersimpan"
                    className="h-16 w-20 rounded-xl"
                    onOpen={openPhoto('Foto Kondisi Mobil', 'Tersimpan di server')}
                  />
                  <div className="min-w-0 flex-1 text-xs">
                    <p className="font-bold text-brand-800 dark:text-brand-200">Foto kondisi mobil tersimpan di server</p>
                    <button
                      type="button"
                      onClick={handleOpenConditionCamera}
                      className="mt-1 font-semibold text-brand-700 underline dark:text-brand-300"
                    >
                      Ambil ulang foto kondisi
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={handleOpenConditionCamera}
                  className="flex aspect-[16/10] w-full flex-col items-center justify-center gap-2.5 rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50/70 px-4 text-center text-slate-500 transition hover:border-brand-500 hover:bg-brand-50/30 hover:text-brand-700 dark:border-slate-700 dark:bg-slate-800/40 dark:hover:text-brand-300"
                >
                  <span className="grid h-14 w-14 place-items-center rounded-2xl bg-brand-50 text-brand-700 dark:bg-brand-950/70 dark:text-brand-300">
                    <Camera className="h-7 w-7" />
                  </span>
                  <div>
                    <p className="text-sm font-extrabold text-slate-900 dark:text-white">
                      Ambil Foto Kondisi Mobil
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      Buka kamera pop-up langsung (bukan galeri) · otomatis watermark ≤ 1 MB
                    </p>
                  </div>
                </button>
              )}

              {/* Input Odometer & Catatan */}
              <div className="grid gap-2.5 sm:grid-cols-3">
                <label className="block">
                  <span className="field-label">Odometer (km)</span>
                  <input
                    type="number"
                    min="0"
                    inputMode="numeric"
                    value={trip.odometerKm}
                    onChange={(e) => {
                      const val = e.target.value;
                      updateTrip({ odometerKm: val });
                      saveTripProgressMeta(currentDriverId, currentOrder.id, { odometerKm: val });
                    }}
                    placeholder="Mis. 42510"
                    className="input tabular-nums"
                  />
                </label>
                <label className="block sm:col-span-2">
                  <span className="field-label">Catatan kondisi (opsional)</span>
                  <input
                    type="text"
                    maxLength={300}
                    value={trip.notes}
                    onChange={(e) => {
                      const val = e.target.value;
                      updateTrip({ notes: val });
                      saveTripProgressMeta(currentDriverId, currentOrder.id, { notes: val });
                    }}
                    placeholder="Mis. BBM penuh, baret halus bumper kiri"
                    className="input"
                  />
                </label>
              </div>

              {/* Tombol aksi utama Stage 2 */}
              <div className="space-y-2 pt-1">
                <button
                  type="button"
                  disabled={!hasLocalOrServerCondition || actionLoading}
                  onClick={handleStartAfterCondition}
                  className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-[#22352B] px-5 text-sm font-bold text-[#FFFFFF] shadow-sm transition hover:bg-[#31453B] disabled:opacity-45 dark:bg-[#E5DECD] dark:text-[#121C17] dark:hover:bg-[#D7CEB8]"
                >
                  <Play className="h-4 w-4 fill-current" />
                  {actionLoading
                    ? 'Memproses…'
                    : !hasLocalOrServerCondition
                      ? 'Ambil Foto Kondisi Dulu'
                      : isSelfDrive
                        ? currentOrder.status === 'ONGOING'
                          ? 'Simpan & Lanjut Antar Kunci'
                          : 'Mulai Antar ke Client'
                        : currentOrder.status === 'ONGOING'
                          ? 'Simpan & Lanjut Perjalanan'
                          : 'Mulai Perjalanan'}
                </button>

                {firstServer?.status !== 'APPROVED' && (
                  <button
                    type="button"
                    onClick={() => {
                      setStatusNotice(null);
                      setRevisitFirstStep(true);
                    }}
                    className="flex min-h-10 w-full items-center justify-center gap-1.5 rounded-full text-xs font-semibold text-[#6C6B5A] transition hover:bg-[#F5EEDE] hover:text-[#13261D] dark:text-[#A69A80] dark:hover:bg-white/[0.06] dark:hover:text-white"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" /> Ulangi {isSelfDrive ? 'Absen Pool' : 'Absen Jemput'}
                  </button>
                )}
              </div>
            </section>
          )}

          {/* ================= STAGE 3A (SELF_DRIVE): ANTAR & SERAH TERIMA KUNCI ================= */}
          {activeStage === 'second_stage' && isSelfDrive && (
            <section className="anim-fade-up space-y-4">
              <div className="flex flex-col items-center pt-1 text-center">
                <span className="driver-accent-sheen grid h-14 w-14 place-items-center rounded-full text-[#121C17] shadow-sm">
                  <KeyRound className="h-7 w-7" />
                </span>
                <h2 className="mt-3 text-xl font-bold tracking-tight text-[#13261D] dark:text-white">
                  Antar &amp; Serah Terima Kunci
                </h2>
                <p className="mt-1 max-w-xs text-xs text-[#6C6B5A] dark:text-[#A69A80]">
                  Setibanya di lokasi client, ambil foto serah terima kunci bersama client (ber-timestamp &amp; GPS).
                </p>
              </div>

              <div className="flex items-start gap-2 rounded-2xl border border-[#E9E3D3] bg-[#FAF6EC] px-3 py-2.5 text-xs text-[#345544] dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-[#C2B79B]">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  Pelacakan GPS di perjalanan tidak aktif untuk lepas kunci. <strong>GPS dipakai kembali saat foto serah terima kunci</strong> di lokasi client.
                </span>
              </div>

              {/* Ringkasan ambil kunci di pool */}
              <div className="flex items-center gap-3 rounded-2xl border border-[#E0D8C5] bg-[#FAF4E4] p-2.5 dark:border-[#91B8A3]/25 dark:bg-[#1F2823]">
                <AttendanceThumb
                  localUrl={trip.checkIn?.previewUrl}
                  serverId={records.CHECK_IN?.id}
                  alt="Ambil kunci di pool"
                  className="h-14 w-12 rounded-xl"
                  onOpen={openPhoto('Absen Ambil Kunci di Pool', trip.checkIn?.formattedTime)}
                />
                <div className="min-w-0 flex-1 text-xs">
                  <p className="inline-flex items-center gap-1 font-bold text-[#184A34] dark:text-[#9DC0AD]">
                    <ShieldCheck className="h-3.5 w-3.5" /> Kunci &amp; unit diambil dari pool
                  </p>
                  <AttendanceStatusBadges server={trip.checkIn?.server || records.CHECK_IN} local={trip.checkIn} />
                </div>
              </div>

              {/* Info tujuan antar client */}
              <div className="space-y-2 rounded-2xl border border-[#EAE3D4] bg-[#F9F3E3] p-3.5 text-xs dark:border-white/[0.08] dark:bg-white/[0.04]">
                <div className="flex items-start gap-2">
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-[#13261D] dark:text-white">{currentOrder.customer?.name || 'Pelanggan'}</p>
                    <p className="mt-0.5 text-[#6C6B5A] dark:text-[#AEA388]">{currentOrder.pickupAddress || '-'}</p>
                    <p className="mt-1 text-[11px] text-[#6C6B5A] dark:text-[#AEA388]">
                      {pickupPoint
                        ? `Serah terima kunci dicek dalam radius ${pickupPoint.radiusMeters} m dari pin lokasi client.`
                        : 'Pelanggan tidak memasang pin: koordinat GPS saat foto serah terima tetap tercatat.'}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  <Button as="a" href={buildPickupMapsUrl(currentOrder)} target="_blank" rel="noreferrer" variant="secondary" size="sm" className="min-h-9 flex-1 rounded-full">
                    <Navigation className="h-3.5 w-3.5" /> Arah ke Client
                  </Button>
                  {currentOrder.customer?.phone && (
                    <Button as="a" href={`tel:${currentOrder.customer.phone}`} variant="secondary" size="sm" className="min-h-9 flex-1 rounded-full">
                      <Phone className="h-3.5 w-3.5" /> Telpon
                    </Button>
                  )}
                </div>
              </div>

              {records.PICKUP?.status === 'REJECTED' && (
                <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-3 text-xs text-red-800 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-200">
                  <p className="font-bold">Foto serah terima kunci ditolak admin. Silakan foto ulang bersama client.</p>
                  {records.PICKUP.reviewNote && <p className="mt-0.5">Alasan: {records.PICKUP.reviewNote}</p>}
                </div>
              )}

              <div className="space-y-2 pt-1">
                <button
                  type="button"
                  disabled={actionLoading}
                  onClick={handleOpenHandoverModal}
                  className="driver-accent-sheen inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full border border-[#E0D8C5] px-5 text-sm font-bold text-[#133022] shadow-sm transition hover:opacity-95 disabled:opacity-50 dark:border-transparent dark:text-[#121C17]"
                >
                  <Camera className="h-4 w-4" />
                  Foto Serah Terima Kunci + Client
                </button>

                <Link
                  to="/driver"
                  className="flex min-h-10 w-full items-center justify-center gap-1.5 rounded-full text-xs font-semibold text-[#6C6B5A] transition hover:bg-[#F5EEDE] hover:text-[#13261D] dark:text-[#A69A80] dark:hover:bg-white/[0.06] dark:hover:text-white"
                >
                  <ArrowLeft className="h-3.5 w-3.5" /> Kembali
                </Link>
              </div>
            </section>
          )}

          {/* ================= STAGE 3B (WITH_DRIVER): SEDANG JALAN → ABSEN PULANG DI POOL ================= */}
          {activeStage === 'second_stage' && !isSelfDrive && (
            <section className="anim-fade-up space-y-4">
              <div className="flex flex-col items-center pt-1 text-center">
                <span className="driver-accent-sheen grid h-14 w-14 place-items-center rounded-full text-[#121C17] shadow-sm">
                  <Car className="h-7 w-7" />
                </span>
                <h2 className="mt-3 text-xl font-bold tracking-tight text-[#13261D] dark:text-white">
                  Sedang Jalan
                </h2>
                <p className="mt-1 max-w-xs text-xs text-[#6C6B5A] dark:text-[#A69A80]">
                  Pelanggan sudah dijemput. Lakukan absen pulang saat mobil benar-benar kembali ke pool.
                </p>
              </div>

              {/* Ringkasan absen jemput */}
              <div className="flex items-center gap-3 rounded-2xl border border-[#E0D8C5] bg-[#FAF4E4] p-2.5 dark:border-[#91B8A3]/25 dark:bg-[#1F2823]">
                <AttendanceThumb
                  localUrl={trip.pickup?.previewUrl}
                  serverId={records.PICKUP?.id}
                  alt="Absen jemput"
                  className="h-14 w-12 rounded-xl"
                  onOpen={openPhoto('Absen Jemput', trip.pickup?.formattedTime)}
                />
                <div className="min-w-0 flex-1 text-xs">
                  <p className="inline-flex items-center gap-1 font-bold text-[#184A34] dark:text-[#9DC0AD]">
                    <ShieldCheck className="h-3.5 w-3.5" /> Absen jemput &amp; kondisi tercatat
                  </p>
                  <AttendanceStatusBadges server={trip.pickup?.server || records.PICKUP} local={trip.pickup} />
                </div>
              </div>

              {/* Live GPS aktif khusus WITH_DRIVER */}
              {isDemo ? (
                <p className="flex items-center gap-2 rounded-2xl bg-slate-100 px-3 py-2.5 text-xs text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
                  <Radio className="h-4 w-4 shrink-0" /> Mode uji: lokasi tidak dikirim ke server.
                </p>
              ) : !isGpsGranted ? (
                <div role="alert" className="flex items-center gap-2 rounded-2xl bg-amber-50 px-3 py-2.5 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
                  <Radio className="h-4 w-4 shrink-0" />
                  <span className="flex-1 font-semibold">GPS mati. Nyalakan agar lokasi terkirim otomatis.</span>
                  <Button size="sm" variant="secondary" onClick={ensureGps}>Nyalakan GPS</Button>
                </div>
              ) : (
                <p role="status" className="flex items-center gap-2 rounded-2xl bg-brand-50 px-3 py-2.5 text-xs font-semibold text-brand-900 dark:bg-brand-950/50 dark:text-brand-100">
                  <Radio className="h-4 w-4 shrink-0 animate-pulse" />
                  {lastSentAt ? `Lokasi terkirim otomatis · terakhir ${formatTime(lastSentAt)}` : 'Mengirim lokasi otomatis…'}
                </p>
              )}

              {records.CHECK_OUT?.status === 'REJECTED' && (
                <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-3 text-xs text-red-800 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-200">
                  <p className="font-bold">Absen pulang ditolak admin. Silakan absen pulang ulang di pool.</p>
                  {records.CHECK_OUT.reviewNote && <p className="mt-0.5">Alasan: {records.CHECK_OUT.reviewNote}</p>}
                </div>
              )}

              <div className="space-y-2 rounded-2xl border border-[#EAE3D4] bg-[#F9F3E3] p-3.5 text-xs dark:border-white/[0.08] dark:bg-white/[0.04]">
                <div className="flex items-start gap-2">
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#1D5039] dark:text-[#9DC0AD]" />
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-[#13261D] dark:text-white">
                      {currentOrder.customer?.name || 'Pelanggan'}
                    </p>
                    <p className="mt-0.5 text-[#6C6B5A] dark:text-[#AEA388]">{currentOrder.pickupAddress || '-'}</p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  <Button as="a" href={buildPickupMapsUrl(currentOrder)} target="_blank" rel="noreferrer" variant="secondary" size="sm" className="min-h-9 flex-1 rounded-full">
                    <Navigation className="h-3.5 w-3.5" /> Maps
                  </Button>
                  {currentOrder.customer?.phone && (
                    <Button as="a" href={`tel:${currentOrder.customer.phone}`} variant="secondary" size="sm" className="min-h-9 flex-1 rounded-full">
                      <Phone className="h-3.5 w-3.5" /> Telpon
                    </Button>
                  )}
                </div>
              </div>

              <div className="space-y-2 pt-1">
                <button
                  type="button"
                  disabled={actionLoading}
                  onClick={() => handleOpenFaceModal('check_out')}
                  className="driver-accent-sheen inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full border border-[#E0D8C5] px-5 text-sm font-bold text-[#133022] shadow-sm transition hover:opacity-95 disabled:opacity-50 dark:border-transparent dark:text-[#121C17]"
                >
                  <Flag className="h-4 w-4" />
                  Absen Pulang di Pool
                </button>

                <Link
                  to="/driver"
                  className="flex min-h-10 w-full items-center justify-center gap-1.5 rounded-full text-xs font-semibold text-[#6C6B5A] transition hover:bg-[#F5EEDE] hover:text-[#13261D] dark:text-[#A69A80] dark:hover:bg-white/[0.06] dark:hover:text-white"
                >
                  <ArrowLeft className="h-3.5 w-3.5" /> Kembali
                </Link>
              </div>
            </section>
          )}

          {/* ================= STAGE 4: RINGKASAN SELESAI ================= */}
          {activeStage === 'completed' && (
            <section className="anim-fade-up space-y-4">
              <div className="flex flex-col items-center pt-2 text-center">
                <span className="driver-accent-sheen grid h-16 w-16 place-items-center rounded-full text-[#133022] shadow-sm dark:text-[#121C17]">
                  <CheckCircle2 className="h-8 w-8" />
                </span>
                <h2 className="mt-3 text-xl font-bold tracking-tight text-[#13261D] dark:text-white">
                  {isSelfDrive ? 'Kunci Diserahkan' : 'Trip Selesai'}
                </h2>
                <p className="mt-1 max-w-xs text-xs text-[#6C6B5A] dark:text-[#A69A80]">
                  {isSelfDrive
                    ? 'Tugas antar Anda selesai & masuk ke Riwayat. Status sewa mobil tetap Berjalan hingga dikembalikan ke Admin.'
                    : 'Bukti absen jemput & absen pulang tersimpan dan menunggu verifikasi admin.'}
                </p>
              </div>

              <ul className="space-y-2">
                {(isSelfDrive
                  ? [
                      { key: 'checkIn', type: 'CHECK_IN', title: 'Ambil kunci & kondisi di pool' },
                      { key: 'pickup', type: 'PICKUP', title: 'Serah terima kunci bersama client' },
                    ]
                  : [
                      { key: 'pickup', type: 'PICKUP', title: 'Absen jemput & kondisi mobil' },
                      { key: 'checkOut', type: 'CHECK_OUT', title: 'Absen pulang di pool' },
                    ]
                ).map((item) => {
                  const local = trip[item.key];
                  const server = local?.server || records[item.type];
                  return (
                    <li key={item.key} className="flex items-center gap-3 rounded-2xl border border-brand-500/30 bg-brand-50/40 p-2.5 dark:bg-brand-950/30">
                      <AttendanceThumb
                        localUrl={local?.previewUrl}
                        serverId={server?.id}
                        alt={item.title}
                        className="h-14 w-12 rounded-xl"
                        onOpen={openPhoto(item.title, local?.formattedTime)}
                      />
                      <div className="min-w-0 flex-1 text-xs">
                        <p className="font-bold text-brand-800 dark:text-brand-200">{item.title}</p>
                        {local?.formattedTime && <p className="truncate text-slate-500 tabular-nums">{local.formattedTime}</p>}
                        <AttendanceStatusBadges server={server} local={local} />
                      </div>
                    </li>
                  );
                })}
              </ul>

              <div className="space-y-2 pt-1">
                <Link
                  to="/driver"
                  className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-[#22352B] px-5 text-sm font-bold text-[#FFFFFF] shadow-sm transition hover:bg-[#31453B] dark:bg-[#E5DECD] dark:text-[#121C17]"
                >
                  <ArrowLeft className="h-4 w-4" /> Kembali ke Daftar Tugas
                </Link>

                {currentOrder.isDemo && (
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="min-h-10 rounded-full"
                      onClick={() => handleCreateAnotherDemoTrip(currentOrder.serviceType)}
                    >
                      <FlaskConical className="h-4 w-4" /> Buat Uji Baru
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="min-h-10 rounded-full"
                      onClick={handleResetDemoTrip}
                    >
                      <RotateCcw className="h-4 w-4" /> Ulangi Tugas Ini
                    </Button>
                  </div>
                )}
              </div>
            </section>
          )}
        </div>
      </div>

      {/* Pop-up kamera absen wajah: SELF_DRIVE check_in (pool) | WITH_DRIVER pickup (lokasi) & check_out (pool) */}
      <FaceAttendanceModal
        open={Boolean(faceModalMode)}
        mode={faceModalMode || (isSelfDrive ? 'check_in' : 'pickup')}
        serviceType={currentOrder.serviceType || 'WITH_DRIVER'}
        driverName={driverName}
        orderCode={currentOrder.orderCode}
        plateNumber={currentOrder.carUnit?.plateNumber || ''}
        coords={effectiveCoords}
        poolConfig={poolConfig}
        requirePoolGeofence={faceModalMode === 'check_in' || faceModalMode === 'check_out'}
        requirePickupGeofence={faceModalMode === 'pickup'}
        pickupPoint={pickupPoint}
        onRefreshGps={ensureGps}
        onSimulateTarget={handleSimulateTarget}
        isSimulated={Boolean(simulatedCoords)}
        onConfirm={handleFaceConfirm}
        onClose={() => setFaceModalMode(null)}
      />

      {/* Pop-up kamera serah terima kunci bersama client (khusus SELF_DRIVE Tahap 2) */}
      <HandoverCameraModal
        open={handoverModalOpen}
        driverName={driverName}
        customerName={currentOrder.customer?.name || 'Pelanggan'}
        orderCode={currentOrder.orderCode}
        plateNumber={currentOrder.carUnit?.plateNumber || ''}
        coords={effectiveCoords}
        pickupPoint={pickupPoint}
        locationLabel={currentOrder.pickupAddress || currentOrder.pickupCity || 'Lokasi Client'}
        onRefreshGps={ensureGps}
        onSimulateTarget={handleSimulateTarget}
        isSimulated={Boolean(simulatedCoords)}
        onConfirm={handleHandoverConfirm}
        onClose={() => setHandoverModalOpen(false)}
      />

      {/* Pop-up kamera langsung foto kondisi mobil (1 foto, tanpa galeri) */}
      <ConditionCameraModal
        open={conditionCameraOpen}
        driverName={driverName}
        orderCode={currentOrder.orderCode}
        plateNumber={currentOrder.carUnit?.plateNumber || ''}
        coords={effectiveCoords}
        locationLabel={isSelfDrive ? poolConfig?.name || 'Pool' : currentOrder.pickupCity || 'Palu'}
        odometerKm={trip.odometerKm}
        onRefreshGps={ensureGps}
        onConfirm={handleConditionPhotoConfirm}
        onClose={() => setConditionCameraOpen(false)}
      />

      {/* Lightbox Perbesar Foto Ber-Watermark */}
      {zoomedPhoto && (
        <div
          className="fixed inset-0 z-[1300] flex items-center justify-center bg-slate-950/85 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          onClick={() => setZoomedPhoto(null)}
        >
          <div
            className="w-full max-w-lg overflow-hidden rounded-3xl border border-slate-700 bg-slate-900 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-800 px-4 py-3 text-white">
              <div className="min-w-0">
                <p className="truncate text-sm font-bold">{zoomedPhoto.title}</p>
                {zoomedPhoto.meta && <p className="truncate text-xs text-slate-400 tabular-nums">{zoomedPhoto.meta}</p>}
              </div>
              <button
                type="button"
                onClick={() => setZoomedPhoto(null)}
                aria-label="Tutup pratinjau"
                className="grid h-10 w-10 place-items-center rounded-full text-slate-300 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="max-h-[75dvh] overflow-auto bg-slate-950">
              <img src={zoomedPhoto.url} alt={zoomedPhoto.title} className="mx-auto max-h-[75dvh] w-auto object-contain" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default DriverAttendancePage;
