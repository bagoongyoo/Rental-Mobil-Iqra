// Nilai rata-rata driver dari ulasan pelanggan (GET /api/reviews/driver/me).
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { MessageSquareQuote, Star } from 'lucide-react';
import { api } from '../../../lib/api';
import { Skeleton, Stars } from '../../../components/ui';

export function DriverRatingCard() {
  const { t } = useTranslation();
  const q = useQuery({ queryKey: ['driver-rating'], queryFn: () => api('/reviews/driver/me').then((r) => r.data), staleTime: 5 * 60_000 });

  if (q.isLoading) {
    return (
      <section className="flex items-center gap-3 rounded-3xl border border-[#EAE3D4] bg-white p-4 dark:border-white/[0.08] dark:bg-[#111A15]" aria-busy="true">
        <Skeleton className="h-12 w-12 rounded-2xl" />
        <div className="flex-1 space-y-2"><Skeleton className="h-4 w-28" /><Skeleton className="h-3 w-40" /></div>
      </section>
    );
  }
  if (!q.data) return null;
  const { average, count, latest = [] } = q.data;
  const quote = latest.find((r) => r.comment);

  return (
    <section className="anim-fade-up rounded-3xl border border-[#EAE3D4] bg-white p-4 dark:border-white/[0.08] dark:bg-[#111A15]" aria-label={t('driver.rating.title')}>
      <div className="flex items-center gap-3">
        <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-sun-300/40 text-amber-700 dark:bg-sun-500/15 dark:text-sun-300">
          <Star className="h-6 w-6 fill-current" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-bold tracking-wide text-[#676655] uppercase dark:text-[#A69A80]">{t('driver.rating.title')}</p>
          {count ? (
            <p className="flex flex-wrap items-center gap-x-2 text-[#13261D] dark:text-white">
              <span className="text-2xl font-extrabold tabular-nums">{average.toLocaleString('id-ID', { minimumFractionDigits: 1 })}</span>
              <Stars value={average} size="h-3.5 w-3.5" />
              <span className="text-xs text-[#777665] dark:text-[#988D73]">{t('reviews.count', { count })}</span>
            </p>
          ) : (
            <p className="text-sm text-[#676655] dark:text-[#A69A80]">{t('driver.rating.empty')}</p>
          )}
        </div>
      </div>
      {quote && (
        <p className="mt-3 flex gap-2 rounded-2xl bg-[#FDF8EA] p-3 text-sm text-[#2D4137] dark:bg-white/[0.04] dark:text-[#D9D2C0]">
          <MessageSquareQuote className="mt-0.5 h-4 w-4 shrink-0 text-[#216a4b] dark:text-[#86D5AE]" />
          <span>“{quote.comment}” <span className="text-xs text-[#777665]">— {quote.customerName}</span></span>
        </p>
      )}
    </section>
  );
}
