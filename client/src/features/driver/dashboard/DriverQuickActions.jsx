// Tiga ubin aksi cepat (GPS & tugas, Foto kondisi, Segarkan GPS) dan pesan hasil aksi.
// Data & handler berasal dari DriverDashboardPage (prop `vm`).
import { useTranslation } from 'react-i18next';
import { Camera, LocateFixed, RefreshCw } from 'lucide-react';
import { Button } from '../../../components/ui';
import { Notice } from './Notice';

export function DriverQuickActions({ vm }) {
  const { t } = useTranslation();
  const { alertMsg, gpsError, handleRefreshGpsSignal, isGpsActiveReady, isGpsGranted, mainTab, permissionStatus, setMainTab, validPhotosCount } = vm;
  return (
    <>
          {/* Baris 3 Ubin Aksi Cepat (mengikuti struktur 3 kotak [Create] [Calculate] [Receipts]) */}
          <div className="grid grid-cols-3 gap-2.5" role="group" aria-label={t('driver.nav.tasks')}>
            <button
              type="button"
              onClick={() => setMainTab('gps')}
              aria-pressed={mainTab === 'gps'}
              className={`flex min-h-[92px] flex-col items-center justify-center gap-2 rounded-2xl border p-2.5 text-center transition ${
                mainTab === 'gps'
                  ? 'border-brand-500/60 bg-brand-50 text-brand-900 dark:border-brand-500/50 dark:bg-brand-950/50 dark:text-brand-100'
                  : 'border-slate-200/80 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-200 dark:hover:bg-slate-800'
              }`}
            >
              <span className="relative grid h-10 w-10 place-items-center rounded-xl bg-slate-900 text-white dark:bg-slate-950">
                <LocateFixed className="h-5 w-5" />
                <span
                  className={`absolute -top-0.5 -right-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-white dark:ring-slate-900 ${
                    isGpsActiveReady ? 'bg-brand-500' : isGpsGranted ? 'bg-amber-500' : 'bg-slate-400'
                  }`}
                />
              </span>
              <span className="line-clamp-1 text-xs font-bold">{t('driver.tabs.gps')}</span>
            </button>

            <button
              type="button"
              onClick={() => setMainTab('photos')}
              aria-pressed={mainTab === 'photos'}
              className={`flex min-h-[92px] flex-col items-center justify-center gap-2 rounded-2xl border p-2.5 text-center transition ${
                mainTab === 'photos'
                  ? 'border-brand-500/60 bg-brand-50 text-brand-900 dark:border-brand-500/50 dark:bg-brand-950/50 dark:text-brand-100'
                  : 'border-slate-200/80 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-200 dark:hover:bg-slate-800'
              }`}
            >
              <span className="relative grid h-10 w-10 place-items-center rounded-xl bg-slate-900 text-white dark:bg-slate-950">
                <Camera className="h-5 w-5" />
                <span
                  className={`absolute -top-1 -right-2 rounded-full px-1.5 py-0.5 text-[10px] font-extrabold tabular-nums ${
                    validPhotosCount === 4
                      ? 'bg-brand-600 text-white'
                      : 'bg-slate-200 text-slate-800 dark:bg-slate-700 dark:text-slate-100'
                  }`}
                >
                  {validPhotosCount}/4
                </span>
              </span>
              <span className="line-clamp-1 text-xs font-bold">{t('driver.tabs.photos')}</span>
            </button>

            <button
              type="button"
              onClick={handleRefreshGpsSignal}
              className="flex min-h-[92px] flex-col items-center justify-center gap-2 rounded-2xl border border-slate-200/80 bg-slate-50 p-2.5 text-center text-slate-700 transition hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-slate-900 text-white dark:bg-slate-950">
                <RefreshCw className="h-5 w-5" />
              </span>
              <span className="line-clamp-1 text-xs font-bold">{t('driver.gps.refreshGps')}</span>
            </button>
          </div>

          {/* Pesan hasil aksi / izin GPS */}
          {(permissionStatus === 'denied' || gpsError || alertMsg) && (
            <Notice
              type={alertMsg?.type === 'success' && !gpsError && permissionStatus !== 'denied' ? 'success' : 'error'}
              action={
                permissionStatus === 'denied' && (
                  <Button size="sm" variant="secondary" onClick={handleRefreshGpsSignal}>
                    {t('driver.gps.retryPermission')}
                  </Button>
                )
              }
            >
              {alertMsg?.text || gpsError || t('driver.gps.deniedDefault')}
            </Notice>
          )}

    </>
  );
}
