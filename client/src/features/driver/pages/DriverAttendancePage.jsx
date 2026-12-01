// Halaman Absen Trip Driver (Dev 3 — Tahap 1 UI Lokal):
// Alur per trip:
// 1. Absen Mulai Trip (kamera depan deteksi wajah oval, tanpa geofencing)
// 2. Laporan Kondisi Mobil (1 foto wajib langsung via pop-up kamera tanpa galeri, otomatis ber-watermark nama driver, jam, lokasi, plat/order)
// 3. Mulai Perjalanan
// 4. Selesai Trip di Pool (klik Selesai -> pop-up geofencing titik pool dari .env + kamera deteksi wajah oval)
import { useState, useEffect, useCallback, useRef } from 'react';
import {
  AlertTriangle,
  Camera,
  Car,
  Check,
  CheckCircle2,
  Eye,
  Flag,
  LocateFixed,
  Lock,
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

const DEMO_TRIP_ORDER = {
  id: 'local-demo-trip',
  isDemo: true,
  orderCode: 'SIM-TRIP-001',
  status: 'CONFIRMED',
  pickupCity: 'Palu',
  pickupAddress: 'Bandara Mutiara SIS Al-Jufri Palu',
  carType: { name: 'Toyota Avanza Veloz' },
  carUnit: { plateNumber: 'DN 1942 KLO' },
  customer: { name: 'Pelanggan Uji Lokal' },
};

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

export function DriverAttendancePage() {
  const authUser = useAuth((s) => s.user);
  const setAuthUser = useAuth((s) => s.setUser);

  const [profile, setProfile] = useState(null);
  const [activeOrders, setActiveOrders] = useState([]);
  const [selectedOrderId, setSelectedOrderId] = useState(null);
  const [useDemoTrip, setUseDemoTrip] = useState(false);
  const [loading, setLoading] = useState(true);
  const [statusNotice, setStatusNotice] = useState(null);
  const [actionLoading, setActionLoading] = useState(false);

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
      const [profRes, activeRes] = await Promise.all([
        getMyDriverProfileApi().catch(() => null),
        getDriverTasksApi('active').catch(() => ({ data: [] })),
      ]);
      const nextProf = profRes?.data || null;
      const list = activeRes?.data || [];
      if (nextProf) {
        setProfile(nextProf);
        setAuthUser(nextProf);
      }
      setActiveOrders(list);
      if (list.length > 0) {
        setSelectedOrderId((prev) => {
          if (prev && list.some((o) => String(o.id) === String(prev))) return prev;
          const ongoing = list.find((o) => o.status === 'ONGOING');
          return String((ongoing || list[0]).id);
        });
        setUseDemoTrip(false);
      } else {
        setSelectedOrderId(DEMO_TRIP_ORDER.id);
        setUseDemoTrip(true);
      }
    } finally {
      setLoading(false);
    }
  }, [setAuthUser]);

  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  const displayProfile = profile || (authUser?.role === 'DRIVER' ? authUser : null);
  const driverName = displayProfile?.name || 'Mitra Driver';

  const currentOrder = useDemoTrip
    ? DEMO_TRIP_ORDER
    : activeOrders.find((o) => String(o.id) === String(selectedOrderId)) || activeOrders[0] || DEMO_TRIP_ORDER;

  const orderKey = String(currentOrder.id);
  const trip = tripByOrder[orderKey] || createEmptyTripRecord();

  const updateTrip = (updater) => {
    setTripByOrder((prev) => {
      const current = prev[orderKey] || createEmptyTripRecord();
      const next = typeof updater === 'function' ? updater(current) : { ...current, ...updater };
      return { ...prev, [orderKey]: next };
    });
  };

  const hasCheckIn = Boolean(trip.checkIn);
  const hasConditionPhoto = Boolean(trip.conditionPhoto?.file);
  const isTripOngoing =
    Boolean(trip.tripStartedAt) || (!currentOrder.isDemo && currentOrder.status === 'ONGOING');
  const isTripCompleted = Boolean(trip.completedAt && trip.checkOut);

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
    const mode = payload.mode;
    setFaceModalMode(null);

    if (mode === 'check_in') {
      updateTrip((prev) => {
        if (prev.checkIn?.previewUrl) URL.revokeObjectURL(prev.checkIn.previewUrl);
        return { ...prev, checkIn: payload };
      });
      setStatusNotice({
        type: 'success',
        text: 'Absen mulai berhasil dicatat. Lanjutkan mengambil foto kondisi mobil lewat kamera pop-up.',
      });
      return;
    }

    // Mode check_out (Absen Selesai Trip di Pool)
    setActionLoading(true);
    try {
      if (!currentOrder.isDemo && currentOrder.status === 'ONGOING') {
        await completeDriverTaskApi(currentOrder.id, {
          lat: payload.coords?.lat,
          lng: payload.coords?.lng,
        });
      }
      updateTrip((prev) => {
        if (prev.checkOut?.previewUrl) URL.revokeObjectURL(prev.checkOut.previewUrl);
        return {
          ...prev,
          checkOut: payload,
          completedAt: new Date().toISOString(),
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
    setConditionCameraOpen(false);
    updateTrip((prev) => {
      if (prev.conditionPhoto?.previewUrl) URL.revokeObjectURL(prev.conditionPhoto.previewUrl);
      return { ...prev, conditionPhoto: photoPayload };
    });
    setStatusNotice({
      type: 'success',
      text: 'Foto kondisi mobil ber-watermark berhasil diambil. Anda siap memulai perjalanan.',
    });
  };

  const handleRemoveConditionPhoto = () => {
    updateTrip((prev) => {
      if (prev.conditionPhoto?.previewUrl) URL.revokeObjectURL(prev.conditionPhoto.previewUrl);
      return { ...prev, conditionPhoto: null };
    });
  };

  const handleStartTripAfterReport = async () => {
    if (!hasCheckIn || !hasConditionPhoto) return;
    setStatusNotice(null);
    setActionLoading(true);
    try {
      const gps = (await ensureGps()) || effectiveCoords;

      if (!currentOrder.isDemo && currentOrder.status === 'CONFIRMED' && gps?.lat && gps?.lng) {
        await startDriverTaskApi(currentOrder.id, { gpsGranted: true, lat: gps.lat, lng: gps.lng });
      }

      updateTrip({ tripStartedAt: new Date().toISOString() });
      setStatusNotice({
        type: 'success',
        text: `Laporan kondisi ber-watermark tersimpan. Perjalanan #${currentOrder.orderCode} dimulai — tekan "Selesai Trip di Pool" saat kembali ke pool.`,
      });
    } catch (err) {
      setStatusNotice({ type: 'error', text: err.message || 'Gagal memulai perjalanan.' });
    } finally {
      setActionLoading(false);
    }
  };

  const handleResetDemoTrip = () => {
    updateTrip((prev) => {
      if (prev.checkIn?.previewUrl) URL.revokeObjectURL(prev.checkIn.previewUrl);
      if (prev.conditionPhoto?.previewUrl) URL.revokeObjectURL(prev.conditionPhoto.previewUrl);
      if (prev.checkOut?.previewUrl) URL.revokeObjectURL(prev.checkOut.previewUrl);
      return createEmptyTripRecord();
    });
    setStatusNotice(null);
  };

  const currentStageLabel = isTripCompleted
    ? 'Trip selesai di Pool'
    : isTripOngoing
      ? 'Sedang dalam perjalanan'
      : hasConditionPhoto && hasCheckIn
        ? 'Siap mulai perjalanan'
        : hasCheckIn
          ? 'Ambil 1 foto kondisi mobil'
          : 'Wajib absen mulai dulu';

  if (loading) {
    return (
      <div className="mx-auto max-w-md md:max-w-2xl">
        <div className="card">
          <Spinner />
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-md space-y-4 md:max-w-2xl">
      {/* SHELL UTAMA (seragam dengan tema Dashboard & Profil Driver Iqra) */}
      <div className="overflow-hidden rounded-[28px] border border-slate-200/90 bg-slate-900 p-2 shadow-sm dark:border-slate-800 dark:bg-slate-950">
        {/* Top bar singkat */}
        <div className="flex items-center justify-between gap-2 px-2 pt-1.5 pb-3">
          <div className="min-w-0">
            <p className="text-[11px] font-bold tracking-wide text-brand-300 uppercase">Alur Operasional Trip</p>
            <h1 className="truncate text-lg font-extrabold tracking-tight text-white">Absen Trip</h1>
          </div>
          <div className="flex items-center gap-2">
            {activeOrders.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setUseDemoTrip((prev) => !prev);
                  setStatusNotice(null);
                }}
                className="min-h-10 rounded-full border border-slate-700 bg-slate-800 px-3 text-[11px] font-semibold text-slate-200 transition hover:bg-slate-700"
              >
                {useDemoTrip ? 'Pakai Order Asli' : 'Uji Simulasi'}
              </button>
            )}
            <button
              type="button"
              onClick={loadOrders}
              aria-label="Muat ulang data trip"
              className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-slate-700/80 bg-slate-800/80 text-slate-200 transition hover:bg-slate-800"
            >
              <RefreshCw className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Hero Status Card */}
        <section className="rounded-[24px] border border-brand-600/40 bg-brand-700 p-5 text-white dark:border-brand-700/60 dark:bg-brand-800">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-medium text-brand-100/90">{currentStageLabel}</span>
                {currentOrder.isDemo && (
                  <span className="rounded-full bg-slate-950/45 px-2 py-0.5 text-[10px] font-bold text-brand-100">
                    Mode Uji Lokal
                  </span>
                )}
              </div>
              <h2 className="mt-1 truncate text-2xl font-extrabold tracking-tight text-white tabular-nums">
                #{currentOrder.orderCode}
              </h2>
              <p className="mt-0.5 truncate text-xs text-brand-100/90">
                {currentOrder.carType?.name || 'Unit Rental'} ·{' '}
                <span className="font-mono font-bold">{currentOrder.carUnit?.plateNumber || '-'}</span>
              </p>
            </div>

            {activeOrders.length > 1 && !useDemoTrip && (
              <Select
                size="sm"
                align="right"
                className="w-36 text-slate-900"
                aria-label="Pilih pesanan aktif"
                value={String(currentOrder.id)}
                onChange={(v) => setSelectedOrderId(String(v))}
                options={activeOrders.map((ord) => ({ value: String(ord.id), label: `#${ord.orderCode}` }))}
              />
            )}
          </div>

          {/* 4-Step Progress Track */}
          <div className="mt-4 flex items-center" aria-label="Tahapan absen trip">
            <span
              className={`grid h-7 w-7 shrink-0 place-items-center rounded-full ${
                hasCheckIn ? 'bg-slate-950 text-brand-200' : 'border border-brand-200/60 bg-brand-900/50 text-brand-100'
              }`}
            >
              {hasCheckIn ? <Check className="h-3.5 w-3.5 stroke-[2.5]" /> : <ScanFace className="h-3.5 w-3.5" />}
            </span>
            <span
              className={`mx-1.5 flex-1 border-t-2 border-dashed ${
                hasCheckIn ? 'border-brand-100/80' : 'border-brand-300/35'
              }`}
            />
            <span
              className={`grid h-7 w-7 shrink-0 place-items-center rounded-full ${
                hasConditionPhoto
                  ? 'bg-slate-950 text-brand-200'
                  : 'border border-brand-200/60 bg-brand-900/50 text-brand-100'
              }`}
            >
              {hasConditionPhoto ? <Check className="h-3.5 w-3.5 stroke-[2.5]" /> : <Camera className="h-3.5 w-3.5" />}
            </span>
            <span
              className={`mx-1.5 flex-1 border-t-2 border-dashed ${
                isTripOngoing ? 'border-brand-100/80' : 'border-brand-300/35'
              }`}
            />
            <span
              className={`grid h-8 w-8 shrink-0 place-items-center rounded-full ${
                isTripCompleted
                  ? 'bg-slate-950 text-brand-200'
                  : isTripOngoing
                    ? 'bg-white text-brand-900 shadow-sm'
                    : 'border border-brand-200/60 bg-brand-900/50 text-brand-100'
              }`}
            >
              <Car className="h-4 w-4" />
            </span>
            <span
              className={`mx-1.5 flex-1 border-t-2 border-dashed ${
                isTripCompleted ? 'border-brand-100/80' : 'border-brand-300/35'
              }`}
            />
            <span
              className={`grid h-7 w-7 shrink-0 place-items-center rounded-full ${
                isTripCompleted
                  ? 'bg-white text-brand-900'
                  : 'border border-brand-200/60 bg-brand-900/50 text-brand-100'
              }`}
            >
              {isTripCompleted ? <Check className="h-3.5 w-3.5 stroke-[2.5]" /> : <Flag className="h-3.5 w-3.5" />}
            </span>
          </div>

          <div className="mt-1.5 flex items-center justify-between text-[11px] font-medium text-brand-100/85 tabular-nums">
            <span>Absen</span>
            <span>Kondisi ({hasConditionPhoto ? '1/1' : '0/1'})</span>
            <span>Jalan</span>
            <span>Pool</span>
          </div>

          {/* Tombol utama dinamis */}
          <div className="mt-4">
            {!hasCheckIn ? (
              <button
                type="button"
                onClick={() => handleOpenFaceModal('check_in')}
                className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-slate-950 px-4 text-sm font-bold text-white transition hover:bg-slate-900"
              >
                <ScanFace className="h-4 w-4" />
                1. Absen Mulai Trip (Kamera Wajah)
              </button>
            ) : !isTripOngoing ? (
              hasConditionPhoto ? (
                <button
                  type="button"
                  disabled={actionLoading}
                  onClick={handleStartTripAfterReport}
                  className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-slate-950 px-4 text-sm font-bold text-white transition hover:bg-slate-900 disabled:opacity-55"
                >
                  <Play className="h-4 w-4 fill-current" />
                  {actionLoading ? 'Menyimpan laporan…' : '3. Mulai Perjalanan Sekarang'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleOpenConditionCamera}
                  className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-slate-950 px-4 text-sm font-bold text-white transition hover:bg-slate-900"
                >
                  <Camera className="h-4 w-4" />
                  2. Ambil Foto Kondisi Mobil
                </button>
              )
            ) : !isTripCompleted ? (
              <button
                type="button"
                disabled={actionLoading}
                onClick={() => handleOpenFaceModal('check_out')}
                className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-white px-4 text-sm font-extrabold text-brand-900 shadow-sm transition hover:bg-brand-50 disabled:opacity-60"
              >
                <Flag className="h-4 w-4" />
                4. Selesai Trip (Absen Wajah di Pool)
              </button>
            ) : (
              <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-950/55 px-3.5 py-2.5 text-xs font-bold text-brand-100">
                <span className="inline-flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-brand-300" />
                  Perjalanan selesai &amp; absen pool tercatat
                </span>
                {currentOrder.isDemo && (
                  <button
                    type="button"
                    onClick={handleResetDemoTrip}
                    className="inline-flex min-h-8 items-center gap-1 rounded-lg bg-white/15 px-2.5 text-[11px] font-semibold text-white hover:bg-white/25"
                  >
                    <RotateCcw className="h-3 w-3" /> Uji Ulang
                  </button>
                )}
              </div>
            )}
          </div>
        </section>

        {/* Sheet Utama 3 Langkah */}
        <div className="mt-2 space-y-4 rounded-[24px] bg-white p-4 text-slate-900 dark:bg-slate-900 dark:text-slate-100">
          {statusNotice && (
            <div
              role={statusNotice.type === 'success' ? 'status' : 'alert'}
              className={`flex items-start gap-2.5 rounded-2xl px-3.5 py-3 text-sm ${
                statusNotice.type === 'success'
                  ? 'bg-brand-50 text-brand-900 dark:bg-brand-950/60 dark:text-brand-200'
                  : 'bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-300'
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

          {/* Status GPS untuk Watermark */}
          <div className="flex items-center justify-between gap-2 rounded-2xl border border-slate-200/80 bg-slate-50/90 px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-800/50">
            <div className="min-w-0">
              <p className="font-semibold text-slate-700 dark:text-slate-200">
                GPS untuk Watermark Foto {isGpsGranted ? '· Aktif' : ''}
              </p>
              <p className="truncate text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                {effectiveCoords
                  ? `${Number(effectiveCoords.lat).toFixed(5)}, ${Number(effectiveCoords.lng).toFixed(5)}`
                  : 'Belum terkunci — ketuk Kunci GPS agar koordinat ikut tercetak di foto'}
              </p>
            </div>
            <Button variant="secondary" size="sm" className="min-h-10 shrink-0" onClick={ensureGps}>
              <LocateFixed className="h-4 w-4" /> Kunci GPS
            </Button>
          </div>

          {/* LANGKAH 1: ABSEN MULAI TRIP */}
          <section className="space-y-3 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-800/40">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span
                  className={`grid h-7 w-7 place-items-center rounded-full text-xs font-extrabold tabular-nums ${
                    hasCheckIn ? 'bg-brand-600 text-white' : 'bg-slate-900 text-white dark:bg-slate-700'
                  }`}
                >
                  {hasCheckIn ? <Check className="h-3.5 w-3.5" /> : '1'}
                </span>
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">Absen Mulai Trip</h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Kamera depan wajib deteksi wajah (1× per trip)
                  </p>
                </div>
              </div>
              <Badge tone={hasCheckIn ? 'brand' : 'amber'}>{hasCheckIn ? 'Selesai' : 'Wajib'}</Badge>
            </div>

            {hasCheckIn ? (
              <div className="flex items-center gap-3 rounded-xl border border-brand-500/30 bg-white p-2.5 dark:bg-slate-900/70">
                <button
                  type="button"
                  onClick={() =>
                    setZoomedPhoto({
                      url: trip.checkIn.previewUrl,
                      title: 'Bukti Absen Mulai Trip',
                      meta: trip.checkIn.formattedTime,
                    })
                  }
                  className="relative h-16 w-14 shrink-0 overflow-hidden rounded-xl bg-slate-900"
                >
                  <img
                    src={trip.checkIn.previewUrl}
                    alt="Absen mulai"
                    className="h-full w-full object-cover"
                  />
                  <span className="absolute right-1 bottom-1 grid h-5 w-5 place-items-center rounded-full bg-slate-950/75 text-white">
                    <Eye className="h-3 w-3" />
                  </span>
                </button>
                <div className="min-w-0 flex-1 text-xs">
                  <p className="inline-flex items-center gap-1 font-bold text-brand-700 dark:text-brand-400">
                    <ShieldCheck className="h-3.5 w-3.5" /> Wajah terverifikasi
                  </p>
                  <p className="mt-0.5 truncate text-slate-700 tabular-nums dark:text-slate-200">
                    {trip.checkIn.formattedTime}
                  </p>
                  <p className="truncate text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                    {trip.checkIn.locationText}
                  </p>
                </div>
                {!isTripOngoing && (
                  <Button
                    variant="secondary"
                    size="sm"
                    className="min-h-10 shrink-0"
                    onClick={() => handleOpenFaceModal('check_in')}
                  >
                    Ulangi
                  </Button>
                )}
              </div>
            ) : (
              <Button className="min-h-11 w-full" onClick={() => handleOpenFaceModal('check_in')}>
                <ScanFace className="h-4 w-4" /> Buka Kamera Absen Wajah
              </Button>
            )}
          </section>

          {/* LANGKAH 2: LAPORAN KONDISI MOBIL (1 FOTO LANGSUNG VIA POP-UP KAMERA, TANPA GALERI) */}
          <section className="space-y-3 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-800/40">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span
                  className={`grid h-7 w-7 place-items-center rounded-full text-xs font-extrabold tabular-nums ${
                    hasConditionPhoto
                      ? 'bg-brand-600 text-white'
                      : hasCheckIn
                        ? 'bg-slate-900 text-white dark:bg-slate-700'
                        : 'bg-slate-300 text-slate-600 dark:bg-slate-800 dark:text-slate-500'
                  }`}
                >
                  {hasConditionPhoto ? <Check className="h-3.5 w-3.5" /> : '2'}
                </span>
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                    Laporan Kondisi Mobil (Watermark)
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    1 foto langsung via pop-up kamera · stempel nama, jam &amp; lokasi
                  </p>
                </div>
              </div>
              <Badge tone={hasConditionPhoto ? 'brand' : 'slate'} className="tabular-nums">
                {hasConditionPhoto ? '1/1' : '0/1'}
              </Badge>
            </div>

            {!hasCheckIn ? (
              <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-slate-300 bg-white/80 px-4 py-6 text-center dark:border-slate-700 dark:bg-slate-900/50">
                <Lock className="h-5 w-5 text-slate-400" />
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Laporan kondisi terbuka setelah Absen Mulai Trip
                </p>
                <Button size="sm" variant="secondary" onClick={() => handleOpenFaceModal('check_in')}>
                  Absen Mulai Dulu
                </Button>
              </div>
            ) : (
              <div className="space-y-3">
                {/* 1 Kartu Foto Kondisi Mobil (Kamera Pop-up Langsung, Tanpa Galeri) */}
                {!hasConditionPhoto ? (
                  <button
                    type="button"
                    disabled={isTripCompleted}
                    onClick={handleOpenConditionCamera}
                    className="flex aspect-[16/10] w-full flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-slate-300 bg-white px-4 text-center text-slate-500 transition hover:border-brand-500 hover:text-brand-700 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900/60 dark:hover:text-brand-300"
                  >
                    <span className="grid h-12 w-12 place-items-center rounded-2xl bg-brand-50 text-brand-700 dark:bg-brand-950/70 dark:text-brand-300">
                      <Camera className="h-6 w-6" />
                    </span>
                    <div>
                      <p className="text-sm font-bold text-slate-900 dark:text-white">
                        Ambil Foto Kondisi Mobil
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        Buka kamera langsung (bukan dari galeri) · otomatis watermark ≤ 1 MB
                      </p>
                    </div>
                  </button>
                ) : (
                  <div className="space-y-2.5 rounded-2xl border border-brand-500/60 bg-white p-2.5 dark:bg-slate-900/70">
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
                      {!isTripCompleted && (
                        <button
                          type="button"
                          onClick={handleRemoveConditionPhoto}
                          aria-label="Hapus foto kondisi mobil"
                          className="absolute top-2 right-2 grid h-10 w-10 place-items-center rounded-full bg-slate-950/75 text-white hover:bg-red-600"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>

                    {!isTripCompleted && (
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        className="min-h-11 w-full"
                        onClick={handleOpenConditionCamera}
                      >
                        <Camera className="h-4 w-4" /> Ambil Ulang via Kamera
                      </Button>
                    )}
                  </div>
                )}

                {/* Input odometer & catatan kondisi */}
                <div className="grid gap-2.5 sm:grid-cols-3">
                  <label className="block">
                    <span className="field-label">Odometer (km)</span>
                    <input
                      type="number"
                      min="0"
                      inputMode="numeric"
                      disabled={isTripCompleted}
                      value={trip.odometerKm}
                      onChange={(e) => updateTrip({ odometerKm: e.target.value })}
                      placeholder="Mis. 42510"
                      className="input tabular-nums"
                    />
                  </label>
                  <label className="block sm:col-span-2">
                    <span className="field-label">Catatan kondisi (opsional)</span>
                    <input
                      type="text"
                      maxLength={300}
                      disabled={isTripCompleted}
                      value={trip.notes}
                      onChange={(e) => updateTrip({ notes: e.target.value })}
                      placeholder="Mis. BBM penuh, baret halus bumper kiri"
                      className="input"
                    />
                  </label>
                </div>

                {!isTripOngoing && (
                  <Button
                    size="lg"
                    className="min-h-12 w-full"
                    loading={actionLoading}
                    disabled={!hasConditionPhoto || actionLoading}
                    onClick={handleStartTripAfterReport}
                  >
                    <Play className="h-4 w-4 fill-current" />
                    {hasConditionPhoto ? 'Simpan Laporan & Mulai Perjalanan' : 'Ambil Foto Kondisi Dulu'}
                  </Button>
                )}
              </div>
            )}
          </section>

          {/* LANGKAH 3: SELESAI TRIP DI POOL (POP-UP ABSEN WAJAH + GEOFENCING) */}
          <section className="space-y-3 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-800/40">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span
                  className={`grid h-7 w-7 place-items-center rounded-full text-xs font-extrabold tabular-nums ${
                    isTripCompleted
                      ? 'bg-brand-600 text-white'
                      : isTripOngoing
                        ? 'bg-slate-900 text-white dark:bg-slate-700'
                        : 'bg-slate-300 text-slate-600 dark:bg-slate-800 dark:text-slate-500'
                  }`}
                >
                  {isTripCompleted ? <Check className="h-3.5 w-3.5" /> : '3'}
                </span>
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                    Selesai Trip &amp; Absen Pulang di Pool
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Pop-up geofencing pool &amp; kamera wajah muncul saat tombol Selesai ditekan
                  </p>
                </div>
              </div>
              <Badge tone={isTripCompleted ? 'brand' : isTripOngoing ? 'blue' : 'slate'}>
                {isTripCompleted ? 'Selesai' : isTripOngoing ? 'Aktif' : 'Menunggu'}
              </Badge>
            </div>

            {isTripCompleted && trip.checkOut ? (
              <div className="flex items-center gap-3 rounded-xl border border-brand-500/40 bg-white p-2.5 dark:bg-slate-900/70">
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
                    <CheckCircle2 className="h-3.5 w-3.5" /> Absen pulang pool terverifikasi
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
            ) : (
              <Button
                size="lg"
                className="min-h-12 w-full"
                disabled={!isTripOngoing || actionLoading}
                onClick={() => handleOpenFaceModal('check_out')}
              >
                <Flag className="h-4 w-4" />
                {isTripOngoing ? 'Selesai Trip di Pool' : 'Tersedia setelah perjalanan dimulai'}
              </Button>
            )}
          </section>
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
