// Kartu atas dashboard driver: identitas, status GPS / tugas unggulan, progres, tombol Siap Jalan.
// Data & handler berasal dari DriverDashboardPage (prop `vm`).
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { ArrowUpRight, Camera, Car, Check, ExternalLink, LocateFixed, Power, Radio, RefreshCw } from 'lucide-react';
import { formatDateTime } from '../../../lib/format';
import { getDriverInitials } from './helpers';

export function DriverTopCard({ vm }) {
  const { t } = useTranslation();
  const { actionLoading, coords, displayProfile, featuredOrder, gpsState, handleHeroQuickAction, handleManualRefresh, handleToggleReady, isChecking, isGpsActiveReady, isGpsGranted, isOnline, lastUpdatedTime, loading, ongoingOrder, photosReady, profilePhotoUrl, validPhotosCount } = vm;
  return (
    <>
        {/* 1. Top Identity Bar (mengikuti ritme [Tombol Bulat] [Badge Tengah] [Avatar Kanan]) */}
        <div className="flex items-center justify-between gap-2 px-2 pt-1.5 pb-3">
          <button
            type="button"
            onClick={handleManualRefresh}
            disabled={loading || isChecking}
            aria-label={t('driver.profile.refresh')}
            title={t('driver.profile.refresh')}
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-slate-700/80 bg-slate-800/80 text-slate-200 transition hover:border-slate-600 hover:bg-slate-800 disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${loading || isChecking ? 'animate-spin' : ''}`} />
          </button>

          <div className="min-w-0 flex-1 text-center">
            <div className="inline-flex max-w-full items-center gap-2 rounded-full bg-brand-700/90 px-3.5 py-1 text-xs font-extrabold tracking-tight text-white">
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${
                  isChecking ? 'animate-pulse bg-amber-300' : isOnline ? 'bg-brand-200' : 'bg-red-400'
                }`}
              />
              <span className="truncate">
                {loading && !displayProfile
                  ? '...'
                  : displayProfile?.name || t('driver.profile.fallbackName')}
              </span>
            </div>
            <p className="mt-1 truncate text-[11px] text-slate-400 tabular-nums">
              {isChecking
                ? t('driver.profile.checking')
                : isOnline
                  ? t('driver.profile.online')
                  : t('driver.profile.offline')}
              {' · '}
              {t('driver.profile.sim')}: {displayProfile?.driverProfile?.licenseNumber || t('driver.profile.simNone')}
            </p>
          </div>

          <Link
            to="/driver/daftar"
            aria-label={t('driver.nav.profile')}
            title={t('driver.nav.profile')}
            className="relative grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-full border border-brand-500/40 bg-brand-900/70 text-xs font-bold text-brand-100 transition hover:border-brand-400"
          >
            {profilePhotoUrl ? (
              <img src={profilePhotoUrl} alt={displayProfile?.name || ''} className="h-full w-full object-cover" />
            ) : (
              <span aria-hidden="true">{getDriverInitials(displayProfile?.name)}</span>
            )}
          </Link>
        </div>

        {/* 2. Hero Focal Card (struktur banner pengiriman aktif dengan warna brand hijau lama) */}
        <section
          aria-label={t('driver.gps.title')}
          className="rounded-[24px] border border-brand-600/40 bg-brand-700 p-5 text-white dark:border-brand-700/60 dark:bg-brand-800"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-brand-100/90">
                <span>
                  {featuredOrder
                    ? `${t(`status.${featuredOrder.status}`, featuredOrder.status)} · ${featuredOrder.carType?.name || t('driver.tasks.unitFallback')}`
                    : `${t('driver.gps.title')} · ${isOnline ? t('driver.gps.connected') : t('driver.gps.disconnected')}`}
                </span>
                {ongoingOrder && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-slate-950/40 px-2 py-0.5 text-[10px] font-bold tracking-wide text-brand-100 uppercase">
                    <Radio className="h-3 w-3 animate-pulse" /> LIVE
                  </span>
                )}
              </p>
              <h1 className="mt-1 truncate text-2xl font-extrabold tracking-tight text-white tabular-nums">
                {featuredOrder ? `#${featuredOrder.orderCode}` : t(`driver.gps.state.${gpsState}`)}
              </h1>
            </div>

            <button
              type="button"
              onClick={handleHeroQuickAction}
              disabled={!featuredOrder && actionLoading}
              aria-label={featuredOrder ? t('driver.tasks.detail') : isGpsActiveReady ? t('driver.gps.readyOff') : t('driver.gps.readyOn')}
              className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-white text-brand-900 shadow-sm transition hover:bg-brand-50 disabled:opacity-60"
            >
              <ArrowUpRight className="h-5 w-5" />
            </button>
          </div>

          {/* Baris jadwal / koordinat kiri-kanan */}
          <div className="mt-4 flex items-center justify-between gap-3 text-xs font-medium text-brand-100/90 tabular-nums">
            <span className="truncate">
              {featuredOrder
                ? formatDateTime(featuredOrder.startTime)
                : coords
                  ? `${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}`
                  : t('driver.gps.notLocked')}
            </span>
            <span className="shrink-0">
              {featuredOrder
                ? `${t('driver.tasks.until')} ${formatDateTime(featuredOrder.endTime)}`
                : `${coords?.accuracy != null ? `±${Math.round(coords.accuracy)} m · ` : ''}${lastUpdatedTime}`}
            </span>
          </div>

          {/* Track progres 4 titik + ikon kendaraan */}
          <div className="mt-3 flex items-center" role="list" aria-label={t('driver.gps.title')}>
            <span
              role="listitem"
              title={t('driver.tabs.gps')}
              className={`grid h-7 w-7 shrink-0 place-items-center rounded-full ${
                isGpsActiveReady
                  ? 'bg-slate-950 text-brand-200'
                  : 'border border-brand-300/50 bg-brand-900/50 text-brand-200'
              }`}
            >
              {isGpsActiveReady ? <Check className="h-3.5 w-3.5 stroke-[2.5]" /> : <LocateFixed className="h-3.5 w-3.5" />}
            </span>
            <span
              aria-hidden="true"
              className={`mx-1.5 flex-1 border-t-2 border-dashed ${
                isGpsActiveReady ? 'border-brand-100/80' : 'border-brand-300/35'
              }`}
            />
            <span
              role="listitem"
              title={t('driver.tabs.photos')}
              className={`grid h-7 w-7 shrink-0 place-items-center rounded-full ${
                photosReady
                  ? 'bg-slate-950 text-brand-200'
                  : 'border border-brand-300/50 bg-brand-900/50 text-brand-200'
              }`}
            >
              {photosReady ? <Check className="h-3.5 w-3.5 stroke-[2.5]" /> : <Camera className="h-3.5 w-3.5" />}
            </span>
            <span
              aria-hidden="true"
              className={`mx-1.5 flex-1 border-t-2 border-dashed ${
                ongoingOrder ? 'border-brand-100/80' : 'border-brand-300/35'
              }`}
            />
            <span
              role="listitem"
              title={t('driver.tasks.title')}
              className={`grid h-8 w-8 shrink-0 place-items-center rounded-full ${
                ongoingOrder
                  ? 'bg-white text-brand-900 shadow-sm'
                  : featuredOrder
                    ? 'bg-slate-950 text-brand-200 ring-2 ring-brand-200/40'
                    : 'border border-brand-300/50 bg-brand-900/50 text-brand-200'
              }`}
            >
              <Car className="h-4 w-4" />
            </span>
            <span aria-hidden="true" className="mx-1.5 flex-1 border-t-2 border-dashed border-brand-300/35" />
            <span
              role="listitem"
              className="grid h-7 w-7 shrink-0 place-items-center rounded-full border-2 border-brand-200/70 bg-brand-900/40"
            >
              <span
                className={`h-2.5 w-2.5 rounded-full ${
                  featuredOrder?.status === 'COMPLETED' ? 'bg-white' : 'bg-brand-200/70'
                }`}
              />
            </span>
          </div>

          <div className="mt-1.5 flex items-center justify-between text-[11px] font-medium text-brand-100/80 tabular-nums">
            <span>GPS</span>
            <span>{t('driver.tabs.photos')} ({validPhotosCount}/4)</span>
            <span>{ongoingOrder ? t('status.ONGOING') : t('driver.nav.tasks')}</span>
            <span>{t('status.COMPLETED')}</span>
          </div>

          {/* Aksi utama Siap Jalan di dalam kartu hero agar tetap 1-sentuh */}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleToggleReady}
              disabled={actionLoading}
              className={`inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl px-4 text-sm font-bold transition disabled:opacity-60 ${
                isGpsActiveReady
                  ? 'border border-white/20 bg-brand-950/55 text-white hover:bg-brand-950/75'
                  : 'bg-slate-950 text-white hover:bg-slate-900'
              }`}
            >
              <Power className="h-4 w-4" />
              {actionLoading
                ? t('driver.gps.processing')
                : isGpsActiveReady
                  ? t('driver.gps.readyOff')
                  : t('driver.gps.readyOn')}
            </button>

            {isGpsGranted && coords && (
              <a
                href={`https://www.openstreetmap.org/?mlat=${coords.lat}&mlon=${coords.lng}#map=16/${coords.lat}/${coords.lng}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-white/20 bg-brand-950/40 px-3.5 text-xs font-semibold text-white transition hover:bg-brand-950/65"
              >
                <ExternalLink className="h-4 w-4" />
                {t('driver.gps.openMap')}
              </a>
            )}
          </div>
        </section>
    </>
  );
}
