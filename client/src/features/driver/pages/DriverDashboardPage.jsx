// Dashboard driver (logika Dev 3): GPS & Siap Jalan, daftar tugas, 4 foto kondisi mobil.
// Halaman ini hanya merangkai: data (useDriverDashboardData, TanStack Query), foto kondisi
// (useConditionPhotos), GPS (useDriverLiveLocation), dan bagian tampilan di folder ../dashboard.
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LogOut, WifiOff } from 'lucide-react';
import { completeDriverTaskApi, setDriverReadyApi, startDriverTaskApi } from '../api/driverApi';
import { useNetworkStatus } from '../hooks/useNetworkStatus';
import { useDriverLiveLocation } from '../hooks/useDriverLiveLocation';
import { useDriverDashboardData } from '../hooks/useDriverDashboardData';
import { useConditionPhotos } from '../hooks/useConditionPhotos';
import { useAuth } from '../../../lib/auth';
import { Button } from '../../../components/ui';
import { useDriverLogout } from '../DriverLayout';
import { sanitizeUiError } from '../dashboard/helpers';
import { Notice } from '../dashboard/Notice';
import { DriverTopCard } from '../dashboard/DriverTopCard';
import { DriverQuickActions } from '../dashboard/DriverQuickActions';
import { DriverTasksPanel } from '../dashboard/DriverTasksPanel';
import { ConditionPhotosPanel } from '../dashboard/ConditionPhotosPanel';
import { TaskDetailModal } from '../dashboard/TaskDetailModal';

export function DriverDashboardPage() {
  const { t, i18n } = useTranslation();
  const authUser = useAuth((s) => s.user);
  const logout = useDriverLogout();

  const [mainTab, setMainTab] = useState('gps');
  const [taskFilter, setTaskFilter] = useState('today');
  const [selectedTaskRaw, setSelectedTask] = useState(null);
  const [actionLoading, setActionLoading] = useState(false);
  const [alertMsg, setAlertMsg] = useState(null);
  const tasksSectionRef = useRef(null);

  const { isOnline, isChecking, verifyConnectionBeforeAction } = useNetworkStatus();
  const { profile, profilePhotoUrl, tasks, activeTasksPool, loading, fetching, error, refetch, setDriverProfile } =
    useDriverDashboardData(taskFilter);
  const photos = useConditionPhotos({ activeTasksPool, verifyConnectionBeforeAction });

  const fetchError = error ? sanitizeUiError(error.message, t('driver.msg.loadFail')) : '';
  const accountBlockedError = error?.status === 403 ? sanitizeUiError(error.message, t('driver.blocked.default')) : '';
  // Modal rincian selalu memakai data tugas terbaru.
  const selectedTask = selectedTaskRaw ? tasks.find((x) => x.id === selectedTaskRaw.id) || selectedTaskRaw : null;

  const ongoingOrder =
    activeTasksPool.find((x) => x.status === 'ONGOING') || tasks.find((x) => x.status === 'ONGOING') || null;

  const { permissionStatus, isGpsGranted, coords, gpsError, lastSentAt, lastRefreshAt, requestLocationPermission } =
    useDriverLiveLocation({
      activeOrderId: ongoingOrder?.id || null,
      isTaskOngoing: Boolean(ongoingOrder),
      intervalMs: 10000,
      shareLocation: Boolean(profile?.driverProfile?.isReady),
    });

  const timeFmt = (iso) => {
    if (!iso) return '--:--';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '--:--';
    return d.toLocaleTimeString(i18n.language === 'en' ? 'en-GB' : 'id-ID', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
  };
  const slotName = (key) => t(`driver.photos.slot.${key}.title`);

  const handleManualRefresh = async () => {
    setAlertMsg(null);
    await verifyConnectionBeforeAction();
    photos.reloadSavedPhotos();
    await refetch();
  };

  const handleToggleReady = async () => {
    setAlertMsg(null);
    const currentlyReady = Boolean(profile?.driverProfile?.isReady) && isGpsGranted;
    const nextReady = !currentlyReady;

    const online = await verifyConnectionBeforeAction();
    if (nextReady && !online) {
      setAlertMsg({ type: 'error', text: t('driver.msg.offlineReady') });
      return;
    }

    setActionLoading(true);
    try {
      let currentCoords = coords;
      if (nextReady) currentCoords = await requestLocationPermission();

      const res = await setDriverReadyApi({
        isReady: nextReady,
        gpsGranted: nextReady ? true : isGpsGranted,
        lat: currentCoords?.lat,
        lng: currentCoords?.lng,
      });

      setDriverProfile(res.data);
      setAlertMsg({ type: 'success', text: nextReady ? t('driver.msg.readyOn') : t('driver.msg.readyOff') });
    } catch (err) {
      setAlertMsg({ type: 'error', text: sanitizeUiError(err.message, t('driver.gpsError.failed')) });
    } finally {
      setActionLoading(false);
    }
  };

  const handleRefreshGpsSignal = async () => {
    setAlertMsg(null);
    try {
      await requestLocationPermission();
    } catch (err) {
      setAlertMsg({ type: 'error', text: sanitizeUiError(err.message, t('driver.gpsError.failed')) });
    }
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
      const res = await startDriverTaskApi(task.id, { gpsGranted: true, lat: currentCoords.lat, lng: currentCoords.lng });
      setAlertMsg({ type: 'success', text: t('driver.msg.started', { code: task.orderCode }) });
      setSelectedTask(null);
      await refetch();
      if (res?.data?.id) photos.setConditionOrderId(res.data.id);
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
      await refetch();
    } catch (err) {
      setAlertMsg({ type: 'error', text: sanitizeUiError(err.message, t('driver.msg.loadFail')) });
    } finally {
      setActionLoading(false);
    }
  };

  const displayProfile = profile || (authUser?.role === 'DRIVER' ? authUser : null);
  const isReady = Boolean(displayProfile?.driverProfile?.isReady);
  const isGpsActiveReady = isReady && isGpsGranted;
  const lastUpdatedTime = timeFmt(lastSentAt || coords?.timestamp);
  const featuredOrder = ongoingOrder || photos.activeConditionOrder || null;
  const photosReady = photos.validPhotosCount === 4 || Boolean(photos.currentSavedMeta?.uploaded);

  const gpsState = isGpsActiveReady ? 'active' : permissionStatus === 'denied' ? 'denied' : isGpsGranted ? 'standby' : 'off';

  const handleHeroQuickAction = () => {
    if (featuredOrder) {
      setSelectedTask(featuredOrder);
      return;
    }
    handleToggleReady();
  };

  const handleCycleTaskFilter = () => {
    const nextFilter = taskFilter === 'today' ? 'active' : taskFilter === 'active' ? 'history' : 'today';
    setTaskFilter(nextFilter);
    tasksSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  // Data & handler untuk komponen bagian dashboard (folder ../dashboard).
  const vm = {
    ...photos,
    actionLoading,
    activeTasksPool,
    alertMsg,
    coords,
    displayProfile,
    featuredOrder,
    fetchError,
    gpsError,
    gpsState,
    handleCompleteTask,
    handleCycleTaskFilter,
    handleHeroQuickAction,
    handleManualRefresh,
    handleRefreshGpsSignal,
    handleStartTask,
    handleToggleReady,
    isChecking,
    isGpsActiveReady,
    isGpsGranted,
    isOnline,
    lastRefreshAt,
    lastUpdatedTime,
    // Spinner tombol segarkan ikut berputar saat memuat ulang di latar belakang.
    loading: loading || (fetching && !tasks.length),
    mainTab,
    ongoingOrder,
    permissionStatus,
    photosReady,
    profilePhotoUrl,
    selectedTask,
    setMainTab,
    setSelectedTask,
    setTaskFilter,
    slotName,
    taskFilter,
    tasks,
    tasksSectionRef,
    timeFmt,
  };

  return (
    <div className="mx-auto max-w-md space-y-3.5 md:max-w-2xl">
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

      {/* SHELL UTAMA: Top Identity Bar + Hero Accent Card + Nested Sheet */}
      <div className="overflow-hidden rounded-[28px] border border-slate-200/90 bg-slate-900 p-2 shadow-sm dark:border-slate-800 dark:bg-slate-950">
        <DriverTopCard vm={vm} />

        {/* Main Sheet (lapis konten utama di bawah hero card) */}
        <div className="mt-2 space-y-5 rounded-[24px] bg-white p-4 text-slate-900 dark:bg-slate-900 dark:text-slate-100">
          <DriverQuickActions vm={vm} />
          {mainTab === 'gps' ? <DriverTasksPanel vm={vm} /> : <ConditionPhotosPanel vm={vm} />}
        </div>
      </div>

      <TaskDetailModal vm={vm} />
    </div>
  );
}

export default DriverDashboardPage;
