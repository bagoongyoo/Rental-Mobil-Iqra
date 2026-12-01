// Dashboard Tugas Driver (logika Dev 3):
// Tema ringan & bersih: Header sapaan + avatar, 3 kartu ringkasan pastel (Hari ini, Aktif, Riwayat),
// kartu daftar tugas bergaya Recent Activity, dan grafik Ringkasan Trip dari data nyata.
import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  CalendarClock,
  Car,
  Check,
  CheckCircle2,
  Clock,
  History,
  LocateFixed,
  LogOut,
  MapPin,
  Navigation,
  Phone,
  Play,
  RefreshCw,
  ScanFace,
  UserRound,
  WifiOff,
} from 'lucide-react';
import {
  fetchAuthorizedAsset,
  getMyDriverProfileApi,
  getDriverTasksApi,
  startDriverTaskApi,
  completeDriverTaskApi,
} from '../api/driverApi';
import { useNetworkStatus } from '../hooks/useNetworkStatus';
import { useDriverLiveLocation } from '../hooks/useDriverLiveLocation';
import { connectSocket } from '../../../lib/socket';
import { useAuth } from '../../../lib/auth';
import { formatDateTime } from '../../../lib/format';
import { Badge, Button, EmptyState, Modal, Segmented, Spinner } from '../../../components/ui';
import { useDriverLogout } from '../DriverLayout';

const STATUS_TONE = { CONFIRMED: 'blue', ONGOING: 'brand', COMPLETED: 'slate', CANCELLED: 'red' };

const STATUS_ICON_BG = {
  CONFIRMED: 'bg-sky-100 text-sky-700 dark:bg-sky-950/70 dark:text-sky-300',
  ONGOING: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300',
  COMPLETED: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
  CANCELLED: 'bg-red-100 text-red-700 dark:bg-red-950/70 dark:text-red-300',
};

const DAY_LABELS_ID = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
const DAY_LABELS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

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

/** Hitung statistik trip nyata 7 hari terakhir atau 4 minggu terakhir untuk grafik ringkasan. */
function buildTripSeries(allOrders, range, isEnglish) {
  const uniqueMap = new Map();
  allOrders.forEach((o) => {
    if (o?.id != null) uniqueMap.set(o.id, o);
  });
  const list = Array.from(uniqueMap.values());
  const now = new Date();

  if (range === 'month') {
    const buckets = Array.from({ length: 4 }, (_, idx) => {
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (3 - idx) * 7 - 6, 0, 0, 0);
      const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (3 - idx) * 7, 23, 59, 59);
      const count = list.filter((o) => {
        const t = new Date(o.startTime || o.createdAt);
        return !Number.isNaN(t.getTime()) && t >= start && t <= end;
      }).length;
      return { label: isEnglish ? `W${idx + 1}` : `M${idx + 1}`, count };
    });
    return buckets;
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

/** Grafik area halus SVG untuk Ringkasan Trip (mengikuti gaya kartu grafik bawah referensi). */
function TripOverviewChart({ series }) {
  const width = 320;
  const height = 104;
  const padX = 16;
  const padTop = 14;
  const padBottom = 14;
  const maxVal = Math.max(1, ...series.map((s) => s.count));
  const stepX = series.length > 1 ? (width - padX * 2) / (series.length - 1) : 0;

  const points = series.map((item, idx) => {
    const x = padX + idx * stepX;
    const ratio = item.count / maxVal;
    const y = height - padBottom - ratio * (height - padTop - padBottom);
    return { x, y, ...item };
  });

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

  return (
    <div className="space-y-1.5">
      <svg viewBox={`0 0 ${width} ${height}`} className="h-28 w-full overflow-visible" role="img" aria-label="Grafik ringkasan trip">
        <defs>
          <linearGradient id="driverTripArea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#159676" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#159676" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {/* Garis bantu halus horizontal */}
        {[0.25, 0.5, 0.75, 1].map((frac) => {
          const y = padTop + (height - padTop - padBottom) * frac;
          return (
            <line
              key={frac}
              x1={padX}
              y1={y}
              x2={width - padX}
              y2={y}
              className="stroke-slate-200/80 dark:stroke-slate-800"
              strokeWidth="1"
              strokeDasharray="3 3"
            />
          );
        })}

        {areaPath && <path d={areaPath} fill="url(#driverTripArea)" />}
        {linePath && (
          <path
            d={linePath}
            fill="none"
            className="stroke-brand-600 dark:stroke-brand-400"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
        )}

        {points.map((pt) => (
          <circle
            key={pt.label}
            cx={pt.x}
            cy={pt.y}
            r="3.5"
            className="fill-white stroke-brand-600 dark:fill-slate-900 dark:stroke-brand-400"
            strokeWidth="2"
          />
        ))}
      </svg>

      <div className="flex items-center justify-between px-2 text-[11px] font-medium text-slate-400 tabular-nums">
        {series.map((s) => (
          <span key={s.label}>{s.label}</span>
        ))}
      </div>
    </div>
  );
}

/** Kotak pesan sukses / gagal. */
function Notice({ type = 'error', children, action }) {
  const ok = type === 'success';
  return (
    <div
      role={ok ? 'status' : 'alert'}
      className={`flex items-start gap-2.5 rounded-2xl px-3.5 py-3 text-sm ${
        ok
          ? 'bg-brand-50 text-brand-900 dark:bg-brand-950/60 dark:text-brand-200'
          : 'bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-300'
      }`}
    >
      {ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> : <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />}
      <div className="min-w-0 flex-1 space-y-2">
        <p>{children}</p>
        {action}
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
  const [taskFilter, setTaskFilter] = useState('today');
  const [chartRange, setChartRange] = useState('week'); // 'week' | 'month'
  const [selectedTask, setSelectedTask] = useState(null);

  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState('');
  const [accountBlockedError, setAccountBlockedError] = useState('');
  const [actionLoading, setActionLoading] = useState(false);
  const [alertMsg, setAlertMsg] = useState(null);

  const tasksSectionRef = useRef(null);
  const profilePhotoUrlRef = useRef(profilePhotoUrl);
  profilePhotoUrlRef.current = profilePhotoUrl;

  const { isOnline, isChecking, verifyConnectionBeforeAction } = useNetworkStatus();

  const tasks = tasksByFilter[taskFilter] || [];
  const ongoingOrder =
    tasksByFilter.active.find((x) => x.status === 'ONGOING') ||
    tasksByFilter.today.find((x) => x.status === 'ONGOING') ||
    null;

  // Pelacakan lokasi otomatis di latar belakang saat ada tugas ONGOING
  const { permissionStatus, coords, requestLocationPermission } = useDriverLiveLocation({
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
          if (!prevSelected) return null;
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
    await verifyConnectionBeforeAction();
    await loadData();
  };

  const handleStartTask = async (task) => {
    setAlertMsg(null);
    const online = await verifyConnectionBeforeAction();
    if (!online) {
      setAlertMsg({ type: 'error', text: t('driver.msg.offlineStart') });
      return;
    }

    setActionLoading(true);
    try {
      const currentCoords = await requestLocationPermission();
      await startDriverTaskApi(task.id, {
        gpsGranted: true,
        lat: currentCoords.lat,
        lng: currentCoords.lng,
      });
      setAlertMsg({ type: 'success', text: t('driver.msg.started', { code: task.orderCode }) });
      setSelectedTask(null);
      await loadData();
    } catch (err) {
      setAlertMsg({ type: 'error', text: sanitizeUiError(err.message, t('driver.msg.loadFail')) });
    } finally {
      setActionLoading(false);
    }
  };

  const handleCompleteTask = async (task) => {
    setAlertMsg(null);
    const online = await verifyConnectionBeforeAction();
    if (!online) {
      setAlertMsg({ type: 'error', text: t('driver.msg.offlineComplete') });
      return;
    }

    setActionLoading(true);
    try {
      await completeDriverTaskApi(task.id, { lat: coords?.lat, lng: coords?.lng });
      setAlertMsg({ type: 'success', text: t('driver.msg.completed', { code: task.orderCode }) });
      setSelectedTask(null);
      await loadData();
    } catch (err) {
      setAlertMsg({ type: 'error', text: sanitizeUiError(err.message, t('driver.msg.loadFail')) });
    } finally {
      setActionLoading(false);
    }
  };

  const handleCycleTaskFilter = () => {
    const nextFilter = taskFilter === 'today' ? 'active' : taskFilter === 'active' ? 'history' : 'today';
    setTaskFilter(nextFilter);
    tasksSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  const displayProfile = profile || (authUser?.role === 'DRIVER' ? authUser : null);
  const isEnglish = i18n.language === 'en';

  const chartSeries = useMemo(
    () =>
      buildTripSeries(
        [...tasksByFilter.today, ...tasksByFilter.active, ...tasksByFilter.history],
        chartRange,
        isEnglish
      ),
    [tasksByFilter, chartRange, isEnglish]
  );
  const totalPeriodTrips = chartSeries.reduce((sum, item) => sum + item.count, 0);

  const summaryCards = [
    {
      id: 'today',
      label: t('driver.tasks.filter.today'),
      count: tasksByFilter.today.length,
      icon: CalendarClock,
      box: 'bg-emerald-50 border-emerald-200/70 dark:bg-emerald-950/35 dark:border-emerald-800/60',
      iconTone: 'text-emerald-600 dark:text-emerald-400',
      activeRing: 'ring-2 ring-emerald-500/70',
    },
    {
      id: 'active',
      label: t('driver.tasks.filter.active'),
      count: tasksByFilter.active.length,
      icon: Car,
      box: 'bg-sky-50 border-sky-200/70 dark:bg-sky-950/35 dark:border-sky-800/60',
      iconTone: 'text-sky-600 dark:text-sky-400',
      activeRing: 'ring-2 ring-sky-500/70',
    },
    {
      id: 'history',
      label: t('driver.tasks.filter.history'),
      count: tasksByFilter.history.length,
      icon: History,
      box: 'bg-amber-50 border-amber-200/70 dark:bg-amber-950/35 dark:border-amber-800/60',
      iconTone: 'text-amber-600 dark:text-amber-400',
      activeRing: 'ring-2 ring-amber-500/70',
    },
  ];

  return (
    <div className="mx-auto max-w-md space-y-4 md:max-w-2xl">
      {/* Banner peringatan offline */}
      {!isOnline && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-2xl bg-red-600 px-4 py-3 text-white">
          <span className="flex items-center gap-2 text-sm font-semibold">
            <WifiOff className="h-4 w-4 shrink-0" />
            {t('driver.offline.banner')}
          </span>
          <Button size="sm" variant="secondary" onClick={handleManualRefresh} disabled={isChecking}>
            {isChecking ? t('driver.offline.checking') : t('driver.offline.recheck')}
          </Button>
        </div>
      )}

      {/* Akun diblokir / belum disetujui admin */}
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

      {/* 1. Header Sapaan & Avatar Kanan (mengikuti struktur Good Morning, Nama + Avatar) */}
      <header className="flex items-center justify-between gap-3 pt-1">
        <div className="min-w-0">
          <p className="text-sm font-medium text-slate-500 dark:text-slate-400">{t(getGreetingKey())},</p>
          <h1 className="truncate text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
            {loading && !displayProfile ? '...' : displayProfile?.name || t('driver.profile.fallbackName')}
          </h1>
          <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500 tabular-nums dark:text-slate-400">
            <span className="inline-flex items-center gap-1 font-semibold">
              <span
                className={`h-2 w-2 rounded-full ${
                  isChecking ? 'animate-pulse bg-amber-500' : isOnline ? 'bg-brand-500' : 'bg-red-500'
                }`}
              />
              {isChecking
                ? t('driver.profile.checking')
                : isOnline
                  ? t('driver.profile.online')
                  : t('driver.profile.offline')}
            </span>
            <span aria-hidden="true">·</span>
            <span className="truncate">
              {t('driver.profile.sim')}: {displayProfile?.driverProfile?.licenseNumber || t('driver.profile.simNone')}
            </span>
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={handleManualRefresh}
            disabled={loading || isChecking}
            aria-label={t('driver.profile.refresh')}
            title={t('driver.profile.refresh')}
            className="grid h-11 w-11 place-items-center rounded-full border border-slate-200/90 bg-white text-slate-600 shadow-xs transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <RefreshCw className={`h-4 w-4 ${loading || isChecking ? 'animate-spin' : ''}`} />
          </button>

          <Link
            to="/driver/daftar"
            aria-label={t('driver.nav.profile')}
            title={t('driver.nav.profile')}
            className="grid h-13 w-13 place-items-center overflow-hidden rounded-full bg-sky-100 text-sm font-extrabold text-sky-800 ring-2 ring-white shadow-xs transition hover:ring-brand-400 dark:bg-brand-900/70 dark:text-brand-100 dark:ring-slate-800"
          >
            {profilePhotoUrl ? (
              <img src={profilePhotoUrl} alt={displayProfile?.name || ''} className="h-full w-full object-cover" />
            ) : (
              <span aria-hidden="true">{getDriverInitials(displayProfile?.name)}</span>
            )}
          </Link>
        </div>
      </header>

      {/* 2. 3 Kartu Ringkasan Pastel (Hari ini · Aktif · Riwayat) */}
      <section aria-label={t('driver.tasks.title')} className="grid grid-cols-3 gap-2.5">
        {summaryCards.map((item) => {
          const isSelected = taskFilter === item.id;
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTaskFilter(item.id)}
              aria-pressed={isSelected}
              className={`flex flex-col items-start rounded-2xl border p-3.5 text-left transition ${item.box} ${
                isSelected ? item.activeRing : 'hover:opacity-95'
              }`}
            >
              <Icon className={`h-5 w-5 ${item.iconTone}`} />
              <p className="mt-2.5 text-2xl leading-none font-extrabold text-slate-900 tabular-nums dark:text-white">
                {item.count}
              </p>
              <p className="mt-1 truncate text-xs font-semibold text-slate-600 dark:text-slate-300">{item.label}</p>
            </button>
          );
        })}
      </section>

      {alertMsg && <Notice type={alertMsg.type}>{alertMsg.text}</Notice>}

      {/* 3. Kartu Daftar Tugas (bergaya Recent Activity + View All) */}
      <section
        ref={tasksSectionRef}
        aria-label={t('driver.tasks.title')}
        className="overflow-hidden rounded-3xl border border-slate-200/80 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="space-y-3 border-b border-slate-100 p-4 dark:border-slate-800">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-extrabold tracking-tight text-slate-900 dark:text-white">
              {t('driver.tasks.title')}
            </h2>
            <button
              type="button"
              onClick={handleCycleTaskFilter}
              className="inline-flex min-h-9 items-center rounded-lg px-2 text-xs font-semibold text-brand-700 transition hover:bg-brand-50 dark:text-brand-400 dark:hover:bg-brand-950/50"
            >
              {t('common.seeAll')}
            </button>
          </div>

          <Segmented
            className="w-full"
            value={taskFilter}
            onChange={setTaskFilter}
            options={['today', 'active', 'history'].map((id) => ({
              value: id,
              label: t(`driver.tasks.filter.${id}`),
            }))}
          />
        </div>

        {loading ? (
          <Spinner />
        ) : fetchError ? (
          <EmptyState
            icon={AlertTriangle}
            title={t('driver.tasks.errorTitle')}
            action={
              <Button variant="secondary" size="sm" onClick={handleManualRefresh}>
                <RefreshCw className="h-4 w-4" /> {t('driver.tasks.retry')}
              </Button>
            }
          >
            {fetchError}
          </EmptyState>
        ) : tasks.length === 0 ? (
          <EmptyState icon={Car} title={t('driver.tasks.emptyTitle')}>
            {t('driver.tasks.emptyText')}
          </EmptyState>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {tasks.map((task) => {
              const isActiveOrder = ['CONFIRMED', 'ONGOING'].includes(task.status);
              const { hasPin } = extractPickupMeta(task);

              return (
                <article key={task.id} className="space-y-3 p-4">
                  {/* Baris utama bergaya Recent Activity: ikon bulat kiri + info tengah + status/jam kanan */}
                  <div className="flex items-start gap-3">
                    <span
                      className={`grid h-10 w-10 shrink-0 place-items-center rounded-full ${
                        STATUS_ICON_BG[task.status] || STATUS_ICON_BG.COMPLETED
                      }`}
                    >
                      <Car className="h-5 w-5" />
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="truncate text-sm font-bold text-slate-900 dark:text-white">
                          {task.carType?.name || t('driver.tasks.unitFallback')} ·{' '}
                          <span className="font-mono tabular-nums">
                            {task.carUnit?.plateNumber || t('driver.tasks.plateNone')}
                          </span>
                        </h3>
                        <Badge tone={STATUS_TONE[task.status] || 'slate'}>
                          {t(`status.${task.status}`, task.status)}
                        </Badge>
                      </div>

                      <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-mono font-semibold">#{task.orderCode}</span> · {task.pickupCity || 'Palu'} —{' '}
                        {task.customer?.name || '-'}
                      </p>

                      <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3 w-3" /> {formatDateTime(task.startTime)}
                        </span>
                        {hasPin && (
                          <span className="inline-flex items-center gap-1 font-semibold text-brand-700 dark:text-brand-400">
                            <LocateFixed className="h-3 w-3" /> {t('driver.tasks.pinAccurate')}
                          </span>
                        )}
                        {task.customer?.phone && (
                          <a
                            href={`tel:${task.customer.phone}`}
                            className="inline-flex items-center gap-1 font-semibold text-brand-700 hover:underline dark:text-brand-400"
                          >
                            <Phone className="h-3 w-3" /> {task.customer.phone}
                          </a>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Aksi cepat per tugas */}
                  <div className="flex flex-wrap gap-2 pl-0 sm:pl-13">
                    <Button
                      as="a"
                      href={buildPickupMapsUrl(task)}
                      target="_blank"
                      rel="noreferrer"
                      variant="secondary"
                      size="sm"
                      className="min-h-10 flex-1"
                    >
                      <Navigation className="h-4 w-4" /> {t('driver.tasks.openMaps')}
                    </Button>

                    {isActiveOrder ? (
                      <Button as={Link} to="/driver/absen" variant="soft" size="sm" className="min-h-10 flex-1">
                        <ScanFace className="h-4 w-4" /> Absen Trip
                      </Button>
                    ) : (
                      <Button
                        variant="secondary"
                        size="sm"
                        className="min-h-10 flex-1"
                        onClick={() => setSelectedTask(task)}
                      >
                        {t('driver.tasks.detail')}
                      </Button>
                    )}

                    {task.status === 'CONFIRMED' && (
                      <Button
                        size="sm"
                        className="min-h-10 w-full"
                        disabled={actionLoading || !isOnline || permissionStatus === 'denied'}
                        onClick={() => handleStartTask(task)}
                      >
                        <Play className="h-4 w-4 fill-current" /> {t('driver.tasks.start')}
                      </Button>
                    )}
                    {task.status === 'ONGOING' && (
                      <Button
                        size="sm"
                        className="min-h-10 w-full"
                        disabled={actionLoading || !isOnline}
                        onClick={() => handleCompleteTask(task)}
                      >
                        <Check className="h-4 w-4" /> {t('driver.tasks.finish')}
                      </Button>
                    )}
                    {isActiveOrder && (
                      <button
                        type="button"
                        onClick={() => setSelectedTask(task)}
                        className="flex min-h-9 w-full items-center justify-center rounded-lg text-xs font-semibold text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                      >
                        {t('driver.tasks.fullDetail')}
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* 4. Kartu Grafik Ringkasan Trip (bergaya Sales Overview + pil periode + grafik garis halus) */}
      <section
        aria-label="Ringkasan Trip"
        className="space-y-3 rounded-3xl border border-slate-200/80 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-extrabold tracking-tight text-slate-900 dark:text-white">
              Ringkasan Trip
            </h2>
            <p className="text-xs text-slate-500 tabular-nums dark:text-slate-400">
              {totalPeriodTrips} trip {chartRange === 'week' ? 'dalam 7 hari terakhir' : 'dalam 4 minggu terakhir'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setChartRange((prev) => (prev === 'week' ? 'month' : 'week'))}
            className="inline-flex min-h-9 items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            {chartRange === 'week' ? 'Minggu ini' : 'Bulan ini'}
          </button>
        </div>

        <TripOverviewChart series={chartSeries} />
      </section>

      {/* Modal rincian tugas */}
      <Modal
        open={Boolean(selectedTask)}
        onClose={() => setSelectedTask(null)}
        title={selectedTask ? t('driver.modal.title', { code: selectedTask.orderCode }) : ''}
        footer={
          selectedTask && (
            <>
              {selectedTask.status === 'CONFIRMED' && (
                <Button
                  className="flex-1"
                  disabled={actionLoading || !isOnline || permissionStatus === 'denied'}
                  onClick={() => handleStartTask(selectedTask)}
                >
                  <Play className="h-4 w-4 fill-current" /> {t('driver.tasks.start')}
                </Button>
              )}
              {selectedTask.status === 'ONGOING' && (
                <Button
                  className="flex-1"
                  disabled={actionLoading || !isOnline}
                  onClick={() => handleCompleteTask(selectedTask)}
                >
                  <Check className="h-4 w-4" /> {t('driver.modal.markDone')}
                </Button>
              )}
              <Button
                variant="secondary"
                className={selectedTask.status === 'CONFIRMED' || selectedTask.status === 'ONGOING' ? '' : 'flex-1'}
                onClick={() => setSelectedTask(null)}
              >
                {t('common.close')}
              </Button>
            </>
          )
        }
      >
        {selectedTask && (
          <div className="space-y-3 text-sm">
            <Badge tone={STATUS_TONE[selectedTask.status] || 'slate'}>
              {t(`status.${selectedTask.status}`, selectedTask.status)}
            </Badge>
            <dl className="space-y-1.5 rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
              {[
                [t('driver.modal.car'), selectedTask.carType?.name || '-'],
                [t('driver.modal.plate'), selectedTask.carUnit?.plateNumber || '-'],
                [
                  t('driver.modal.colorYear'),
                  `${selectedTask.carUnit?.color || '-'} / ${selectedTask.carUnit?.year || '-'}`,
                ],
                [
                  t('driver.modal.package'),
                  `${t(`package.${selectedTask.packageType}`, selectedTask.packageType)} · ${t(`service.${selectedTask.serviceType}`, selectedTask.serviceType)}`,
                ],
              ].map(([k, v]) => (
                <div key={k} className="flex justify-between gap-3">
                  <dt className="text-slate-500">{k}</dt>
                  <dd className="text-right font-semibold text-slate-900 dark:text-white">{v}</dd>
                </div>
              ))}
            </dl>
            <div className="space-y-2 rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
              <p className="flex items-center gap-2">
                <UserRound className="h-4 w-4 shrink-0 text-slate-400" />
                <span className="font-semibold text-slate-900 dark:text-white">{selectedTask.customer?.name || '-'}</span>
              </p>
              <p className="flex items-center gap-2 tabular-nums">
                <Phone className="h-4 w-4 shrink-0 text-slate-400" />
                {selectedTask.customer?.phone ? (
                  <a
                    href={`tel:${selectedTask.customer.phone}`}
                    className="font-semibold text-brand-700 dark:text-brand-400"
                  >
                    {selectedTask.customer.phone}
                  </a>
                ) : (
                  '-'
                )}
              </p>
              <p className="flex items-start gap-2">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                <span>
                  <span className="font-semibold text-slate-900 dark:text-white">{selectedTask.pickupCity}:</span>{' '}
                  {selectedTask.pickupAddress}
                </span>
              </p>
              <p className="flex items-center gap-2 tabular-nums">
                <Clock className="h-4 w-4 shrink-0 text-slate-400" />
                {formatDateTime(selectedTask.startTime)} {t('driver.tasks.until')} {formatDateTime(selectedTask.endTime)}
              </p>
              {extractPickupMeta(selectedTask).cleanNotes && (
                <p className="border-t border-slate-200 pt-2 dark:border-slate-700">
                  <span className="text-slate-500">{t('driver.modal.notes')}:</span>{' '}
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
              className="w-full"
            >
              <Navigation className="h-4 w-4" /> {t('driver.tasks.openMaps')}
            </Button>
          </div>
        )}
      </Modal>
    </div>
  );
}

export default DriverDashboardPage;
