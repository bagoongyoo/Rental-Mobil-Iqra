// Dashboard Tugas Driver (Dev 3 — Ringkas & Ramah Driver, Light & Dark Mode):
// Minim teks agar mudah dibaca sekilas oleh driver: sapaan singkat, 2 kartu angka utama,
// kotak tugas ringkas langsung ke Absen Wajah, dan grafik trip sederhana.
import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  Car,
  CheckCircle2,
  Clock,
  Flag,
  FlaskConical,
  History,
  KeyRound,
  LogOut,
  MapPin,
  Navigation,
  Phone,
  Radio,
  RefreshCw,
  ScanFace,
  Trash2,
  UserRound,
  WifiOff,
} from 'lucide-react';
import {
  fetchAuthorizedAsset,
  getMyDriverProfileApi,
  getDriverTasksApi,
} from '../api/driverApi';
import { useNetworkStatus } from '../hooks/useNetworkStatus';
import { useDriverLiveLocation } from '../hooks/useDriverLiveLocation';
import {
  IS_DEV_MODE,
  addDevDemoTask,
  loadDevDemoTasks,
  loadTripProgressMeta,
  removeDevDemoTaskById,
} from '../utils/tripSession';
import { connectSocket } from '../../../lib/socket';
import { useAuth } from '../../../lib/auth';
import { formatDateTime } from '../../../lib/format';
import { Badge, Button, EmptyState, Modal, Skeleton, SlidingIndicator } from '../../../components/ui';
import { useDriverLogout } from '../DriverLayout';
import { DriverRatingCard } from '../dashboard/DriverRatingCard';

const STATUS_TONE = { CONFIRMED: 'blue', ONGOING: 'brand', COMPLETED: 'slate', CANCELLED: 'red' };

const DAY_LABELS_ID = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
const DAY_LABELS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Label & ikon tombol aksi utama pada kartu tugas menyesuaikan jenis layanan dan progres absen server. */
function getTaskActionMeta(task, progressMeta) {
  const isSelfDrive = task?.serviceType === 'SELF_DRIVE';
  const attendances = Array.isArray(task?.attendances) ? task.attendances : [];
  const validByType = (type) => attendances.find((a) => a.type === type && a.status !== 'REJECTED') || null;

  if (isSelfDrive) {
    const checkIn = validByType('CHECK_IN');
    const hasCheckIn = task?.isDemo ? Boolean(progressMeta?.checkInAt || task.status === 'ONGOING') : Boolean(checkIn);
    const hasCondition = task?.isDemo
      ? Boolean(progressMeta?.hasConditionPhoto || task.status === 'ONGOING')
      : Boolean(checkIn?.hasConditionPhoto);

    if (!hasCheckIn) return { label: 'Ambil Kunci di Pool', icon: 'key' };
    if (!hasCondition || task?.status === 'CONFIRMED') return { label: 'Foto Kondisi & Antar', icon: 'key' };
    return { label: 'Serah Terima Kunci', icon: 'key' };
  }

  const pickup = validByType('PICKUP');
  const legacyCheckIn = validByType('CHECK_IN');
  const hasPickup = task?.isDemo ? Boolean(progressMeta?.pickupAt || task.status === 'ONGOING') : Boolean(pickup);
  const hasCondition = task?.isDemo
    ? Boolean(progressMeta?.hasConditionPhoto || task.status === 'ONGOING')
    : Boolean(pickup?.hasConditionPhoto || legacyCheckIn?.hasConditionPhoto);

  if (!hasPickup) return { label: 'Absen Jemput', icon: 'face' };
  if (!hasCondition || task?.status === 'CONFIRMED') return { label: 'Foto Kondisi & Mulai', icon: 'face' };
  return { label: 'Absen Pulang di Pool', icon: 'flag' };
}

function getDriverInitials(name) {
  if (!name || typeof name !== 'string') return '—';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '—';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function getGreetingKey() {
  const hour = new Date().getHours();
  if (hour >= 4 && hour < 11) return 'dashboard.greetMorning';
  if (hour >= 11 && hour < 15) return 'dashboard.greetAfternoon';
  if (hour >= 15 && hour < 18) return 'dashboard.greetEvening';
  return 'dashboard.greetNight';
}

function sanitizeUiError(message, fallback) {
  if (!message || typeof message !== 'string') return fallback;
  if (/Invalid `prisma\.|Can't reach database server|ECONNREFUSED/i.test(message)) {
    return fallback;
  }
  return message;
}

function extractPickupMeta(task) {
  if (!task) return { hasPin: false, lat: null, lng: null, cleanNotes: '' };
  const notesText = task.notes || '';
  const urlMatch = notesText.match(/https:\/\/maps\.google\.com\/\?q=(-?[\d.]+),(-?[\d.]+)/);
  const pinMatch = notesText.match(/Pin Akurat:\s*(-?[\d.]+),\s*(-?[\d.]+)/i);
  const lat =
    task.pickupLat != null
      ? Number(task.pickupLat)
      : urlMatch
        ? Number(urlMatch[1])
        : pinMatch
          ? Number(pinMatch[1])
          : null;
  const lng =
    task.pickupLng != null
      ? Number(task.pickupLng)
      : urlMatch
        ? Number(urlMatch[2])
        : pinMatch
          ? Number(pinMatch[2])
          : null;
  const hasPin = lat != null && lng != null && !Number.isNaN(lat) && !Number.isNaN(lng);
  const cleanNotes = notesText
    .replace(/\n?Titik lokasi: \S+/g, '')
    .replace(/\s*\|\s*Pin Akurat:\s*-?[\d.]+,\s*-?[\d.]+/gi, '')
    .trim();
  return { hasPin, lat, lng, cleanNotes };
}

function buildPickupMapsUrl(task) {
  const { hasPin, lat, lng } = extractPickupMeta(task);
  if (hasPin) return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
  const query = [task?.pickupAddress, task?.pickupCity].filter(Boolean).join(', ');
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(query || 'Palu')}`;
}

function formatShortTime(value) {
  if (!value) return '-';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
}

/** Hitung statistik trip nyata 7 hari terakhir atau 4 minggu terakhir untuk grafik ringkasan. */
function buildTripSeries(allOrders, range, isEnglish) {
  const uniqueMap = new Map();
  allOrders.forEach((o) => {
    if (o?.id != null) uniqueMap.set(String(o.id), o);
  });
  const list = Array.from(uniqueMap.values());
  const now = new Date();

  if (range === 'month') {
    return Array.from({ length: 4 }, (_, idx) => {
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (3 - idx) * 7 - 6, 0, 0, 0);
      const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (3 - idx) * 7, 23, 59, 59);
      const count = list.filter((o) => {
        const t = new Date(o.startTime || o.createdAt);
        return !Number.isNaN(t.getTime()) && t >= start && t <= end;
      }).length;
      return { label: isEnglish ? `W${idx + 1}` : `M${idx + 1}`, count };
    });
  }

  const dayNames = isEnglish ? DAY_LABELS_EN : DAY_LABELS_ID;
  return Array.from({ length: 7 }, (_, idx) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (6 - idx));
    const y = d.getFullYear();
    const m = d.getMonth();
    const day = d.getDate();
    const count = list.filter((o) => {
      const t = new Date(o.startTime || o.createdAt);
      return !Number.isNaN(t.getTime()) && t.getFullYear() === y && t.getMonth() === m && t.getDate() === day;
    }).length;
    return { label: dayNames[d.getDay()], count };
  });
}

/** Grafik area halus yang adaptif (Light & Dark Mode). */
function TripOverviewChart({ series }) {
  const width = 320;
  const height = 116;
  const padX = 16;
  const padTop = 30;
  const padBottom = 12;
  const maxVal = Math.max(1, ...series.map((s) => s.count));
  const stepX = series.length > 1 ? (width - padX * 2) / (series.length - 1) : 0;

  const points = series.map((item, idx) => {
    const x = padX + idx * stepX;
    const ratio = item.count / maxVal;
    const y = height - padBottom - ratio * (height - padTop - padBottom);
    return { x, y, idx, ...item };
  });

  let highlightIdx = points.length - 1;
  let bestCount = -1;
  points.forEach((pt, idx) => {
    if (pt.count >= bestCount) {
      bestCount = pt.count;
      highlightIdx = idx;
    }
  });
  const activePt = points[highlightIdx] || points[0];

  const linePath = points
    .map((pt, idx) => {
      if (idx === 0) return `M ${pt.x} ${pt.y}`;
      const prev = points[idx - 1];
      const cx = (prev.x + pt.x) / 2;
      return `C ${cx} ${prev.y}, ${cx} ${pt.y}, ${pt.x} ${pt.y}`;
    })
    .join(' ');

  const areaPath =
    points.length > 1
      ? `${linePath} L ${points[points.length - 1].x} ${height - padBottom} L ${points[0].x} ${height - padBottom} Z`
      : '';

  const bubbleWidth = 56;
  const bubbleX = activePt
    ? Math.max(6, Math.min(width - bubbleWidth - 6, activePt.x - bubbleWidth / 2))
    : width - bubbleWidth - 8;
  const bubbleY = activePt ? Math.max(2, activePt.y - 28) : 4;

  return (
    <div className="space-y-1.5">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-28 w-full overflow-visible"
        role="img"
        aria-label="Grafik trip"
      >
        <defs>
          <linearGradient id="driverMintArea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#4C8B74" stopOpacity="0.26" />
            <stop offset="85%" stopColor="#4C8B74" stopOpacity="0.03" />
            <stop offset="100%" stopColor="#4C8B74" stopOpacity="0" />
          </linearGradient>
        </defs>

        {points.map((pt) => (
          <line
            key={`v-${pt.label}-${pt.idx}`}
            x1={pt.x}
            y1={padTop - 4}
            x2={pt.x}
            y2={height - padBottom}
            className="stroke-[#DDEBE4] dark:stroke-white/[0.06]"
            strokeWidth="1"
            strokeDasharray="3 4"
          />
        ))}

        {areaPath && <path d={areaPath} fill="url(#driverMintArea)" />}
        {linePath && (
          <path
            d={linePath}
            fill="none"
            className="stroke-[#2E6E5A] dark:stroke-[#8FB8A6]"
            strokeWidth="2.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {activePt && (
          <g>
            <circle cx={activePt.x} cy={activePt.y} r="8" className="fill-[#2F6F5B]/20 dark:fill-[#8FB8A6]/22" />
            <circle
              cx={activePt.x}
              cy={activePt.y}
              r="4"
              className="fill-white stroke-[#2E6E5A] dark:fill-[#0E1614] dark:stroke-[#8FB8A6]"
              strokeWidth="2.5"
            />
            <rect
              x={bubbleX}
              y={bubbleY}
              width={bubbleWidth}
              height="20"
              rx="10"
              className="fill-[#1F352E] dark:fill-white"
            />
            <text
              x={bubbleX + bubbleWidth / 2}
              y={bubbleY + 13.5}
              textAnchor="middle"
              className="fill-[#FFFFFF] dark:fill-[#121C19]"
              fontSize="10"
              fontWeight="700"
            >
              {activePt.count} trip
            </text>
          </g>
        )}
      </svg>

      <div className="flex items-center justify-between px-1 text-[11px] font-medium tabular-nums">
        {series.map((s, idx) => (
          <span
            key={`${s.label}-${idx}`}
            className={`rounded-full px-2 py-0.5 transition ${
              idx === highlightIdx
                ? 'bg-[#EBF1EE] font-bold text-[#104435] dark:bg-white/12 dark:text-white'
                : 'text-[#6A8178] dark:text-[#768C83]'
            }`}
          >
            {s.label}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Kotak pesan singkat sukses / gagal. */
function Notice({ type = 'error', children, action }) {
  const ok = type === 'success';
  return (
    <div
      role={ok ? 'status' : 'alert'}
      className={`flex items-center gap-2.5 rounded-2xl border px-3.5 py-2.5 text-xs font-semibold ${
        ok
          ? 'border-[#CFDCD5] bg-[#EBF1EE] text-[#0F4938] dark:border-[#8FB8A6]/35 dark:bg-[#13221D] dark:text-[#9BC0B0]'
          : 'border-red-200 bg-red-50 text-red-700 dark:border-red-900/50 dark:bg-red-950/60 dark:text-red-300'
      }`}
    >
      {ok ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <AlertTriangle className="h-4 w-4 shrink-0" />}
      <div className="min-w-0 flex-1">
        <p>{children}</p>
        {action && <div className="mt-2">{action}</div>}
      </div>
    </div>
  );
}

export function DriverDashboardPage() {
  const { t, i18n } = useTranslation();
  const authToken = useAuth((s) => s.token);
  const authUser = useAuth((s) => s.user);
  const setAuthUser = useAuth((s) => s.setUser);
  const logout = useDriverLogout();

  const [profile, setProfile] = useState(null);
  const [profilePhotoUrl, setProfilePhotoUrl] = useState(null);
  const [tasksByFilter, setTasksByFilter] = useState({ today: [], active: [], history: [] });
  const currentDriverId = profile?.id || (authUser?.role === 'DRIVER' ? authUser.id : null);
  const [devDemoTasks, setDevDemoTasks] = useState(() => loadDevDemoTasks(authUser?.role === 'DRIVER' ? authUser.id : null));
  const [searchParams] = useSearchParams();
  const tabParam = searchParams.get('tab');
  const [taskFilter, setTaskFilter] = useState(['today', 'active', 'history'].includes(tabParam) ? tabParam : 'today');
  // Navigasi bawah "Riwayat" membuka /driver?tab=history: pilih tab & gulir ke daftar tugas.
  useEffect(() => {
    if (!['today', 'active', 'history'].includes(tabParam)) return;
    setTaskFilter(tabParam);
    const el = document.getElementById('daftar-tugas');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [tabParam]);
  const [chartRange, setChartRange] = useState('week'); // 'week' | 'month'
  const [selectedTask, setSelectedTask] = useState(null);

  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState('');
  const [accountBlockedError, setAccountBlockedError] = useState('');
  const [alertMsg, setAlertMsg] = useState(null);

  const profilePhotoUrlRef = useRef(profilePhotoUrl);
  const taskTabsRef = useRef(null);
  profilePhotoUrlRef.current = profilePhotoUrl;

  const { isOnline, isChecking, verifyConnectionBeforeAction } = useNetworkStatus();

  const mergedTasksByFilter = useMemo(() => {
    if (!devDemoTasks.length) return tasksByFilter;
    const activeDemos = devDemoTasks.filter(
      (item) => ['CONFIRMED', 'ONGOING'].includes(item.status) && !item.driverHandoverDone
    );
    const historyDemos = devDemoTasks.filter(
      (item) => !['CONFIRMED', 'ONGOING'].includes(item.status) || Boolean(item.driverHandoverDone)
    );
    return {
      today: [...activeDemos, ...tasksByFilter.today],
      active: [...activeDemos, ...tasksByFilter.active],
      history: [...historyDemos, ...tasksByFilter.history],
    };
  }, [tasksByFilter, devDemoTasks]);

  const tasks = mergedTasksByFilter[taskFilter] || [];
  // Live GPS di latar belakang HANYA untuk perjalanan WITH_DRIVER (bukan pengantaran SELF_DRIVE).
  const ongoingOrder =
    tasksByFilter.active.find((x) => x.status === 'ONGOING' && x.serviceType !== 'SELF_DRIVE') ||
    tasksByFilter.today.find((x) => x.status === 'ONGOING' && x.serviceType !== 'SELF_DRIVE') ||
    null;

  useDriverLiveLocation({
    activeOrderId: ongoingOrder?.id || null,
    isTaskOngoing: Boolean(ongoingOrder),
    intervalMs: 10000,
    shareLocation: Boolean(profile?.driverProfile?.isReady),
  });

  useEffect(() => {
    return () => {
      if (profilePhotoUrlRef.current) URL.revokeObjectURL(profilePhotoUrlRef.current);
    };
  }, []);

  const loadData = useCallback(
    async ({ silent = false } = {}) => {
      if (!silent) setLoading(true);
      setFetchError('');
      setAccountBlockedError('');
      try {
        const [profileRes, todayRes, activeRes, historyRes] = await Promise.all([
          getMyDriverProfileApi(),
          getDriverTasksApi('today'),
          getDriverTasksApi('active'),
          getDriverTasksApi('history'),
        ]);

        const nextProfile = profileRes?.data || null;
        const nextToday = todayRes?.data || [];
        const nextActive = activeRes?.data || [];
        const nextHistory = historyRes?.data || [];

        setProfile(nextProfile);
        if (nextProfile) setAuthUser(nextProfile);
        setTasksByFilter({ today: nextToday, active: nextActive, history: nextHistory });

        if (nextProfile?.driverProfile?.photoFilePath && !profilePhotoUrlRef.current) {
          fetchAuthorizedAsset('/drivers/me/photo').then((asset) => {
            if (asset?.previewUrl) {
              setProfilePhotoUrl((prevUrl) => {
                if (prevUrl) URL.revokeObjectURL(prevUrl);
                return asset.previewUrl;
              });
            }
          });
        }

        const allCombined = [...nextToday, ...nextActive, ...nextHistory];
        setSelectedTask((prevSelected) => {
          if (!prevSelected || prevSelected.isDemo) return prevSelected;
          return allCombined.find((x) => x.id === prevSelected.id) || prevSelected;
        });
      } catch (err) {
        if (err?.status === 403) {
          setAccountBlockedError(sanitizeUiError(err.message, t('driver.blocked.default')));
        }
        setFetchError(sanitizeUiError(err.message, t('driver.msg.loadFail')));
      } finally {
        if (!silent) setLoading(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [setAuthUser]
  );

  // Isolasi penuh saat akun driver berganti (logout -> login driver lain di browser yang sama)
  useEffect(() => {
    const id = authUser?.role === 'DRIVER' ? authUser.id : null;
    setProfile(null);
    setTasksByFilter({ today: [], active: [], history: [] });
    setSelectedTask(null);
    setAlertMsg(null);
    setDevDemoTasks(loadDevDemoTasks(id));
    setProfilePhotoUrl((prevUrl) => {
      if (prevUrl) URL.revokeObjectURL(prevUrl);
      return null;
    });
  }, [authUser?.id, authUser?.role]);

  useEffect(() => {
    loadData();
    const socket = connectSocket(authToken);
    if (socket) {
      const handleOrderUpdate = () => loadData({ silent: true });
      socket.on('order:status:update', handleOrderUpdate);
      socket.on('booking:updated', handleOrderUpdate);
      return () => {
        socket.off('order:status:update', handleOrderUpdate);
        socket.off('booking:updated', handleOrderUpdate);
      };
    }
    return undefined;
  }, [loadData, authToken]);

  const handleManualRefresh = async () => {
    setAlertMsg(null);
    setDevDemoTasks(loadDevDemoTasks(currentDriverId));
    await verifyConnectionBeforeAction();
    await loadData();
  };

  const handleAddDevDemoTask = () => {
    if (!currentDriverId) return;
    const { created, list } = addDevDemoTask(currentDriverId);
    if (!created) return;
    setDevDemoTasks(list);
    setTaskFilter('today');
    setAlertMsg({ type: 'success', text: `Tugas uji #${created.orderCode} ditambahkan.` });
  };

  const handleRemoveDevDemoTask = (taskId) => {
    const nextList = removeDevDemoTaskById(currentDriverId, taskId);
    setDevDemoTasks(nextList);
    setSelectedTask((prev) => (prev?.id === taskId ? null : prev));
    setAlertMsg(null);
  };

  const buildAttendanceUrl = (task) =>
    task?.isDemo
      ? `/driver/absen?demo=${encodeURIComponent(task.id)}`
      : `/driver/absen?orderId=${encodeURIComponent(task.id)}`;

  const displayProfile = profile || (authUser?.role === 'DRIVER' ? authUser : null);
  const isEnglish = i18n.language === 'en';

  const chartSeries = useMemo(
    () =>
      buildTripSeries(
        [...mergedTasksByFilter.today, ...mergedTasksByFilter.active, ...mergedTasksByFilter.history],
        chartRange,
        isEnglish
      ),
    [mergedTasksByFilter, chartRange, isEnglish]
  );
  const totalPeriodTrips = chartSeries.reduce((sum, item) => sum + item.count, 0);

  return (
    <div className="stagger mx-auto max-w-md space-y-4 md:max-w-2xl">
      {/* Banner offline */}
      {!isOnline && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-3xl bg-red-600 px-4 py-2.5 text-white shadow-sm"
        >
          <span className="flex items-center gap-2 text-xs font-semibold">
            <WifiOff className="h-4 w-4 shrink-0" />
            Offline
          </span>
          <Button size="sm" variant="secondary" onClick={handleManualRefresh} disabled={isChecking}>
            {isChecking ? 'Cek…' : 'Coba lagi'}
          </Button>
        </div>
      )}

      {/* Akun diblokir */}
      {accountBlockedError && (
        <Notice
          action={
            <Button size="sm" variant="secondary" onClick={logout}>
              <LogOut className="h-4 w-4" /> {t('driver.blocked.logout')}
            </Button>
          }
        >
          {accountBlockedError}
        </Notice>
      )}

      {/* 1. Header Ringkas */}
      <header className="flex items-center justify-between gap-3 pt-0.5">
        <div className="min-w-0">
          <p className="text-xs font-medium text-[#5A7067] dark:text-[#8CA198]">{t(getGreetingKey())}</p>
          <div className="flex items-center gap-2">
            <h1 className="truncate text-2xl font-bold tracking-tight text-[#102620] dark:text-white">
              {loading && !displayProfile ? '...' : displayProfile?.name || t('driver.profile.fallbackName')}
            </h1>
            <span
              title={isOnline ? 'Online' : 'Offline'}
              className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                isChecking
                  ? 'animate-pulse bg-amber-400'
                  : isOnline
                    ? 'bg-[#3A8D6E] dark:bg-[#D6E2DC]'
                    : 'bg-red-500'
              }`}
            />
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={handleManualRefresh}
            disabled={loading || isChecking}
            aria-label={t('driver.profile.refresh')}
            className="grid h-10 w-10 place-items-center rounded-full border border-[#DCE2DF] bg-white text-[#14392F] shadow-2xs transition hover:bg-[#ECF0EE] disabled:opacity-50 dark:border-white/10 dark:bg-[#1A211E] dark:text-white dark:hover:bg-[#242F2B]"
          >
            <RefreshCw className={`h-4 w-4 ${loading || isChecking ? 'animate-spin' : ''}`} />
          </button>

          <Link
            to="/driver/daftar"
            aria-label={t('driver.nav.profile')}
            className="grid h-11 w-11 place-items-center overflow-hidden rounded-full border border-[#CFDCD5] bg-[#EBF1EE] text-xs font-bold text-[#104637] shadow-2xs ring-2 ring-white transition hover:scale-[1.03] dark:border-transparent dark:bg-[#D6E2DC] dark:text-[#121C19] dark:ring-[#242F2B]"
          >
            {profilePhotoUrl ? (
              <img src={profilePhotoUrl} alt={displayProfile?.name || ''} className="h-full w-full object-cover" />
            ) : (
              <span aria-hidden="true">{getDriverInitials(displayProfile?.name)}</span>
            )}
          </Link>
        </div>
      </header>

      {/* 2. Dual Hero Cards Ringkas */}
      <section aria-label="Ringkasan tugas" className="stagger grid grid-cols-12 gap-3">
        <button
          type="button"
          onClick={() => setTaskFilter('today')}
          aria-pressed={taskFilter === 'today'}
          className={`driver-hero-dark col-span-7 flex min-h-[136px] flex-col justify-between rounded-[26px] border border-white/[0.08] p-4 text-left text-white shadow-[0_10px_24px_rgba(16,52,42,0.13)] transition hover:-translate-y-0.5 dark:shadow-[0_12px_28px_rgba(0,0,0,0.35)] ${
            taskFilter === 'today'
              ? 'ring-2 ring-[#2F6F5B]/45 ring-offset-2 ring-offset-[#F5F6F4] dark:ring-[#8FB8A6] dark:ring-offset-[#0F1211]'
              : ''
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="flex items-center" aria-hidden="true">
              <span className="h-4.5 w-4.5 rounded-full bg-white/85" />
              <span className="-ml-1.5 h-4.5 w-4.5 rounded-full bg-[#C6D8CF]/45" />
            </span>
            <Radio className="h-4 w-4 text-[#A8C4B8]" />
          </div>

          <div>
            <p className="text-[11px] font-medium text-[#B8D7C9] dark:text-[#94AAA0]">Hari ini</p>
            <div className="mt-0.5 flex items-center justify-between gap-2">
              <span className="driver-display text-4xl leading-none font-bold text-white tabular-nums">
                {mergedTasksByFilter.today.length}
              </span>
              <span className="rounded-full bg-[#A8C4B8]/18 px-2.5 py-0.5 text-[10px] font-bold text-[#D6E4DD]">
                {mergedTasksByFilter.today.some((x) => x.status === 'ONGOING') ? 'Jalan' : 'Siap'}
              </span>
            </div>
          </div>
        </button>

        <div
          role="button"
          tabIndex={0}
          onClick={() => setTaskFilter('active')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setTaskFilter('active');
            }
          }}
          className={`driver-accent-sheen col-span-5 flex min-h-[136px] cursor-pointer flex-col justify-between rounded-[26px] border border-[#CFDCD5] p-4 text-left text-[#0F3329] shadow-[0_8px_20px_rgba(22,96,74,0.08)] transition hover:-translate-y-0.5 dark:border-transparent dark:text-[#121C19] dark:shadow-[0_10px_26px_rgba(0,0,0,0.22)] ${
            taskFilter === 'active'
              ? 'ring-2 ring-[#1D7F62]/45 ring-offset-2 ring-offset-[#F5F6F4] dark:ring-white dark:ring-offset-[#0F1211]'
              : ''
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="grid h-7 w-7 place-items-center rounded-full bg-[#1F352E] text-[#FFFFFF] dark:bg-[#121C19] dark:text-[#9BC0B0]">
              <Car className="h-3.5 w-3.5" />
            </span>
            <ArrowUpRight className="h-4 w-4 text-[#1F352E]/65 dark:text-[#121C19]/70" />
          </div>

          <div>
            <p className="text-[11px] font-semibold text-[#164A3B]/80 dark:text-[#121C19]/75">Aktif</p>
            <div className="mt-0.5 flex items-end justify-between gap-1">
              <span className="driver-display text-4xl leading-none font-bold tabular-nums">
                {mergedTasksByFilter.active.length}
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setTaskFilter('history');
                }}
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums transition ${
                  taskFilter === 'history'
                    ? 'bg-[#1F352E] text-[#FFFFFF] dark:bg-[#121C19] dark:text-[#9BC0B0]'
                    : 'bg-white/80 text-[#124536] hover:bg-white dark:bg-[#121C19]/12 dark:text-[#121C19]'
                }`}
              >
                <History className="h-2.5 w-2.5" />
                {mergedTasksByFilter.history.length}
              </button>
            </div>
          </div>
        </div>
      </section>

      <DriverRatingCard />

      {alertMsg && <Notice type={alertMsg.type}>{alertMsg.text}</Notice>}

      {/* 3. Daftar Tugas Ringkas */}
      <section id="daftar-tugas" aria-label={t('driver.tasks.title')} className="scroll-mt-20 space-y-3">
        <div className="flex items-center justify-between gap-2 px-0.5">
          <h2 className="truncate text-base font-bold tracking-tight text-[#102620] dark:text-white">
            {taskFilter === 'history' && displayProfile?.name
              ? `Riwayat · ${displayProfile.name}`
              : 'Daftar Tugas'}
          </h2>
          {IS_DEV_MODE && (
            <button
              type="button"
              onClick={handleAddDevDemoTask}
              disabled={!currentDriverId}
              className="inline-flex min-h-8 shrink-0 items-center gap-1 rounded-full border border-[#CFDCD5] bg-[#EBF1EE] px-3 text-[11px] font-bold text-[#104A39] transition hover:bg-[#DCE6E1] disabled:opacity-50 dark:border-transparent dark:bg-[#D6E2DC] dark:text-[#121C19] dark:hover:bg-[#C4D3CB]"
            >
              <FlaskConical className="h-3 w-3" /> + Uji
            </button>
          )}
        </div>

        {/* Pill Tabs */}
        <div
          ref={taskTabsRef}
          role="tablist"
          aria-label="Filter tugas"
          className="relative grid grid-cols-3 gap-1 rounded-full border border-[#D9E8E0] bg-[#E8ECEA] p-1 dark:border-white/[0.08] dark:bg-[#171D1B]"
        >
          <SlidingIndicator containerRef={taskTabsRef} selector='[aria-selected="true"]' watch={taskFilter} speed="tab" className="rounded-full bg-white shadow-xs dark:bg-[#D6E2DC]" />
          {[
            { id: 'today', label: 'Hari ini', count: mergedTasksByFilter.today.length },
            { id: 'active', label: 'Aktif', count: mergedTasksByFilter.active.length },
            { id: 'history', label: 'Riwayat', count: mergedTasksByFilter.history.length },
          ].map((tab) => {
            const selected = taskFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setTaskFilter(tab.id)}
                className={`btn-press segment-option relative flex min-h-9 items-center justify-center gap-1.5 rounded-full px-3 text-xs font-bold whitespace-nowrap ${
                  selected
                    ? 'text-[#103D30] dark:text-[#121C19]'
                    : 'text-[#556B63] hover:text-[#102620] dark:text-[#8CA198] dark:hover:text-white'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] tabular-nums ${
                    selected
                      ? 'bg-[#EBF1EE] text-[#104A39] dark:bg-[#121C19]/15 dark:text-[#121C19]'
                      : 'bg-black/[0.05] text-[#556B63] dark:bg-white/[0.08] dark:text-[#94AAA0]'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Daftar Kotak Tugas */}
        {loading ? (
          <div className="space-y-2.5" role="status" aria-busy="true">
            {[0, 1, 2].map((i) => (
              <div key={i} className="space-y-3 rounded-[24px] border border-[#E0E5E2] bg-white p-4 dark:border-white/[0.08] dark:bg-[#171D1B]">
                <div className="flex items-center gap-3">
                  <Skeleton className="h-10 w-10 rounded-full" />
                  <div className="flex-1 space-y-2"><Skeleton className="h-4 w-1/2" /><Skeleton className="h-3 w-1/3" /></div>
                  <Skeleton className="h-6 w-16 rounded-full" />
                </div>
                <Skeleton className="h-3 w-full" />
                <Skeleton className="h-9 w-full rounded-full" />
              </div>
            ))}
          </div>
        ) : fetchError ? (
          <div className="rounded-[24px] border border-[#E0E5E2] bg-white p-2 dark:border-white/[0.08] dark:bg-[#171D1B]">
            <EmptyState
              icon={AlertTriangle}
              title="Gagal memuat tugas"
              action={
                <Button variant="secondary" size="sm" onClick={handleManualRefresh}>
                  <RefreshCw className="h-4 w-4" /> Coba lagi
                </Button>
              }
            >
              {fetchError}
            </EmptyState>
          </div>
        ) : tasks.length === 0 ? (
          <div className="rounded-[24px] border border-[#E0E5E2] bg-white p-2 dark:border-white/[0.08] dark:bg-[#171D1B]">
            <EmptyState
              icon={Car}
              title="Belum ada tugas"
              action={
                IS_DEV_MODE && taskFilter !== 'history' ? (
                  <button
                    type="button"
                    onClick={handleAddDevDemoTask}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-[#1F352E] px-4 text-xs font-bold text-[#FFFFFF] transition hover:bg-[#2A463D] dark:bg-[#D6E2DC] dark:text-[#121C19]"
                  >
                    <FlaskConical className="h-3.5 w-3.5" /> Tambah Tugas Uji
                  </button>
                ) : null
              }
            >
              {taskFilter === 'history' ? 'Riwayat masih kosong.' : 'Tugas baru dari admin akan tampil di sini.'}
            </EmptyState>
          </div>
        ) : (
          <div key={taskFilter} className="stagger space-y-2.5">
            {tasks.map((task) => {
              const isSelfDrive = task.serviceType === 'SELF_DRIVE';
              const isHandoverDone = Boolean(task.driverHandoverDone);
              const isActiveOrder = ['CONFIRMED', 'ONGOING'].includes(task.status) && !isHandoverDone;
              const isOngoing = task.status === 'ONGOING' && !isHandoverDone;
              const isConfirmed = task.status === 'CONFIRMED' && !isHandoverDone;
              const progressMeta = isActiveOrder ? loadTripProgressMeta(currentDriverId, task.id) : null;
              const actionMeta = getTaskActionMeta(task, progressMeta);
              const attendanceUrl = buildAttendanceUrl(task);

              const cardSurface = isOngoing
                ? 'driver-accent-sheen border border-[#CFDCD5] text-[#0E3027] shadow-[0_8px_22px_rgba(20,90,69,0.10)] dark:border-transparent dark:text-[#121C19]'
                : isConfirmed
                  ? 'border border-[#DCE2DF] bg-white text-[#102620] shadow-[0_4px_16px_rgba(16,52,42,0.05)] dark:border-white/[0.10] dark:bg-[#1C2421] dark:text-white'
                  : 'border border-[#E2E6E4] bg-white/95 text-[#102620] dark:border-white/[0.08] dark:bg-[#171D1B] dark:text-white';

              const mutedText = isOngoing
                ? 'text-[#154437]/80 dark:text-[#121C19]/70'
                : 'text-[#5A7067] dark:text-[#94AAA0]';

              return (
                <article key={task.id} className={`lift space-y-3 rounded-[24px] p-4 ${cardSurface}`}>
                  {/* Baris 1: Ikon + Mobil & Plat + Status */}
                  <div className="flex items-center gap-3">
                    <span
                      className={`grid h-10 w-10 shrink-0 place-items-center rounded-full ${
                        isOngoing
                          ? 'bg-[#1F352E] text-[#FFFFFF] dark:bg-[#121C19] dark:text-[#9BC0B0]'
                          : isConfirmed
                            ? 'bg-[#EBF1EE] text-[#14503F] dark:bg-white dark:text-[#0E1614]'
                            : 'bg-[#EEF2F0] text-[#355147] dark:bg-white/[0.08] dark:text-[#9BC0B0]'
                      }`}
                    >
                      {isSelfDrive ? <KeyRound className="h-5 w-5" /> : <Car className="h-5 w-5" />}
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <h3 className="truncate text-[15px] font-bold tracking-tight">
                            {task.carType?.name || 'Unit'}
                          </h3>
                          {isSelfDrive && (
                            <span
                              className={`shrink-0 rounded-full px-2 py-0.5 text-[9px] font-bold uppercase ${
                                isOngoing
                                  ? 'bg-white/75 text-[#0E3027]'
                                  : 'bg-sky-100 text-sky-800 dark:bg-sky-900/50 dark:text-sky-200'
                              }`}
                            >
                              Lepas Kunci
                            </span>
                          )}
                        </div>
                        <span
                          className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                            isHandoverDone
                              ? 'bg-[#EBF1EE] text-[#104C3A] dark:bg-[#1F2F29] dark:text-[#9BC0B0]'
                              : isOngoing
                                ? 'bg-[#1F352E] text-[#FFFFFF] dark:bg-[#121C19] dark:text-[#9BC0B0]'
                                : isConfirmed
                                  ? 'border border-[#CFDCD5] bg-[#EBF1EE] text-[#104C3A] dark:border-transparent dark:bg-[#D6E2DC] dark:text-[#121C19]'
                                  : 'bg-[#E8ECEA] text-[#3A544B] dark:bg-white/10 dark:text-[#C2D4CC]'
                          }`}
                        >
                          {isHandoverDone ? 'Kunci Diserahkan' : t(`status.${task.status}`, task.status)}
                        </span>
                      </div>
                      <p className={`truncate text-xs tabular-nums ${mutedText}`}>
                        <span className="font-mono font-semibold">{task.carUnit?.plateNumber || '-'}</span>
                        {' · '}
                        <span>{formatShortTime(task.startTime)}</span>
                        {' · '}
                        <span>{task.customer?.name || '-'}</span>
                      </p>
                    </div>
                  </div>

                  {/* Baris 2: Lokasi 1 baris ringkas */}
                  <p className={`flex items-center gap-1.5 truncate text-xs ${mutedText}`}>
                    <MapPin className="h-3.5 w-3.5 shrink-0 opacity-80" />
                    <span className="truncate">{task.pickupAddress || task.pickupCity || 'Palu'}</span>
                  </p>

                  {/* Baris 3: Tombol Aksi Ringkas */}
                  <div className="space-y-2">
                    {isActiveOrder && (
                      <Link
                        to={attendanceUrl}
                        className={`flex min-h-11 w-full items-center justify-between rounded-full px-4 text-xs font-bold transition ${
                          isOngoing
                            ? 'bg-[#1F352E] text-[#FFFFFF] hover:bg-[#2A463D] dark:bg-[#121C19] dark:text-[#9BC0B0]'
                            : 'bg-[#1F352E] text-[#FFFFFF] shadow-xs hover:bg-[#2A463D] dark:bg-[#D6E2DC] dark:text-[#121C19] dark:hover:bg-[#C4D3CB]'
                        }`}
                      >
                        <span className="inline-flex items-center gap-2">
                          {actionMeta.icon === 'key' ? (
                            <KeyRound className="h-4 w-4" />
                          ) : actionMeta.icon === 'flag' ? (
                            <Flag className="h-4 w-4" />
                          ) : (
                            <ScanFace className="h-4 w-4" />
                          )}
                          {actionMeta.label}
                        </span>
                        <ArrowRight className="h-4 w-4 shrink-0" />
                      </Link>
                    )}

                    <div className="flex items-center gap-2">
                      <a
                        href={buildPickupMapsUrl(task)}
                        target="_blank"
                        rel="noreferrer"
                        className={`inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-full px-3 text-xs font-bold transition ${
                          isOngoing
                            ? 'bg-white/75 text-[#124536] hover:bg-white dark:bg-[#121C19]/12 dark:text-[#121C19]'
                            : 'border border-[#E0E5E2] bg-[#F1F4F2] text-[#14392F] hover:bg-[#E7F3ED] dark:border-white/10 dark:bg-white/[0.07] dark:text-white'
                        }`}
                      >
                        <Navigation className="h-3.5 w-3.5" /> Maps
                      </a>

                      <button
                        type="button"
                        onClick={() => setSelectedTask(task)}
                        className={`inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-full px-3 text-xs font-bold transition ${
                          isOngoing
                            ? 'bg-white/75 text-[#124536] hover:bg-white dark:bg-[#121C19]/12 dark:text-[#121C19]'
                            : 'border border-[#E0E5E2] bg-[#F1F4F2] text-[#14392F] hover:bg-[#E7F3ED] dark:border-white/10 dark:bg-white/[0.07] dark:text-white'
                        }`}
                      >
                        Detail
                      </button>

                      {task.customer?.phone && (
                        <a
                          href={`tel:${task.customer.phone}`}
                          aria-label="Hubungi pelanggan"
                          title={task.customer.phone}
                          className={`grid h-9 w-9 shrink-0 place-items-center rounded-full transition ${
                            isOngoing
                              ? 'bg-white/75 text-[#124536] hover:bg-white dark:bg-[#121C19]/12 dark:text-[#121C19]'
                              : 'border border-[#E0E5E2] bg-[#F1F4F2] text-[#14392F] hover:bg-[#E7F3ED] dark:border-white/10 dark:bg-white/[0.07] dark:text-[#9BC0B0]'
                          }`}
                        >
                          <Phone className="h-3.5 w-3.5" />
                        </a>
                      )}

                      {task.isDemo && (
                        <button
                          type="button"
                          onClick={() => handleRemoveDevDemoTask(task.id)}
                          aria-label="Hapus simulasi"
                          title="Hapus simulasi"
                          className={`grid h-9 w-9 shrink-0 place-items-center rounded-full transition ${
                            isOngoing
                              ? 'bg-red-600/15 text-red-900 hover:bg-red-600/25'
                              : 'bg-red-50 text-red-600 hover:bg-red-100 dark:bg-red-500/15 dark:text-red-300'
                          }`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* 4. Grafik Ringkasan Trip */}
      <section
        aria-label="Ringkasan Trip"
        className="space-y-3 rounded-[26px] border border-[#E0E5E2] bg-white p-4.5 text-[#102620] shadow-[0_4px_18px_rgba(16,52,42,0.05)] dark:border-white/[0.08] dark:bg-[#171D1B] dark:text-white"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-baseline gap-2">
            <p className="text-xs font-semibold text-[#5A7067] dark:text-[#8EA59B]">Trip</p>
            <p className="driver-display text-2xl leading-none font-bold tabular-nums">{totalPeriodTrips}</p>
          </div>

          <div className="inline-flex items-center gap-1 rounded-full bg-[#E8ECEA] p-1 dark:bg-white/[0.07]">
            {[
              { id: 'week', label: '7H' },
              { id: 'month', label: '4M' },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setChartRange(opt.id)}
                className={`min-h-7 rounded-full px-2.5 text-[11px] font-bold transition ${
                  chartRange === opt.id
                    ? 'bg-white text-[#103D30] shadow-2xs dark:bg-[#D6E2DC] dark:text-[#121C19]'
                    : 'text-[#5A7067] hover:text-[#102620] dark:text-[#8EA59B] dark:hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <TripOverviewChart series={chartSeries} />
      </section>

      {/* Modal Detail Lengkap (tetap memuat semua info lengkap saat driver butuh) */}
      <Modal
        open={Boolean(selectedTask)}
        onClose={() => setSelectedTask(null)}
        title={selectedTask ? `#${selectedTask.orderCode}` : ''}
        footer={
          selectedTask && (() => {
            const canAct = ['CONFIRMED', 'ONGOING'].includes(selectedTask.status) && !selectedTask.driverHandoverDone;
            const modalAction = canAct
              ? getTaskActionMeta(selectedTask, loadTripProgressMeta(currentDriverId, selectedTask.id))
              : null;
            return (
              <>
                {canAct && modalAction && (
                  <Link
                    to={buildAttendanceUrl(selectedTask)}
                    onClick={() => setSelectedTask(null)}
                    className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-full bg-[#1F352E] px-4 text-sm font-bold text-[#FFFFFF] transition hover:bg-[#2A463D] dark:bg-[#D6E2DC] dark:text-[#121C19]"
                  >
                    {modalAction.icon === 'key' ? (
                      <KeyRound className="h-4 w-4" />
                    ) : modalAction.icon === 'flag' ? (
                      <Flag className="h-4 w-4" />
                    ) : (
                      <ScanFace className="h-4 w-4" />
                    )}
                    {modalAction.label}
                  </Link>
                )}
                <Button
                  variant="secondary"
                  className={canAct ? 'rounded-full' : 'flex-1 rounded-full'}
                  onClick={() => setSelectedTask(null)}
                >
                  Tutup
                </Button>
              </>
            );
          })()
        }
      >
        {selectedTask && (
          <div className="space-y-3 text-sm">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge tone={selectedTask.driverHandoverDone ? 'brand' : STATUS_TONE[selectedTask.status] || 'slate'}>
                {selectedTask.driverHandoverDone ? 'Kunci Diserahkan' : t(`status.${selectedTask.status}`, selectedTask.status)}
              </Badge>
              <Badge tone={selectedTask.serviceType === 'SELF_DRIVE' ? 'blue' : 'slate'}>
                {selectedTask.serviceType === 'SELF_DRIVE' ? 'Lepas Kunci · Antar' : 'Dengan Driver'}
              </Badge>
            </div>
            <dl className="space-y-1.5 rounded-2xl bg-[#F1F4F2] p-3.5 dark:bg-white/[0.05]">
              {[
                ['Unit', selectedTask.carType?.name || '-'],
                ['Plat', selectedTask.carUnit?.plateNumber || '-'],
                ['Paket', t(`package.${selectedTask.packageType}`, selectedTask.packageType)],
              ].map(([k, v]) => (
                <div key={k} className="flex justify-between gap-3">
                  <dt className="text-[#5A7067] dark:text-[#8CA198]">{k}</dt>
                  <dd className="text-right font-semibold text-[#102620] dark:text-white">{v}</dd>
                </div>
              ))}
            </dl>
            <div className="space-y-2 rounded-2xl bg-[#F1F4F2] p-3.5 dark:bg-white/[0.05]">
              <p className="flex items-center gap-2">
                <UserRound className="h-4 w-4 shrink-0 text-[#5A7067]" />
                <span className="font-semibold text-[#102620] dark:text-white">{selectedTask.customer?.name || '-'}</span>
              </p>
              {selectedTask.customer?.phone && (
                <p className="flex items-center gap-2 tabular-nums">
                  <Phone className="h-4 w-4 shrink-0 text-[#5A7067]" />
                  <a
                    href={`tel:${selectedTask.customer.phone}`}
                    className="font-bold text-[#145B47] underline decoration-[#8FB8A6] decoration-2 dark:text-[#9BC0B0]"
                  >
                    {selectedTask.customer.phone}
                  </a>
                </p>
              )}
              <p className="flex items-start gap-2">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#5A7067]" />
                <span>
                  <span className="font-semibold text-[#102620] dark:text-white">{selectedTask.pickupCity}:</span>{' '}
                  {selectedTask.pickupAddress}
                </span>
              </p>
              <p className="flex items-center gap-2 tabular-nums">
                <Clock className="h-4 w-4 shrink-0 text-[#5A7067]" />
                {formatDateTime(selectedTask.startTime)} — {formatDateTime(selectedTask.endTime)}
              </p>
              {extractPickupMeta(selectedTask).cleanNotes && (
                <p className="border-t border-[#D9E6DF] pt-2 text-xs dark:border-white/10">
                  {extractPickupMeta(selectedTask).cleanNotes}
                </p>
              )}
            </div>
            <Button
              as="a"
              href={buildPickupMapsUrl(selectedTask)}
              target="_blank"
              rel="noreferrer"
              variant="secondary"
              size="sm"
              className="w-full rounded-full"
            >
              <Navigation className="h-4 w-4" /> Buka Maps
            </Button>
          </div>
        )}
      </Modal>
    </div>
  );
}

export default DriverDashboardPage;
