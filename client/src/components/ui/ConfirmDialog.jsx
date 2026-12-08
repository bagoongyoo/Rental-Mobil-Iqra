// Pengganti window.confirm yang mengikuti tema website.
//   if (await askConfirm(t('admin.confirmCancel'), { tone: 'danger' })) ...
// Teks sampai tanda tanya pertama jadi judul, sisanya jadi penjelasan
// ("Hapus unit ini? Unit yang masih dipakai ..." → judul + isi). Pasang <ConfirmHost /> sekali di App.
import { useEffect, useRef } from 'react';
import { create } from 'zustand';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, HelpCircle } from 'lucide-react';
import { Button } from './Button';
import { usePresence } from './usePresence';

const useConfirm = create((set) => ({ req: null, set }));

/**
 * Tampilkan dialog konfirmasi bertema. Hasil: Promise<boolean> (true = setuju).
 * @param {string} message
 * @param {{ title?: string, confirmLabel?: string, cancelLabel?: string, tone?: 'danger' | 'primary' }} [opts]
 */
export function askConfirm(message, opts = {}) {
  return new Promise((resolve) => {
    const prev = useConfirm.getState().req;
    prev?.resolve(false); // dialog sebelumnya (jika ada) dianggap batal
    useConfirm.setState({ req: { message, ...opts, resolve, id: Math.random() } });
  });
}

function splitMessage(message, title) {
  if (title) return { heading: title, body: message };
  const i = message.indexOf('? ');
  return i > 0 ? { heading: message.slice(0, i + 1), body: message.slice(i + 2) } : { heading: message, body: '' };
}

export function ConfirmHost() {
  const { t } = useTranslation();
  const req = useConfirm((s) => s.req);
  const ref = useRef(null);
  const cancelRef = useRef(null);
  const okRef = useRef(null);
  const last = useRef(null);
  if (req) last.current = req;
  const shown = last.current;
  const { mounted, closing } = usePresence(!!req, 170);

  const answer = (ok) => {
    const r = useConfirm.getState().req;
    if (!r) return;
    useConfirm.setState({ req: null });
    r.resolve(ok);
  };

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (mounted && !el.open) {
      el.showModal();
      // Tindakan berbahaya: fokus awal di "Kembali" supaya Enter tidak langsung menjalankannya.
      (shown?.tone === 'danger' ? cancelRef : okRef).current?.focus();
    }
    if (!mounted && el.open) el.close();
  }, [mounted, shown]);

  if (!mounted || !shown) return null;
  const danger = shown.tone === 'danger';
  const { heading, body } = splitMessage(shown.message, shown.title);
  const Icon = danger ? AlertTriangle : HelpCircle;

  return (
    <dialog
      ref={ref}
      aria-labelledby="confirm-title"
      aria-describedby={body ? 'confirm-body' : undefined}
      onCancel={(e) => {
        e.preventDefault(); // Esc: tutup dengan animasi
        answer(false);
      }}
      onClick={(e) => e.target === ref.current && answer(false)}
      className={`confirm-dialog m-auto w-[min(92vw,26rem)] rounded-3xl bg-white p-0 text-slate-800 shadow-2xl shadow-slate-950/20 backdrop:bg-slate-950/50 backdrop:backdrop-blur-[2px] dark:bg-slate-900 dark:text-slate-200 ${closing ? 'confirm-out' : 'confirm-in'}`}
    >
      <div className="p-5 sm:p-6">
        <div className="flex gap-4">
          <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-2xl ${danger ? 'bg-red-50 text-red-600 dark:bg-red-950/50 dark:text-red-400' : 'bg-brand-50 text-brand-700 dark:bg-brand-900/40 dark:text-brand-300'}`}>
            <Icon className="h-5 w-5" aria-hidden />
          </span>
          <div className="min-w-0 pt-0.5">
            <h2 id="confirm-title" className="text-base font-bold text-slate-900 dark:text-white">{heading}</h2>
            {body && <p id="confirm-body" className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-400">{body}</p>}
          </div>
        </div>
        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button ref={cancelRef} variant="secondary" onClick={() => answer(false)}>{shown.cancelLabel || t('confirm.no')}</Button>
          <Button ref={okRef} variant={danger ? 'danger' : 'primary'} onClick={() => answer(true)}>{shown.confirmLabel || t('confirm.yes')}</Button>
        </div>
      </div>
    </dialog>
  );
}
