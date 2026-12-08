// Rating & ulasan pelanggan (admin): ringkasan, nilai per driver, daftar ulasan, sembunyikan / tampilkan.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CarFront, Eye, EyeOff, MessageSquareQuote, Search, Star, UserRound } from 'lucide-react';
import { Badge, Button, EmptyState, ErrorState, ListSkeleton, Stars, errorText, toast, askConfirm } from '../../components/ui';
import { formatDateTime } from '../../lib/format';
import * as A from './adminApi';
import { Chips, PageHeader, StatTile } from './ui';

const fmt = (n) => (n == null ? '–' : n.toLocaleString('id-ID', { minimumFractionDigits: 1, maximumFractionDigits: 1 }));

export function AdminReviewsPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [rating, setRating] = useState('');
  const [hidden, setHidden] = useState('');
  const [q, setQ] = useState('');
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['admin', 'reviews', rating, hidden, q],
    queryFn: () => A.listReviews({ rating, hidden, q }),
  });
  const toggle = useMutation({
    mutationFn: ({ id, isHidden }) => A.setReviewHidden(id, isHidden),
    onSuccess: (_r, v) => {
      toast(v.isHidden ? t('admin.reviews.hiddenToast') : t('admin.reviews.shownToast'));
      qc.invalidateQueries({ queryKey: ['admin', 'reviews'] });
      qc.invalidateQueries({ queryKey: ['review-summary'] });
    },
    onError: (e) => toast(errorText(e, t), 'error'),
  });

  const s = data?.summary;
  return (
    <div>
      <PageHeader title={t('admin.nav.reviews')} subtitle={t('admin.menu.reviewsSub')} />

      <div className="stagger mb-4 grid grid-cols-3 gap-2 sm:gap-3">
        <StatTile icon={MessageSquareQuote} label={t('admin.reviews.total')} value={s ? s.count : '–'} />
        <StatTile icon={CarFront} label={t('admin.reviews.carAvg')} value={s ? `${fmt(s.carAverage)} ★` : '–'} tone="amber" />
        <StatTile icon={UserRound} label={t('admin.reviews.driverAvg')} value={s ? `${fmt(s.driverAverage)} ★` : '–'} tone="brand" />
      </div>

      {s?.drivers?.length > 0 && (
        <section className="card anim-fade-up mb-4 p-4">
          <h2 className="mb-3 font-bold text-slate-900 dark:text-white">{t('admin.reviews.byDriver')}</h2>
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {s.drivers.map((d) => (
              <li key={d.driverId} className="flex items-center justify-between gap-3 py-2 text-sm">
                <span className="font-semibold text-slate-900 dark:text-white">{d.name}</span>
                <span className="flex items-center gap-2"><Stars value={d.average} size="h-3.5 w-3.5" /><span className="font-bold tabular-nums">{fmt(d.average)}</span><span className="text-xs text-slate-400">({d.count})</span></span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center">
        <label className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input className="input pl-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('admin.reviews.search')} aria-label={t('admin.reviews.search')} />
        </label>
        <Chips
          value={hidden}
          onChange={setHidden}
          options={[{ value: '', label: t('admin.reviews.all') }, { value: 'false', label: t('admin.reviews.visible') }, { value: 'true', label: t('admin.reviews.hidden') }]}
        />
      </div>
      <div className="mb-4">
        <Chips value={rating} onChange={setRating} options={[{ value: '', label: t('admin.reviews.allStars') }, ...[5, 4, 3, 2, 1].map((n) => ({ value: String(n), label: `${n} ★` }))]} />
      </div>

      {isLoading && <ListSkeleton count={4} />}
      {!data && <ErrorState error={error} onRetry={() => refetch()} />}
      {data && data.reviews.length === 0 && (
        <div className="card"><EmptyState icon={Star} title={t('admin.reviews.empty')}>{t('admin.reviews.emptyText')}</EmptyState></div>
      )}
      <ul className="stagger space-y-3">
        {data?.reviews.map((r) => (
          <li key={r.id} className={`card p-4 transition ${r.isHidden ? 'opacity-60' : ''}`}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-bold text-slate-900 dark:text-white">{r.carType?.name} <span className="font-mono text-xs font-normal text-slate-400">{r.order?.orderCode}</span></p>
                <p className="text-xs text-slate-500">{r.customer?.name} · {r.customer?.email} · {formatDateTime(r.createdAt)}</p>
              </div>
              <div className="flex items-center gap-2">
                {r.isHidden && <Badge tone="slate">{t('admin.reviews.hidden')}</Badge>}
                <Button
                  size="sm"
                  variant="ghost"
                  loading={toggle.isPending && toggle.variables?.id === r.id}
                  onClick={() => (r.isHidden ? Promise.resolve(true) : askConfirm(t('admin.reviews.confirmHide'), { tone: 'danger' })).then((ok) => ok && toggle.mutate({ id: r.id, isHidden: !r.isHidden }))}
                >
                  {r.isHidden ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />} {r.isHidden ? t('admin.reviews.show') : t('admin.reviews.hide')}
                </Button>
              </div>
            </div>
            <dl className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm">
              <div className="flex items-center gap-2"><dt className="text-slate-500">{t('reviews.car')}</dt><dd><Stars value={r.carRating} size="h-3.5 w-3.5" /></dd></div>
              {r.driverRating && <div className="flex items-center gap-2"><dt className="text-slate-500">{t('reviews.driver')} {r.driver ? `(${r.driver.name})` : ''}</dt><dd><Stars value={r.driverRating} size="h-3.5 w-3.5" /></dd></div>}
            </dl>
            {r.comment && <p className="mt-2 rounded-xl bg-slate-50 p-3 text-sm text-slate-700 dark:bg-slate-800/60 dark:text-slate-200">{r.comment}</p>}
          </li>
        ))}
      </ul>
    </div>
  );
}
