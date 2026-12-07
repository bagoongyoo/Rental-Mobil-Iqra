// Rating & ulasan pelanggan (Dev 2): form setelah pesanan selesai + daftar ulasan publik per tipe mobil.
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { MessageSquareQuote, PencilLine, Sparkles, Star, UserRound } from 'lucide-react';
import { Button, EmptyState, ErrorNote, ErrorState, Modal, Skeleton, Stars, StarInput, toast } from '../../components/ui';
import { carTypeReviews, submitReview } from '../../lib/reviews';
import { formatDate } from '../../lib/format';

const EDIT_DAYS = 30;

/** Kartu ulasan di halaman detail pesanan (hanya pesanan COMPLETED). */
export function ReviewSection({ booking: b, onSaved }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const existing = b.review || null;
  const withDriver = b.service === 'WITH_DRIVER' && b.driver;
  const finishedAt = Math.max(new Date(b.endAt).getTime(), new Date(b.updatedAt || b.endAt).getTime());
  const canEdit = !existing || Date.now() - finishedAt <= EDIT_DAYS * 86400000;
  const [editing, setEditing] = useState(!existing);
  const [carRating, setCarRating] = useState(existing?.carRating || 0);
  const [driverRating, setDriverRating] = useState(existing?.driverRating || 0);
  const [comment, setComment] = useState(existing?.comment || '');
  const [missing, setMissing] = useState('');

  const save = useMutation({
    mutationFn: () => submitReview({ orderId: b.id, carRating, driverRating: withDriver ? driverRating : null, comment: comment.trim() || null }),
    onSuccess: () => {
      toast(t('reviews.thanks'));
      setEditing(false);
      qc.invalidateQueries({ queryKey: ['review-summary'] });
      qc.invalidateQueries({ queryKey: ['car-reviews', b.carTypeId] });
      qc.invalidateQueries({ queryKey: ['my-bookings'] });
      qc.invalidateQueries({ queryKey: ['customer-dashboard'] });
      onSaved?.();
    },
  });

  const submit = (e) => {
    e.preventDefault();
    if (!carRating) return setMissing('car');
    if (withDriver && !driverRating) return setMissing('driver');
    setMissing('');
    save.mutate();
  };

  if (existing && !editing) {
    return (
      <section className="card anim-fade-up mt-4 p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 font-bold text-slate-900 dark:text-white"><MessageSquareQuote className="h-4 w-4 text-brand-600" />{t('reviews.yours')}</h2>
            <p className="text-xs text-slate-500">{formatDate(existing.updatedAt || existing.createdAt)}</p>
          </div>
          {canEdit && <Button size="sm" variant="ghost" onClick={() => setEditing(true)}><PencilLine className="h-4 w-4" />{t('common.edit')}</Button>}
        </div>
        <dl className="mt-3 space-y-1.5 text-sm">
          <div className="flex items-center justify-between gap-3"><dt className="text-slate-500">{t('reviews.car')}</dt><dd><Stars value={existing.carRating} /></dd></div>
          {existing.driverRating && <div className="flex items-center justify-between gap-3"><dt className="text-slate-500">{t('reviews.driver')}</dt><dd><Stars value={existing.driverRating} /></dd></div>}
        </dl>
        {existing.comment && <p className="mt-3 rounded-xl bg-slate-50 p-3 text-sm text-slate-700 italic dark:bg-slate-800/60 dark:text-slate-200">“{existing.comment}”</p>}
        {existing.isHidden && <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">{t('reviews.hiddenByAdmin')}</p>}
      </section>
    );
  }

  return (
    <form onSubmit={submit} className="card anim-fade-up mt-4 overflow-hidden" noValidate>
      <div className="flex items-center gap-3 bg-gradient-to-r from-sun-300/30 via-sun-300/10 to-transparent p-4 dark:from-sun-500/15">
        <span className="anim-float grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-sun-400 text-slate-900"><Sparkles className="h-5 w-5" /></span>
        <div>
          <h2 className="font-bold text-slate-900 dark:text-white">{existing ? t('reviews.editTitle') : t('reviews.formTitle')}</h2>
          <p className="text-sm text-slate-600 dark:text-slate-300">{t('reviews.formText')}</p>
        </div>
      </div>
      <div className="space-y-4 p-4">
        <div>
          <StarInput name={`car-${b.id}`} label={t('reviews.rateCar', { car: b.carType?.name })} value={carRating} onChange={(v) => { setCarRating(v); setMissing(''); }} />
          {missing === 'car' && <p className="guard-msg">{t('reviews.needCar')}</p>}
        </div>
        {withDriver && (
          <div>
            <StarInput name={`driver-${b.id}`} label={t('reviews.rateDriver', { name: b.driver.name })} value={driverRating} onChange={(v) => { setDriverRating(v); setMissing(''); }} />
            {missing === 'driver' && <p className="guard-msg">{t('reviews.needDriver')}</p>}
          </div>
        )}
        <label className="block">
          <span className="field-label">{t('reviews.comment')}</span>
          <textarea className="input" rows={3} maxLength={1000} value={comment} onChange={(e) => setComment(e.target.value)} placeholder={t('reviews.commentPh')} />
          <span className="mt-1 block text-right text-[11px] text-slate-400">{comment.length}/1000</span>
        </label>
        <ErrorNote error={save.error} />
        <div className="flex gap-2">
          {existing && <Button type="button" variant="secondary" className="flex-1" onClick={() => setEditing(false)}>{t('common.cancel')}</Button>}
          <Button type="submit" className="flex-1" loading={save.isPending}><Star className="h-4 w-4" />{existing ? t('reviews.update') : t('reviews.submit')}</Button>
        </div>
      </div>
    </form>
  );
}

/** Ringkasan rating + daftar ulasan satu tipe mobil (modal di halaman cari). */
export function CarReviewsModal({ carType, open, onClose }) {
  const { t } = useTranslation();
  const q = useQuery({ queryKey: ['car-reviews', carType?.id], queryFn: () => carTypeReviews(carType.id), enabled: Boolean(open && carType) });
  const d = q.data;
  return (
    <Modal open={open} onClose={onClose} title={t('reviews.modalTitle', { car: carType?.name || '' })}>
      {q.isLoading && (
        <div className="space-y-4" role="status" aria-busy="true">
          <div className="flex gap-4"><Skeleton className="h-16 w-20" /><div className="flex-1 space-y-2">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-2.5 w-full" />)}</div></div>
          {[1, 2].map((i) => <Skeleton key={i} className="h-20 w-full rounded-xl" />)}
        </div>
      )}
      <ErrorState error={q.error} onRetry={() => q.refetch()} className="py-6" />
      {d && d.count === 0 && <EmptyState icon={Star} title={t('reviews.emptyTitle')} className="py-6">{t('reviews.emptyText')}</EmptyState>}
      {d && d.count > 0 && (
        <div className="space-y-4">
          <div className="flex items-center gap-5">
            <div className="text-center">
              <p className="text-4xl font-extrabold text-slate-900 dark:text-white">{d.average.toLocaleString('id-ID', { minimumFractionDigits: 1 })}</p>
              <Stars value={d.average} size="h-3.5 w-3.5" />
              <p className="mt-0.5 text-xs text-slate-500">{t('reviews.count', { count: d.count })}</p>
            </div>
            <div className="flex-1 space-y-1">
              {[5, 4, 3, 2, 1].map((n) => (
                <div key={n} className="flex items-center gap-2 text-xs text-slate-500">
                  <span className="w-3 text-right">{n}</span>
                  <span className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    <span className="anim-grow-x block h-full origin-left rounded-full bg-sun-400" style={{ width: `${(d.distribution[n] / d.count) * 100}%` }} />
                  </span>
                  <span className="w-5 tabular-nums">{d.distribution[n]}</span>
                </div>
              ))}
            </div>
          </div>
          <ul className="stagger space-y-3">
            {d.reviews.map((r) => (
              <li key={r.id} className="rounded-xl border border-slate-100 p-3 dark:border-slate-800">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                    <span className="grid h-7 w-7 place-items-center rounded-full bg-brand-100 text-brand-800 dark:bg-brand-900 dark:text-brand-200"><UserRound className="h-4 w-4" /></span>
                    {r.customerName}
                  </span>
                  <Stars value={r.carRating} size="h-3.5 w-3.5" />
                </div>
                {r.comment && <p className="mt-2 text-sm text-slate-700 dark:text-slate-300">{r.comment}</p>}
                <p className="mt-1.5 text-[11px] text-slate-400">{formatDate(r.createdAt)}{r.serviceType ? ` · ${t(`service.${r.serviceType}`)}` : ''}</p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Modal>
  );
}

