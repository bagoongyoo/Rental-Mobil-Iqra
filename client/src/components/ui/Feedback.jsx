import { AlertCircle, CloudOff, Inbox, Loader2, Lock, RefreshCw, SearchX, ServerCrash, Timer } from 'lucide-react';
import { useTranslation } from 'react-i18next';

export function Spinner({ className = '' }) {
  return (
    <div className={`flex justify-center py-12 ${className}`} role="status">
      <Loader2 className="h-6 w-6 animate-spin text-brand-600" />
    </div>
  );
}

// ---------- Skeleton loading ----------
// Kerangka abu-abu berkilau seukuran konten asli, supaya halaman tidak "melompat" saat data datang.

/** Satu blok skeleton. Atur ukuran lewat className (h-4 w-32, aspect-[16/9], rounded-full, ...). */
export function Skeleton({ className = '' }) {
  return <span aria-hidden className={`skeleton block rounded-lg ${className}`} />;
}

/** Beberapa baris teks skeleton; baris terakhir lebih pendek. */
export function SkeletonText({ lines = 2, className = '' }) {
  return (
    <span aria-hidden className={`block space-y-2 ${className}`}>
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} className={`h-3 ${i === lines - 1 && lines > 1 ? 'w-2/3' : 'w-full'}`} />
      ))}
    </span>
  );
}

/** Pembungkus area yang sedang dimuat: diumumkan ke pembaca layar sekali saja. */
export function LoadingArea({ children, label, className = '' }) {
  const { t } = useTranslation();
  return (
    <div role="status" aria-live="polite" aria-busy="true" className={className}>
      <span className="sr-only">{label || t('common.loading')}</span>
      {children}
    </div>
  );
}

/** Kartu daftar (gambar kecil + 2 baris teks), dipakai daftar pesanan dll. */
export function ListSkeleton({ count = 3, className = '' }) {
  return (
    <LoadingArea className={`space-y-3 ${className}`}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="card flex items-center gap-3 p-3">
          <Skeleton className="h-16 w-24 shrink-0 rounded-xl" />
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className="h-4 w-24 rounded-full" />
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-3 w-2/3" />
          </div>
        </div>
      ))}
    </LoadingArea>
  );
}

/** Kartu mobil (foto 16:9 + judul + harga). */
export function CarCardSkeleton({ count = 3, className = '' }) {
  return (
    <LoadingArea className={className}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="card overflow-hidden">
          <Skeleton className="aspect-[16/9] rounded-none" />
          <div className="space-y-2.5 p-4">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-5 w-2/3" />
            <Skeleton className="h-3 w-full" />
            <div className="flex items-end justify-between pt-3">
              <Skeleton className="h-6 w-28" />
              <Skeleton className="h-10 w-20 rounded-xl" />
            </div>
          </div>
        </div>
      ))}
    </LoadingArea>
  );
}

// ---------- Tampilan kosong ----------

export function EmptyState({ icon: Icon = Inbox, title, children, action, className = '' }) {
  return (
    <div className={`flex flex-col items-center px-6 py-12 text-center ${className}`}>
      {/* Ikon muncul membesar, lalu judul, keterangan, dan tombol menyusul berurutan */}
      <div className="anim-empty-icon relative mb-4">
        <span className="absolute inset-0 animate-ping-slow rounded-3xl bg-brand-200/50 dark:bg-brand-800/30" aria-hidden />
        <div className="anim-float relative grid h-16 w-16 place-items-center rounded-3xl bg-gradient-to-br from-brand-50 to-brand-100 text-brand-700 ring-1 ring-brand-200/70 dark:from-brand-950 dark:to-brand-900 dark:text-brand-300 dark:ring-brand-800">
          <Icon className="h-7 w-7" />
        </div>
      </div>
      <p className="anim-fade-up text-base font-bold text-slate-900 dark:text-slate-100" style={{ animationDelay: '90ms' }}>{title}</p>
      {children && <p className="anim-fade-up mt-1 max-w-sm text-sm leading-relaxed text-slate-500" style={{ animationDelay: '150ms' }}>{children}</p>}
      {action && <div className="anim-fade-up mt-5" style={{ animationDelay: '210ms' }}>{action}</div>}
    </div>
  );
}

// ---------- Pesan error yang jelas ----------

/** Error API → { kind, title, text } yang bisa dipahami orang awam (tanpa kode teknis). */
export function describeError(error, t) {
  if (!error) return null;
  const status = error.status;
  const server = error.message && error.message !== 'network' && !/^(Internal Server Error|Bad Gateway|Service Unavailable|Gateway Timeout|Failed to fetch)$/i.test(error.message) ? error.message : '';
  if (error.message === 'network' || status === 0) return { kind: 'offline', title: t('errors.offlineTitle'), text: t('common.networkError') };
  if (status === 401) return { kind: 'auth', title: t('errors.authTitle'), text: server || t('errors.authText') };
  if (status === 403) return { kind: 'auth', title: t('errors.forbiddenTitle'), text: server || t('errors.forbiddenText') };
  if (status === 404) return { kind: 'notfound', title: t('errors.notFoundTitle'), text: server || t('errors.notFoundText') };
  if (status === 429) return { kind: 'busy', title: t('errors.tooManyTitle'), text: server || t('errors.tooManyText') };
  if (status >= 500) return { kind: 'server', title: t('errors.serverTitle'), text: t('errors.serverText') };
  return { kind: 'generic', title: t('errors.genericTitle'), text: server || t('errors.genericText') };
}

const ERROR_ICON = { offline: CloudOff, auth: Lock, notfound: SearchX, busy: Timer, server: ServerCrash, generic: AlertCircle };

/** Pesan error dari API (baris kecil di dalam form / kartu). `onRetry` menampilkan tombol coba lagi. */
export function ErrorNote({ error, className = '', onRetry }) {
  const { t } = useTranslation();
  if (!error) return null;
  const info = describeError(error, t);
  const showTitle = info.kind !== 'generic' && info.kind !== 'notfound' && info.kind !== 'auth';
  return (
    <div className={`anim-shake-in flex items-start gap-2 rounded-xl bg-red-50 px-3 py-2.5 text-sm text-red-700 ring-1 ring-red-200/70 dark:bg-red-950/50 dark:text-red-300 dark:ring-red-900/60 ${className}`} role="alert">
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
      <span className="min-w-0 flex-1">
        {showTitle && <strong className="block font-semibold">{info.title}</strong>}
        {info.text}
      </span>
      {onRetry && (
        <button type="button" onClick={onRetry} className="-my-1 inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold hover:bg-red-100 dark:hover:bg-red-900/50">
          <RefreshCw className="h-3.5 w-3.5" /> {t('errors.retry')}
        </button>
      )}
    </div>
  );
}

/** Error satu halaman/area penuh: ikon, judul, penjelasan, dan tombol coba lagi. */
export function ErrorState({ error, onRetry, action, className = '' }) {
  const { t } = useTranslation();
  if (!error) return null;
  const info = describeError(error, t);
  const Icon = ERROR_ICON[info.kind] || AlertCircle;
  return (
    <div role="alert" className={`anim-fade-up flex flex-col items-center px-6 py-12 text-center ${className}`}>
      <div className="mb-4 grid h-16 w-16 place-items-center rounded-3xl bg-red-50 text-red-600 ring-1 ring-red-200 dark:bg-red-950/60 dark:text-red-300 dark:ring-red-900">
        <Icon className="h-7 w-7" />
      </div>
      <p className="text-base font-bold text-slate-900 dark:text-slate-100">{info.title}</p>
      <p className="mt-1 max-w-sm text-sm leading-relaxed text-slate-500">{info.text}</p>
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        {onRetry && (
          <button type="button" onClick={onRetry} className="inline-flex h-10 items-center gap-2 rounded-xl bg-brand-700 px-4 text-sm font-semibold text-white transition hover:bg-brand-800 active:scale-[0.97] dark:bg-brand-600">
            <RefreshCw className="h-4 w-4" /> {t('errors.retry')}
          </button>
        )}
        {action}
      </div>
    </div>
  );
}

export const errorText = (error, t) => describeError(error, t)?.text;
