// Halaman Absen Trip Driver (Dev 3 — Tampilan Per Stage):
// Hanya dapat diakses ketika ada tugas aktif yang masuk di Daftar Tugas Hari Ini
// (dibuka lewat kotak tugas: /driver/absen?orderId=<id> atau /driver/absen?demo=1 khusus dev).
// Tampilan 1 layar per tahap (tidak menumpuk semua langkah sekaligus):
// - Stage 1: Scan Wajah (Absen Mulai Trip) -> otomatis lanjut ke Stage 2
// - Stage 2: Foto Kondisi Mobil ber-watermark (1 foto via pop-up kamera, tanpa galeri) + Odometer/Catatan -> Mulai Perjalanan
// - Stage 3: Perjalanan Berlangsung -> Selesai Trip (Geofencing Pool + Scan Wajah Pulang)
// - Selesai: Ringkasan bukti trip selesai & kembali ke Daftar Tugas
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
  LocateFixed,
  Lock,
  MapPin,
  Navigation,
  Phone,
  Play,
  RefreshCw,
  RotateCcw,
  ScanFace,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import {
  completeDriverTaskApi,
  getDriverTasksApi,
  getMyDriverProfileApi,
  startDriverTaskApi,
} from '../api/driverApi';
import { useDriverLiveLocation } from '../hooks/useDriverLiveLocation';
import { useAuth } from '../../../lib/auth';
import { Badge, Button, Select, Spinner } from '../../../components/ui';
import { FaceAttendanceModal } from '../components/FaceAttendanceModal';
import { ConditionCameraModal } from '../components/ConditionCameraModal';
import { getPoolConfig } from '../utils/geofence';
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
    if (order?.id != null && ['CONFIRMED', 'ONGOING'].includes(order.status)) {
      map.set(String(order.id), order);
    }
  });
  return Array.from(map.values());
}

function buildPickupMapsUrl(order) {
  if (order?.pickupLat != null && order?.pickupLng != null) {
    return `https://www.google.com/maps/dir/?api=1&destination=${order.pickupLat},${order.pickupLng}`;
  }
  const query = [order?.pickupAddress, order?.pickupCity].filter(Boolean).join(', ');
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(query || 'Palu')}`;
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
  const [activeOrders, setActiveOrders] = useState([]);
  const [demoOrder, setDemoOrder] = useState(() => (requestedDemo ? findDevDemoTaskById(demoParam) : null));
  const [selectedOrderId, setSelectedOrderId] = useState(requestedOrderId || null);
  const [completedOrderSnapshot, setCompletedOrderSnapshot] = useState(null);
  const [loading, setLoading] = useState(true);
  const [statusNotice, setStatusNotice] = useState(null);
  const [actionLoading, setActionLoading] = useState(false);

  // Override opsional bila driver menekan "Kembali / Ulangi Scan Wajah" dari Stage 2
  const [revisitCheckIn, setRevisitCheckIn] = useState(false);

  // State alur 1x per trip (key = String(orderId)), terstruktur siap untuk sinkronisasi backend & Admin
  const [tripByOrder, setTripByOrder] = useState({});
  const [faceModalMode, setFaceModalMode] = useState(null); // null | 'check_in' | 'check_out'
  const [conditionCameraOpen, setConditionCameraOpen] = useState(false);
  const [zoomedPhoto, setZoomedPhoto] = useState(null);
  const [simulatedPoolCoords, setSimulatedPoolCoords] = useState(null);

  const tripByOrderRef = useRef(tripByOrder);
  tripByOrderRef.current = tripByOrder;

  const { coords: liveCoords, isGpsGranted, requestLocationPermission } = useDriverLiveLocation({
    activeOrderId: null,
    isTaskOngoing: false,
    shareLocation: false,
  });

  const effectiveCoords = simulatedPoolCoords || liveCoords;

  // Cleanup seluruh ObjectURL saat unmount
  useEffect(() => {
    return () => {
      Object.values(tripByOrderRef.current).forEach((rec) => {
        if (rec?.checkIn?.previewUrl) URL.revokeObjectURL(rec.checkIn.previewUrl);
        if (rec?.conditionPhoto?.previewUrl) URL.revokeObjectURL(rec.conditionPhoto.previewUrl);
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

      if (requestedDemo) {
        setDemoOrder(findDevDemoTaskById(demoParam));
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
  }, [demoParam, requestedDemo, requestedOrderId, setAuthUser]);

  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  const displayProfile = profile || (authUser?.role === 'DRIVER' ? authUser : null);
  const driverName = displayProfile?.name || 'Mitra Driver';

  // Tentukan order target: hanya terbuka jika ada tugas aktif / simulasi dev yang memang diaktifkan dari Daftar Tugas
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
  const savedMeta = orderKey ? loadTripProgressMeta(orderKey) : null;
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

  const isTripCompleted = Boolean(
    currentOrder &&
      ((trip.completedAt && (trip.checkOut || currentOrder.status === 'COMPLETED')) ||
        currentOrder.status === 'COMPLETED')
  );
  const isTripOngoing = Boolean(
    currentOrder &&
      !isTripCompleted &&
      (Boolean(trip.tripStartedAt) || currentOrder.status === 'ONGOING')
  );
  const hasCheckIn =
    Boolean(trip.checkIn) || Boolean(savedMeta?.checkInAt) || isTripOngoing || isTripCompleted;
  const hasConditionPhoto = Boolean(trip.conditionPhoto?.file) || isTripOngoing || isTripCompleted;

  // Tentukan stage aktif yang tampil di layar (1 layar = 1 stage saja)
  const activeStage = isTripCompleted
    ? 'completed'
    : isTripOngoing
      ? 'in_trip'
      : hasCheckIn && !revisitCheckIn
        ? 'condition_photo'
        : 'face_checkin';

  const stageStepNumber =
    activeStage === 'face_checkin'
      ? 1
      : activeStage === 'condition_photo'
        ? 2
        : activeStage === 'in_trip'
          ? 3
          : 4;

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

  const handleOpenConditionCamera = async () => {
    setStatusNotice(null);
    if (!effectiveCoords) {
      await ensureGps();
    }
    setConditionCameraOpen(true);
  };

  const handleToggleSimulatePool = () => {
    if (simulatedPoolCoords) {
      setSimulatedPoolCoords(null);
    } else {
      const pool = getPoolConfig();
      setSimulatedPoolCoords({
        lat: Number((pool.lat + 0.0001).toFixed(6)),
        lng: Number((pool.lng + 0.0001).toFixed(6)),
        accuracy: 12,
        timestamp: new Date().toISOString(),
      });
    }
  };

  const handleFaceConfirm = async (payload) => {
    if (!currentOrder) return;
    const mode = payload.mode;
    setFaceModalMode(null);

    if (mode === 'check_in') {
      updateTrip((prev) => {
        if (prev.checkIn?.previewUrl) URL.revokeObjectURL(prev.checkIn.previewUrl);
        return { ...prev, checkIn: payload };
      });
      saveTripProgressMeta(currentOrder.id, {
        checkInAt: payload.formattedTime || new Date().toISOString(),
        checkInLocation: payload.locationText || '',
      });
      // Otomatis langsung masuk ke Stage 2 (Foto Kondisi Mobil)
      setRevisitCheckIn(false);
      setStatusNotice({
        type: 'success',
        text: 'Scan wajah berhasil terverifikasi! Lanjutkan mengambil 1 foto kondisi mobil.',
      });
      return;
    }

    // Mode check_out (Stage 3 -> Selesai Trip di Pool)
    setActionLoading(true);
    try {
      const combinedNotes = [
        trip.odometerKm ? `Odometer awal: ${trip.odometerKm} km` : '',
        trip.notes ? `Kondisi: ${trip.notes.trim()}` : '',
        payload.geofence?.poolName
          ? `Absen pool: ${payload.geofence.poolName} (${payload.geofence.distanceMeters} m)`
          : '',
      ]
        .filter(Boolean)
        .join(' | ');

      if (!currentOrder.isDemo && currentOrder.status === 'ONGOING') {
        await completeDriverTaskApi(currentOrder.id, {
          lat: payload.coords?.lat,
          lng: payload.coords?.lng,
          notes: combinedNotes || undefined,
        });
      }

      const completedAt = new Date().toISOString();
      const finishedSnapshot = { ...currentOrder, status: 'COMPLETED' };
      setCompletedOrderSnapshot(finishedSnapshot);

      if (currentOrder.isDemo) {
        const updatedDemo = updateDevDemoTaskStatusById(currentOrder.id, 'COMPLETED');
        if (updatedDemo) setDemoOrder(updatedDemo);
      } else {
        clearTripProgressMeta(currentOrder.id);
      }

      updateTrip((prev) => {
        if (prev.checkOut?.previewUrl) URL.revokeObjectURL(prev.checkOut.previewUrl);
        return {
          ...prev,
          checkOut: payload,
          completedAt,
        };
      });
      setStatusNotice({
        type: 'success',
        text: `Trip #${currentOrder.orderCode} selesai! Absen wajah pulang di area pool berhasil tercatat.`,
      });
      if (!currentOrder.isDemo) {
        await loadOrders();
      }
    } catch (err) {
      setStatusNotice({ type: 'error', text: err.message || 'Gagal menyelesaikan trip.' });
    } finally {
      setActionLoading(false);
    }
  };

  const handleConditionPhotoConfirm = (photoPayload) => {
    if (!currentOrder) return;
    setConditionCameraOpen(false);
    updateTrip((prev) => {
      if (prev.conditionPhoto?.previewUrl) URL.revokeObjectURL(prev.conditionPhoto.previewUrl);
      return { ...prev, conditionPhoto: photoPayload };
    });
    saveTripProgressMeta(currentOrder.id, { hasConditionPhoto: true });
    setStatusNotice({
      type: 'success',
      text: 'Foto kondisi mobil ber-watermark berhasil diambil. Anda siap memulai perjalanan.',
    });
  };

  const handleRemoveConditionPhoto = () => {
    if (!currentOrder) return;
    updateTrip((prev) => {
      if (prev.conditionPhoto?.previewUrl) URL.revokeObjectURL(prev.conditionPhoto.previewUrl);
      return { ...prev, conditionPhoto: null };
    });
    saveTripProgressMeta(currentOrder.id, { hasConditionPhoto: false });
  };

  const handleStartTripAfterReport = async () => {
    if (!currentOrder || !hasCheckIn || !hasConditionPhoto) return;
    setStatusNotice(null);
    setActionLoading(true);
    try {
      const gps = (await ensureGps()) || effectiveCoords;

      if (!currentOrder.isDemo && currentOrder.status === 'CONFIRMED') {
        if (!gps?.lat || !gps?.lng) {
          setStatusNotice({
            type: 'error',
            text: 'Aktifkan izin lokasi (GPS) terlebih dahulu agar perjalanan dapat dimulai dan terpantau admin.',
          });
          return;
        }
        await startDriverTaskApi(currentOrder.id, { gpsGranted: true, lat: gps.lat, lng: gps.lng });
      }

      const startedAt = new Date().toISOString();
      updateTrip({ tripStartedAt: startedAt });
      saveTripProgressMeta(currentOrder.id, {
        tripStartedAt: startedAt,
        odometerKm: trip.odometerKm,
        notes: trip.notes,
        hasConditionPhoto: true,
      });

      if (currentOrder.isDemo) {
        const updatedDemo = updateDevDemoTaskStatusById(currentOrder.id, 'ONGOING');
        if (updatedDemo) setDemoOrder(updatedDemo);
      } else {
        setActiveOrders((prev) =>
          prev.map((o) => (String(o.id) === String(currentOrder.id) ? { ...o, status: 'ONGOING' } : o))
        );
      }

      setStatusNotice({
        type: 'success',
        text: `Perjalanan #${currentOrder.orderCode} dimulai! Tekan tombol Selesai Trip saat sudah kembali di area pool.`,
      });
    } catch (err) {
      setStatusNotice({ type: 'error', text: err.message || 'Gagal memulai perjalanan.' });
    } finally {
      setActionLoading(false);
    }
  };

  const handleCreateAnotherDemoTrip = () => {
    const { created } = addDevDemoTask();
    setDemoOrder(created);
    setCompletedOrderSnapshot(null);
    setRevisitCheckIn(false);
    setStatusNotice({
      type: 'success',
      text: `Tugas uji baru #${created.orderCode} dibuat. Riwayat trip sebelumnya tetap tersimpan.`,
    });
    navigate(`/driver/absen?demo=${encodeURIComponent(created.id)}`, { replace: true });
  };

  const handleResetDemoTrip = () => {
    if (!currentOrder?.isDemo) return;
    updateTrip((prev) => {
      if (prev.checkIn?.previewUrl) URL.revokeObjectURL(prev.checkIn.previewUrl);
      if (prev.conditionPhoto?.previewUrl) URL.revokeObjectURL(prev.conditionPhoto.previewUrl);
      if (prev.checkOut?.previewUrl) URL.revokeObjectURL(prev.checkOut.previewUrl);
      return createEmptyTripRecord();
    });
    clearTripProgressMeta(currentOrder.id);
    const updatedDemo = updateDevDemoTaskStatusById(currentOrder.id, 'CONFIRMED');
    if (updatedDemo) setDemoOrder(updatedDemo);
    setCompletedOrderSnapshot(null);
    setRevisitCheckIn(false);
    setStatusNotice(null);
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-md md:max-w-2xl">
        <div className="card">
          <Spinner />
        </div>
      </div>
    );
  }

  // Kunci akses Absen Trip jika belum ada tugas aktif di Daftar Tugas Hari Ini
  if (!currentOrder) {
    return (
      <div className="mx-auto max-w-md space-y-4 md:max-w-2xl">
        <Link
          to="/driver"
          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl px-2 text-sm font-semibold text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" /> Kembali ke Daftar Tugas
        </Link>

        <section className="rounded-[28px] border border-[#E0E5E2] bg-white p-6 text-center shadow-2xs dark:border-white/[0.08] dark:bg-[#171D1B]">
          <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-[#EBF1EE] text-[#14503F] dark:bg-[#D6E2DC] dark:text-[#121C19]">
            <Lock className="h-6 w-6" />
          </span>
          <h1 className="mt-4 text-lg font-bold tracking-tight text-[#102620] dark:text-white">
            Belum Ada Tugas
          </h1>
          <p className="mx-auto mt-1 max-w-xs text-xs text-[#5A7067] dark:text-[#8CA198]">
            Absen wajah terbuka otomatis saat ada tugas masuk.
          </p>
          <div className="mt-5 flex flex-col justify-center gap-2 sm:flex-row">
            <Link
              to="/driver"
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-[#1F352E] px-5 text-sm font-bold text-[#FFFFFF] transition hover:bg-[#2A463D] dark:bg-[#D6E2DC] dark:text-[#121C19]"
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

  const stageHeaderTitle =
    activeStage === 'face_checkin'
      ? '1/3 · Scan Wajah'
      : activeStage === 'condition_photo'
        ? '2/3 · Foto Mobil'
        : activeStage === 'in_trip'
          ? '3/3 · Jalan'
          : 'Selesai';

  return (
    <div className="mx-auto max-w-md space-y-4 md:max-w-2xl">
      {/* Tautan kembali */}
      <div className="flex items-center justify-between gap-2">
        <Link
          to="/driver"
          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl px-2 text-sm font-semibold text-[#4F665E] transition hover:bg-[#E8ECEA] hover:text-[#102620] dark:text-[#8CA198] dark:hover:bg-white/[0.06] dark:hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" /> Kembali
        </Link>
        {currentOrder.isDemo && <Badge tone="violet">Simulasi</Badge>}
      </div>

      {/* SHELL UTAMA (Mist-White lembut di Light Mode, Deep Pine-Obsidian di Dark Mode) */}
      <div className="overflow-hidden rounded-[30px] border border-[#DCE2DF] bg-[#E8ECEA] p-2 shadow-[0_10px_28px_rgba(16,52,42,0.08)] dark:border-white/[0.08] dark:bg-[#121614] dark:shadow-[0_14px_34px_rgba(0,0,0,0.35)]">
        {/* Header kartu progres: Deep Pine-Slate (Light) / Pine-Obsidian (Dark) */}
        <section className="driver-hero-dark rounded-[24px] border border-white/[0.08] p-5 text-white">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="rounded-full bg-[#D6E2DC] px-2.5 py-0.5 text-[11px] font-bold text-[#121C19]">
                  {stageHeaderTitle}
                </span>
                {currentOrder.isDemo && (
                  <span className="rounded-full bg-white/12 px-2 py-0.5 text-[10px] font-bold text-[#9BC0B0]">
                    Uji Lokal
                  </span>
                )}
              </div>
              <h1 className="driver-display mt-2 truncate text-2xl font-bold tracking-tight text-white tabular-nums">
                #{currentOrder.orderCode}
              </h1>
              <p className="mt-0.5 truncate text-xs text-[#94AAA0]">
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
                    setRevisitCheckIn(false);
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

          {/* Stepper 3 Stage */}
          <div className="mt-4 flex items-center" aria-label="Progres tahap absen trip">
            {[
              { num: 1, label: 'Scan Wajah', icon: ScanFace, done: stageStepNumber > 1, active: stageStepNumber === 1 },
              { num: 2, label: 'Foto Kondisi', icon: Camera, done: stageStepNumber > 2, active: stageStepNumber === 2 },
              { num: 3, label: 'Selesai Pool', icon: Flag, done: stageStepNumber > 3, active: stageStepNumber === 3 },
            ].map((step, index) => {
              const Icon = step.icon;
              return (
                <div key={step.num} className={`flex items-center ${index < 2 ? 'flex-1' : ''}`}>
                  <div className="flex flex-col items-center gap-1">
                    <span
                      className={`grid h-8 w-8 shrink-0 place-items-center rounded-full transition ${
                        step.done
                          ? 'bg-[#D6E2DC] text-[#121C19]'
                          : step.active
                            ? 'bg-white text-[#121C19] shadow-sm ring-4 ring-[#8FB8A6]/30'
                            : 'border border-white/15 bg-white/[0.06] text-[#8CA198]'
                      }`}
                    >
                      {step.done ? <Check className="h-4 w-4 stroke-[2.5]" /> : <Icon className="h-4 w-4" />}
                    </span>
                    <span
                      className={`text-[10px] font-semibold whitespace-nowrap ${
                        step.active || step.done ? 'text-white' : 'text-[#8CA198]'
                      }`}
                    >
                      {step.label}
                    </span>
                  </div>
                  {index < 2 && (
                    <span
                      className={`mx-2 -mt-4 flex-1 border-t-2 border-dashed ${
                        step.done ? 'border-[#8FB8A6]/85' : 'border-white/15'
                      }`}
                    />
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* LAYAR STAGE AKTIF (HANYA 1 STAGE YANG TAMPIL) */}
        <div className="mt-2 space-y-4 rounded-[24px] bg-white p-5 text-[#102620] dark:bg-[#171D1B] dark:text-[#EEF5F1]">
          {statusNotice && (
            <div
              role={statusNotice.type === 'success' ? 'status' : 'alert'}
              className={`flex items-start gap-2.5 rounded-2xl border px-3.5 py-3 text-sm ${
                statusNotice.type === 'success'
                  ? 'border-[#CFDCD5] bg-[#EBF1EE] text-[#0F4938] dark:border-[#8FB8A6]/35 dark:bg-[#1F2825] dark:text-[#9BC0B0]'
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

          {/* ================= STAGE 1: SCAN WAJAH (ABSEN MULAI) ================= */}
          {activeStage === 'face_checkin' && (
            <section className="space-y-4">
              <div className="flex flex-col items-center pt-2 text-center">
                <span className="grid h-16 w-16 place-items-center rounded-full bg-[#EBF1EE] text-[#14503F] shadow-2xs dark:bg-[#D6E2DC] dark:text-[#121C19]">
                  <ScanFace className="h-8 w-8" />
                </span>
                <h2 className="mt-3 text-xl font-bold tracking-tight text-[#102620] dark:text-white">
                  Scan Wajah
                </h2>
                <p className="mt-1 max-w-xs text-xs text-[#5A7067] dark:text-[#8CA198]">
                  Arahkan wajah ke bingkai oval untuk absen mulai.
                </p>
              </div>

              {trip.checkIn && (
                <div className="flex items-center gap-3 rounded-2xl border border-[#CFDCD5] bg-[#F2F5F3] p-2.5 dark:border-[#8FB8A6]/25 dark:bg-[#1F2825]">
                  <button
                    type="button"
                    onClick={() =>
                      setZoomedPhoto({
                        url: trip.checkIn.previewUrl,
                        title: 'Scan Wajah',
                        meta: trip.checkIn.formattedTime,
                      })
                    }
                    className="relative h-14 w-12 shrink-0 overflow-hidden rounded-xl bg-slate-900"
                  >
                    <img src={trip.checkIn.previewUrl} alt="Absen mulai" className="h-full w-full object-cover" />
                    <span className="absolute right-1 bottom-1 grid h-5 w-5 place-items-center rounded-full bg-slate-950/75 text-white">
                      <Eye className="h-3 w-3" />
                    </span>
                  </button>
                  <div className="min-w-0 flex-1 text-xs">
                    <p className="inline-flex items-center gap-1 font-bold text-[#104A39] dark:text-[#9BC0B0]">
                      <ShieldCheck className="h-3.5 w-3.5" /> Wajah OK
                    </p>
                    <p className="mt-0.5 truncate text-[#5A7067] tabular-nums dark:text-[#94AAA0]">
                      {trip.checkIn.formattedTime}
                    </p>
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => handleOpenFaceModal('check_in')}
                  className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-[#1F352E] px-5 text-sm font-bold text-[#FFFFFF] shadow-sm transition hover:bg-[#2A463D] dark:bg-[#D6E2DC] dark:text-[#121C19] dark:hover:bg-[#C4D3CB]"
                >
                  <ScanFace className="h-5 w-5" />
                  {hasCheckIn ? 'Scan Ulang' : 'Buka Kamera'}
                </button>

                {hasCheckIn && (
                  <Button
                    variant="secondary"
                    size="sm"
                    className="min-h-10 w-full rounded-full"
                    onClick={() => setRevisitCheckIn(false)}
                  >
                    Lanjut Foto Mobil <ArrowRight className="h-4 w-4" />
                  </Button>
                )}
              </div>
            </section>
          )}

          {/* ================= STAGE 2: ISI FOTO KONDISI MOBIL ================= */}
          {activeStage === 'condition_photo' && (
            <section className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold tracking-tight text-[#102620] dark:text-white">
                    Foto Kondisi Mobil
                  </h2>
                  <p className="text-xs text-[#5A7067] dark:text-[#8CA198]">1 foto langsung dari kamera</p>
                </div>
                <Badge tone={hasConditionPhoto ? 'brand' : 'slate'} className="shrink-0 tabular-nums">
                  {hasConditionPhoto ? '1/1' : '0/1'}
                </Badge>
              </div>

              {/* Ringkasan kecil Stage 1 yang sudah lolos */}
              <div className="flex items-center justify-between gap-2 rounded-2xl border border-brand-200/80 bg-brand-50/50 px-3 py-2 text-xs dark:border-brand-800/60 dark:bg-brand-950/30">
                <div className="flex min-w-0 items-center gap-2">
                  {trip.checkIn?.previewUrl ? (
                    <button
                      type="button"
                      onClick={() =>
                        setZoomedPhoto({
                          url: trip.checkIn.previewUrl,
                          title: 'Bukti Absen Mulai Trip',
                          meta: trip.checkIn.formattedTime,
                        })
                      }
                      className="h-9 w-9 shrink-0 overflow-hidden rounded-full ring-2 ring-brand-500/40"
                    >
                      <img src={trip.checkIn.previewUrl} alt="Absen wajah" className="h-full w-full object-cover" />
                    </button>
                  ) : (
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-brand-600 text-white">
                      <Check className="h-4 w-4" />
                    </span>
                  )}
                  <div className="min-w-0">
                    <p className="truncate font-bold text-brand-800 dark:text-brand-200">
                      Stage 1 · Wajah terverifikasi
                    </p>
                    <p className="truncate text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                      {trip.checkIn?.formattedTime || savedMeta?.checkInAt || 'Absen mulai tercatat'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setStatusNotice(null);
                    setRevisitCheckIn(true);
                  }}
                  className="inline-flex min-h-8 shrink-0 items-center gap-1 rounded-lg px-2 text-[11px] font-bold text-brand-700 transition hover:bg-brand-100/70 dark:text-brand-300 dark:hover:bg-brand-900/50"
                >
                  <RotateCcw className="h-3 w-3" /> Ulangi
                </button>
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

                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    className="min-h-10 w-full"
                    onClick={handleOpenConditionCamera}
                  >
                    <Camera className="h-4 w-4" /> Ambil Ulang via Kamera
                  </Button>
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
                      saveTripProgressMeta(currentOrder.id, { odometerKm: val });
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
                      saveTripProgressMeta(currentOrder.id, { notes: val });
                    }}
                    placeholder="Mis. BBM penuh, baret halus bumper kiri"
                    className="input"
                  />
                </label>
              </div>

              {/* Tombol aksi utama Stage 2 + tombol kembali ke Stage 1 */}
              <div className="space-y-2 pt-1">
                <button
                  type="button"
                  disabled={!hasConditionPhoto || actionLoading}
                  onClick={handleStartTripAfterReport}
                  className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-[#1F352E] px-5 text-sm font-bold text-[#FFFFFF] shadow-sm transition hover:bg-[#2A463D] disabled:opacity-45 dark:bg-[#D6E2DC] dark:text-[#121C19] dark:hover:bg-[#C4D3CB]"
                >
                  <Play className="h-4 w-4 fill-current" />
                  {actionLoading ? 'Memproses…' : hasConditionPhoto ? 'Mulai Perjalanan' : 'Ambil Foto Dulu'}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setStatusNotice(null);
                    setRevisitCheckIn(true);
                  }}
                  className="flex min-h-10 w-full items-center justify-center gap-1.5 rounded-full text-xs font-semibold text-[#5A7067] transition hover:bg-[#E8F1ED] hover:text-[#102620] dark:text-[#8CA198] dark:hover:bg-white/[0.06] dark:hover:text-white"
                >
                  <ArrowLeft className="h-3.5 w-3.5" /> Ulangi Scan Wajah
                </button>
              </div>
            </section>
          )}

          {/* ================= STAGE 3: DALAM PERJALANAN -> SELESAI DI POOL ================= */}
          {activeStage === 'in_trip' && (
            <section className="space-y-4">
              <div className="flex flex-col items-center pt-1 text-center">
                <span className="driver-accent-sheen grid h-14 w-14 place-items-center rounded-full text-[#121C19] shadow-sm">
                  <Car className="h-7 w-7" />
                </span>
                <h2 className="mt-3 text-xl font-bold tracking-tight text-[#102620] dark:text-white">
                  Sedang Jalan
                </h2>
                <p className="mt-1 max-w-xs text-xs text-[#5A7067] dark:text-[#8CA198]">
                  Tekan selesai saat sudah kembali di pool.
                </p>
              </div>

              <div className="space-y-2 rounded-2xl border border-[#E0E5E2] bg-[#F1F4F2] p-3.5 text-xs dark:border-white/[0.08] dark:bg-white/[0.04]">
                <div className="flex items-start gap-2">
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#14503F] dark:text-[#9BC0B0]" />
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-[#102620] dark:text-white">
                      {currentOrder.customer?.name || 'Pelanggan'}
                    </p>
                    <p className="mt-0.5 text-[#5A7067] dark:text-[#94AAA0]">{currentOrder.pickupAddress || '-'}</p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  <Button
                    as="a"
                    href={buildPickupMapsUrl(currentOrder)}
                    target="_blank"
                    rel="noreferrer"
                    variant="secondary"
                    size="sm"
                    className="min-h-9 flex-1 rounded-full"
                  >
                    <Navigation className="h-3.5 w-3.5" /> Maps
                  </Button>
                  {currentOrder.customer?.phone && (
                    <Button
                      as="a"
                      href={`tel:${currentOrder.customer.phone}`}
                      variant="secondary"
                      size="sm"
                      className="min-h-9 flex-1 rounded-full"
                    >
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
                  className="driver-accent-sheen inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full border border-[#CFDCD5] px-5 text-sm font-bold text-[#0E3027] shadow-sm transition hover:opacity-95 disabled:opacity-50 dark:border-transparent dark:text-[#121C19]"
                >
                  <Flag className="h-4 w-4" />
                  Selesai di Pool
                </button>

                <Link
                  to="/driver"
                  className="flex min-h-10 w-full items-center justify-center gap-1.5 rounded-full text-xs font-semibold text-[#5A7067] transition hover:bg-[#E8F1ED] hover:text-[#102620] dark:text-[#8CA198] dark:hover:bg-white/[0.06] dark:hover:text-white"
                >
                  <ArrowLeft className="h-3.5 w-3.5" /> Kembali
                </Link>
              </div>
            </section>
          )}

          {/* ================= STAGE 4: RINGKASAN TRIP SELESAI ================= */}
          {activeStage === 'completed' && (
            <section className="space-y-4">
              <div className="flex flex-col items-center pt-2 text-center">
                <span className="driver-accent-sheen grid h-16 w-16 place-items-center rounded-full text-[#0E3027] shadow-sm dark:text-[#121C19]">
                  <CheckCircle2 className="h-8 w-8" />
                </span>
                <h2 className="mt-3 text-xl font-bold tracking-tight text-[#102620] dark:text-white">
                  Trip Selesai
                </h2>
                <p className="mt-1 text-xs text-[#5A7067] dark:text-[#8CA198]">
                  Absen pulang di pool tercatat.
                </p>
              </div>

              {trip.checkOut && (
                <div className="flex items-center gap-3 rounded-2xl border border-brand-500/40 bg-brand-50/40 p-3 dark:bg-brand-950/30">
                  <button
                    type="button"
                    onClick={() =>
                      setZoomedPhoto({
                        url: trip.checkOut.previewUrl,
                        title: 'Bukti Absen Pulang di Pool',
                        meta: trip.checkOut.formattedTime,
                      })
                    }
                    className="relative h-16 w-14 shrink-0 overflow-hidden rounded-xl bg-slate-900"
                  >
                    <img
                      src={trip.checkOut.previewUrl}
                      alt="Absen pulang pool"
                      className="h-full w-full object-cover"
                    />
                    <span className="absolute right-1 bottom-1 grid h-5 w-5 place-items-center rounded-full bg-slate-950/75 text-white">
                      <Eye className="h-3 w-3" />
                    </span>
                  </button>
                  <div className="min-w-0 flex-1 text-xs">
                    <p className="inline-flex items-center gap-1 font-bold text-brand-700 dark:text-brand-400">
                      <ShieldCheck className="h-3.5 w-3.5" /> Absen pulang pool terverifikasi
                    </p>
                    <p className="mt-0.5 truncate text-slate-700 tabular-nums dark:text-slate-200">
                      {trip.checkOut.formattedTime}
                    </p>
                    <p className="truncate text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                      {trip.checkOut.geofence
                        ? `${trip.checkOut.geofence.poolName} · Jarak ${trip.checkOut.geofence.distanceMeters} m`
                        : trip.checkOut.locationText}
                    </p>
                  </div>
                </div>
              )}

              <div className="space-y-2 pt-1">
                <Link
                  to="/driver"
                  className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-[#1F352E] px-5 text-sm font-bold text-[#FFFFFF] shadow-sm transition hover:bg-[#2A463D] dark:bg-[#D6E2DC] dark:text-[#121C19]"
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
                      onClick={handleCreateAnotherDemoTrip}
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
                      <RotateCcw className="h-4 w-4" /> Ulangi Trip Ini
                    </Button>
                  </div>
                )}
              </div>
            </section>
          )}
        </div>
      </div>

      {/* Pop-up Kamera Deteksi Wajah Oval (+ Geofencing khusus Absen Pulang) */}
      <FaceAttendanceModal
        open={Boolean(faceModalMode)}
        mode={faceModalMode || 'check_in'}
        driverName={driverName}
        orderCode={currentOrder.orderCode}
        plateNumber={currentOrder.carUnit?.plateNumber || ''}
        coords={effectiveCoords}
        requirePoolGeofence={faceModalMode === 'check_out'}
        onRefreshGps={ensureGps}
        onSimulatePoolCoords={handleToggleSimulatePool}
        isSimulatedPool={Boolean(simulatedPoolCoords)}
        onConfirm={handleFaceConfirm}
        onClose={() => setFaceModalMode(null)}
      />

      {/* Pop-up Kamera Langsung Laporan Kondisi Mobil (1 foto, tanpa galeri) */}
      <ConditionCameraModal
        open={conditionCameraOpen}
        driverName={driverName}
        orderCode={currentOrder.orderCode}
        plateNumber={currentOrder.carUnit?.plateNumber || ''}
        coords={effectiveCoords}
        locationLabel={currentOrder.pickupCity || 'Palu'}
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
