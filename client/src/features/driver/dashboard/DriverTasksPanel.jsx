// Tab "GPS & tugas": ringkasan telemetri GPS dan daftar tugas.
// Data & handler berasal dari DriverDashboardPage (prop `vm`).
import { useTranslation } from 'react-i18next';
import { AlertTriangle, ArrowRight, Camera, Car, Check, LocateFixed, MapPin, Navigation, Phone, Play, RefreshCw } from 'lucide-react';
import { Badge, Button, EmptyState, Segmented, Spinner } from '../../../components/ui';
import { formatDateTime } from '../../../lib/format';
import { PHOTO_SLOTS, STATUS_TONE, extractPickupMeta, buildPickupMapsUrl } from './helpers';

export function DriverTasksPanel({ vm }) {
  const { t } = useTranslation();
  const { actionLoading, coords, fetchError, handleCompleteTask, handleCycleTaskFilter, handleManualRefresh, handleStartTask, isGpsGranted, isOnline, lastRefreshAt, lastUpdatedTime, loading, permissionStatus, setConditionOrderId, setMainTab, setSelectedTask, setTaskFilter, slotsByOrder, taskFilter, tasks, tasksSectionRef, timeFmt, validPhotosCount } = vm;
  return (
    <>
            <div className="space-y-5">
              {/* Ringkasan Telemetri GPS Kompak */}
              <div className="grid grid-cols-3 gap-2 rounded-2xl border border-slate-200/70 bg-slate-50/90 p-3 dark:border-slate-800 dark:bg-slate-800/50">
                <div className="col-span-2 min-w-0">
                  <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">{t('driver.gps.coords')}</p>
                  <p className="truncate text-sm font-bold text-slate-900 tabular-nums dark:text-white">
                    {coords ? `${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}` : t('driver.gps.notLocked')}
                  </p>
                  <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                    {isGpsGranted
                      ? `${t('driver.gps.refreshEvery')}${lastRefreshAt ? ` · ${t('driver.gps.lastRefresh', { time: timeFmt(lastRefreshAt) })}` : ''}`
                      : t('driver.gps.enableHint')}
                  </p>
                </div>
                <div className="border-l border-slate-200/80 pl-2.5 dark:border-slate-700/80">
                  <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">{t('driver.gps.lastUpdate')}</p>
                  <p className="text-sm font-bold text-slate-900 tabular-nums dark:text-white">{lastUpdatedTime}</p>
                  <p className="mt-0.5 text-[11px] font-semibold text-brand-700 tabular-nums dark:text-brand-400">
                    {coords?.accuracy != null ? `±${Math.round(coords.accuracy)} m` : t('driver.gps.off')}
                  </p>
                </div>
              </div>

              {/* Seksi 1: Daftar Tugas (mengikuti anatomi Active Shipments + View all) */}
              <section ref={tasksSectionRef} aria-label={t('driver.tasks.title')} className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-baseline gap-2">
                    <h2 className="text-base font-extrabold tracking-tight text-slate-900 dark:text-white">
                      {t('driver.tasks.title')}
                    </h2>
                    <span className="text-xs font-semibold text-slate-500 tabular-nums">
                      ({t('driver.tasks.count', { count: tasks.length })})
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleCycleTaskFilter}
                    className="inline-flex min-h-11 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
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

                {loading ? (
                  <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-800/40">
                    <Spinner />
                  </div>
                ) : fetchError ? (
                  <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-800/40">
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
                  </div>
                ) : tasks.length === 0 ? (
                  <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-800/40">
                    <EmptyState icon={Car} title={t('driver.tasks.emptyTitle')}>
                      {t('driver.tasks.emptyText')}
                    </EmptyState>
                  </div>
                ) : (
                  <div className="grid gap-3 sm:grid-cols-2">
                    {tasks.map((task) => {
                      const isActiveOrder = ['CONFIRMED', 'ONGOING'].includes(task.status);
                      const { hasPin } = extractPickupMeta(task);
                      const orderPhotoSlots = slotsByOrder[task.id] || {};
                      const taskPhotoCount = PHOTO_SLOTS.filter(
                        (s) => orderPhotoSlots[s.key]?.file && !orderPhotoSlots[s.key]?.isOverLimit
                      ).length;

                      return (
                        <article
                          key={task.id}
                          className="flex flex-col justify-between gap-3 rounded-2xl border border-slate-200/80 bg-slate-50/90 p-3.5 dark:border-slate-800 dark:bg-slate-800/60"
                        >
                          <div className="space-y-2.5">
                            {/* Baris atas kartu: dua lingkaran ikon bertumpuk + pill status */}
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center">
                                <span className="grid h-8 w-8 place-items-center rounded-full bg-slate-900 text-white ring-2 ring-white dark:bg-slate-950 dark:ring-slate-800">
                                  <MapPin className="h-3.5 w-3.5" />
                                </span>
                                <span className="-ml-2 grid h-8 w-8 place-items-center rounded-full bg-brand-700 text-white ring-2 ring-white dark:bg-brand-600 dark:ring-slate-800">
                                  <Car className="h-3.5 w-3.5" />
                                </span>
                                {hasPin && (
                                  <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-brand-100 px-2 py-0.5 text-[10px] font-bold text-brand-800 dark:bg-brand-950 dark:text-brand-200">
                                    <LocateFixed className="h-2.5 w-2.5" />
                                    {t('driver.tasks.pinAccurate')}
                                  </span>
                                )}
                              </div>
                              <Badge tone={STATUS_TONE[task.status] || 'slate'}>
                                {t(`status.${task.status}`, task.status)}
                              </Badge>
                            </div>

                            {/* Rute & Unit */}
                            <div>
                              <h3 className="flex items-center gap-1.5 truncate text-sm font-extrabold text-slate-900 dark:text-white">
                                <span className="truncate">{task.pickupCity || 'Palu'}</span>
                                <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                                <span className="truncate font-mono tabular-nums">
                                  {task.carUnit?.plateNumber || task.carType?.name || t('driver.tasks.unitFallback')}
                                </span>
                              </h3>
                              <p className="mt-0.5 truncate text-xs font-medium text-slate-600 dark:text-slate-300">
                                {task.carType?.name || t('driver.tasks.unitFallback')} · {task.pickupAddress || '-'}
                              </p>
                              <p className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                                #{task.orderCode} · {formatDateTime(task.startTime)}
                              </p>
                            </div>

                            {/* Info pelanggan */}
                            <div className="flex items-center justify-between gap-2 border-t border-slate-200/80 pt-2 text-xs dark:border-slate-700/70">
                              <span className="truncate font-semibold text-slate-700 dark:text-slate-200">
                                {task.customer?.name || '-'}
                              </span>
                              {task.customer?.phone ? (
                                <a
                                  href={`tel:${task.customer.phone}`}
                                  className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-lg px-2 font-semibold text-brand-700 tabular-nums hover:bg-brand-50 dark:text-brand-400 dark:hover:bg-brand-950/50"
                                >
                                  <Phone className="h-3.5 w-3.5" /> {task.customer.phone}
                                </a>
                              ) : (
                                <span className="text-slate-400">{t('driver.tasks.phoneNone')}</span>
                              )}
                            </div>
                          </div>

                          {/* Tombol aksi tugas */}
                          <div className="space-y-2">
                            <div className="grid grid-cols-2 gap-2">
                              <Button
                                as="a"
                                href={buildPickupMapsUrl(task)}
                                target="_blank"
                                rel="noreferrer"
                                variant="secondary"
                                size="sm"
                                className="min-h-11"
                              >
                                <Navigation className="h-4 w-4" /> {t('driver.tasks.openMaps')}
                              </Button>
                              {isActiveOrder ? (
                                <Button
                                  variant="soft"
                                  size="sm"
                                  className="min-h-11"
                                  onClick={() => {
                                    setConditionOrderId(task.id);
                                    setMainTab('photos');
                                  }}
                                >
                                  <Camera className="h-4 w-4" />
                                  <span className="tabular-nums">
                                    {taskPhotoCount > 0 ? taskPhotoCount : validPhotosCount}/4
                                  </span>
                                </Button>
                              ) : (
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  className="min-h-11"
                                  onClick={() => setSelectedTask(task)}
                                >
                                  {t('driver.tasks.detail')}
                                </Button>
                              )}
                            </div>

                            {task.status === 'CONFIRMED' && (
                              <Button
                                className="min-h-11 w-full"
                                disabled={actionLoading || !isOnline || permissionStatus === 'denied'}
                                onClick={() => handleStartTask(task)}
                              >
                                <Play className="h-4 w-4 fill-current" /> {t('driver.tasks.start')}
                              </Button>
                            )}
                            {task.status === 'ONGOING' && (
                              <Button
                                className="min-h-11 w-full"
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
                                className="flex min-h-9 w-full items-center justify-center rounded-lg text-xs font-semibold text-slate-500 transition hover:bg-slate-200/60 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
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
            </div>
    </>
  );
}
