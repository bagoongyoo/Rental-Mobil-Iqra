// Progres pesanan bergaya timeline: Dipesan → Dibayar → Dijemput → Selesai.
// Status batal / kedaluwarsa / refund ditampilkan sebagai langkah merah di titik pesanan berhenti.
import { Check, CircleX, ClipboardList, CreditCard, Flag, KeyRound, Navigation, RotateCcw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatDateTime } from '../../lib/format';

const REACHED = { PENDING_PAYMENT: 0, WAITING_PAYMENT: 0, PAID: 1, CONFIRMED: 1, ONGOING: 2, COMPLETED: 3 };
const TERMINAL = ['CANCELLED', 'EXPIRED', 'REFUNDED'];

/** Langkah timeline untuk satu pesanan (bentuk booking dari lib/adapters). */
export function timelineSteps(b, t) {
  const selfDrive = b.service === 'SELF_DRIVE';
  const steps = [
    { key: 'booked', icon: ClipboardList, label: t('timeline.booked'), time: b.createdAt },
    { key: 'paid', icon: CreditCard, label: t('timeline.paid'), time: b.paidAt },
    { key: 'pickup', icon: selfDrive ? KeyRound : Navigation, label: selfDrive ? t('timeline.handover') : t('timeline.pickup'), time: b.startAt, planned: true },
    { key: 'done', icon: Flag, label: t('timeline.done'), time: b.endAt, planned: true },
  ];
  const terminal = TERMINAL.includes(b.status);
  const reached = terminal ? (b.paidAt ? 1 : 0) : REACHED[b.status] ?? 0;
  const out = steps.map((s, i) => ({
    ...s,
    state: i < reached || (i === reached && (b.status === 'COMPLETED' || terminal)) ? 'done' : i === reached ? 'current' : 'todo',
  }));
  if (terminal) {
    // Langkah setelah titik berhenti diganti satu langkah merah.
    out.splice(reached + 1, out.length, {
      key: 'stopped',
      icon: b.status === 'REFUNDED' ? RotateCcw : CircleX,
      label: t(`timeline.${b.status}`),
      time: null,
      state: 'failed',
    });
  }
  // Caption tambahan pada langkah berjalan.
  if (b.status === 'PENDING_PAYMENT') out[0].hint = t('timeline.hintPay');
  if (b.status === 'PAID') out[1].hint = t('timeline.hintAssign');
  if (b.status === 'CONFIRMED') out[1].hint = selfDrive ? t('timeline.hintReadySelf') : t('timeline.hintReadyDriver');
  if (b.status === 'ONGOING') out[2].hint = selfDrive ? t('timeline.hintOngoingSelf') : t('timeline.hintOngoingDriver');
  return { steps: out, reached, terminal };
}

const DOT = {
  done: 'bg-brand-600 text-white shadow-sm shadow-brand-900/20',
  current: 'bg-white text-brand-700 ring-2 ring-brand-600 dark:bg-slate-900 dark:text-brand-300',
  todo: 'bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500',
  failed: 'bg-red-600 text-white',
};

/** Timeline lengkap (halaman detail pesanan). */
export function OrderTimeline({ booking, className = '' }) {
  const { t } = useTranslation();
  const { steps, reached, terminal } = timelineSteps(booking, t);
  const last = steps.length - 1;
  // Garis progres: sampai langkah terakhir yang selesai / sedang berjalan.
  const progressTo = terminal ? last : reached;
  const pct = last ? (progressTo / last) * 100 : 0;
  const current = steps.find((s) => s.state === 'current' || (s.state === 'failed'));

  return (
    <section className={`card p-4 sm:p-5 ${className}`} aria-label={t('timeline.title')}>
      <div className="relative">
        {/* Garis dasar + garis progres beranimasi */}
        <div className="absolute top-[18px] h-1 rounded-full bg-slate-100 dark:bg-slate-800" style={{ left: `${50 / steps.length}%`, right: `${50 / steps.length}%` }} aria-hidden>
          <div className={`timeline-fill h-full rounded-full ${terminal ? 'bg-gradient-to-r from-brand-600 to-red-500' : 'bg-brand-600'}`} style={{ '--to': `${pct}%` }} />
        </div>
        <ol className="relative grid" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}>
          {steps.map((s, i) => (
            <li key={s.key} className="anim-fade-up flex flex-col items-center text-center" style={{ animationDelay: `${i * 70}ms` }} aria-current={s.state === 'current' ? 'step' : undefined}>
              <span className={`relative grid h-10 w-10 place-items-center rounded-full transition ${DOT[s.state]}`}>
                {s.state === 'current' && <span className="absolute inset-0 animate-ping-slow rounded-full bg-brand-500/30" aria-hidden />}
                {s.state === 'done' ? <Check className="h-5 w-5" /> : <s.icon className="relative h-[18px] w-[18px]" />}
              </span>
              <span className={`mt-2 text-xs leading-tight font-bold sm:text-sm ${s.state === 'todo' ? 'text-slate-400' : s.state === 'failed' ? 'text-red-600 dark:text-red-400' : 'text-slate-900 dark:text-white'}`}>
                {s.label}
              </span>
              {s.time && s.state !== 'failed' && (
                <span className="mt-0.5 hidden text-[11px] leading-tight text-slate-500 sm:block">
                  {s.state === 'todo' && s.planned ? `${t('timeline.planned')} ` : ''}
                  {formatDateTime(s.time)}
                </span>
              )}
              <span className="sr-only">{t(`timeline.state_${s.state}`)}</span>
            </li>
          ))}
        </ol>
      </div>
      {(current?.hint || terminal) && (
        <p className={`anim-fade-up mt-4 rounded-xl px-3 py-2 text-center text-sm ${terminal ? 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300' : 'bg-brand-50 text-brand-800 dark:bg-brand-950/50 dark:text-brand-200'}`}>
          {terminal ? t(`timeline.${booking.status}_text`) : current.hint}
        </p>
      )}
    </section>
  );
}

/** Versi ringkas untuk daftar: 4 segmen + label langkah sekarang. */
export function OrderProgress({ booking, className = '' }) {
  const { t } = useTranslation();
  const { steps, reached, terminal } = timelineSteps(booking, t);
  const label = terminal ? steps[steps.length - 1].label : steps[reached].label;
  return (
    <div className={className}>
      <div className="flex gap-1" aria-hidden>
        {[0, 1, 2, 3].map((i) => {
          const filled = i <= reached;
          const failed = terminal && i === reached + 1;
          return (
            <span key={i} className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
              <span
                className={`block h-full rounded-full ${failed ? 'bg-red-500' : 'bg-brand-600'} origin-left ${filled || failed ? 'anim-grow-x' : 'scale-x-0'}`}
                style={{ animationDelay: `${i * 90}ms` }}
              />
            </span>
          );
        })}
      </div>
      <p className={`mt-1 text-[11px] font-semibold ${terminal ? 'text-red-600 dark:text-red-400' : 'text-slate-500'}`}>
        {terminal ? label : `${t('timeline.step', { n: reached + 1, total: 4 })} · ${label}`}
      </p>
    </div>
  );
}
