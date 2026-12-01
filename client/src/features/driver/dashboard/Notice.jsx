import { AlertTriangle, CheckCircle2 } from 'lucide-react';

/** Kotak pesan sukses / gagal. */
export function Notice({ type = 'error', children, action }) {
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
