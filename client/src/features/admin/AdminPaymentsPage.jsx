// Pemantauan pembayaran (admin): ringkasan, daftar, detail + bukti pembayaran dari gateway (Sumopod QRIS),
// riwayat webhook/event, dan simulasi pembayaran khusus sandbox.
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  BadgeCheck,
  CheckCircle2,
  Clock3,
  CreditCard,
  ExternalLink,
  FlaskConical,
  QrCode,
  ReceiptText,
  Search,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { Badge, Button, EmptyState, ErrorNote, Modal, Spinner, errorText, toast, ListSkeleton, ErrorState, askConfirm } from '../../components/ui';
import { formatDateTime, formatIDR } from '../../lib/format';
import { useOrderUpdates } from '../../lib/useOrderUpdates';
import * as A from './adminApi';
import { Chips, PageHeader, StatTile } from './ui';

const STATUSES = ['', 'PENDING', 'PAID', 'EXPIRED', 'FAILED', 'REFUNDED'];
const TONE = { PENDING: 'amber', PAID: 'brand', EXPIRED: 'slate', FAILED: 'red', REFUNDED: 'blue' };

function PayStatus({ status }) {
  const { t } = useTranslation();
  return <Badge tone={TONE[status] || 'slate'}>{t(`admin.pay.status.${status}`, status)}</Badge>;
}

// Pembayaran lama (sebelum kolom provider ada) ditebak dari jenis pembayarannya.
const guessProvider = (pay) =>
  pay.provider ||
  (pay.paymentType === 'simulate' ? 'SIMULATE' : pay.paymentType?.startsWith('manual_') ? 'MANUAL' : pay.snapToken ? 'MIDTRANS' : null);
const providerLabel = (t, pay) => {
  const p = guessProvider(pay);
  return p ? t(`admin.pay.provider.${p}`, p) : t('admin.pay.provider.UNKNOWN');
};

export function AdminPaymentsPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const status = params.get('status') || '';
  const openId = params.get('open');
  const [q, setQ] = useState('');
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['admin', 'payments', status, q],
    queryFn: () => A.listPayments({ status, q }),
    refetchInterval: 30_000,
  });
  // Pembayaran masuk (webhook) langsung terlihat tanpa muat ulang.
  useOrderUpdates(() => qc.invalidateQueries({ queryKey: ['admin', 'payments'] }));

  const setParam = (k, v) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    setParams(next, { replace: true });
  };

  const summary = data?.summary || {};
  const gateway = data?.gateway || {};
  const payments = data?.payments || [];

  return (
    <div>
      <PageHeader
        title={t('admin.nav.payments')}
        subtitle={t('admin.pay.sub')}
        action={
          gateway.mode && (
            <Badge tone={gateway.sumopodSandbox ? 'amber' : 'brand'}>
              <QrCode className="mr-1 h-3.5 w-3.5" />
              {t(`admin.pay.mode.${gateway.mode}`, gateway.mode)}
              {gateway.sumopodSandbox ? ` · ${t('admin.pay.sandbox')}` : ''}
            </Badge>
          )
        }
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <StatTile icon={CheckCircle2} tone="brand" label={t('admin.pay.paidToday')} value={formatIDR(data?.paidToday?.amount || 0)} hint={t('admin.pay.paidTodayHint', { count: data?.paidToday?.count || 0, net: formatIDR(data?.paidToday?.net || 0) })} />
        <StatTile icon={Clock3} tone="amber" label={t('admin.pay.pending')} value={summary.PENDING?.count || 0} hint={formatIDR(summary.PENDING?.amount || 0)} />
        <StatTile icon={XCircle} tone="red" label={t('admin.pay.failedExpired')} value={(summary.EXPIRED?.count || 0) + (summary.FAILED?.count || 0)} />
      </div>

      <label className="relative mb-3 block">
        <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input className="input pl-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('admin.pay.search')} aria-label={t('admin.pay.search')} />
      </label>
      <div className="mb-4">
        <Chips
          value={status}
          onChange={(v) => setParam('status', v)}
          options={STATUSES.map((s) => ({ value: s, label: s ? t(`admin.pay.status.${s}`) : t('admin.all'), count: s === 'PENDING' ? summary.PENDING?.count || 0 : 0 }))}
        />
      </div>

      {isLoading ? (
        <ListSkeleton count={5} />
      ) : error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : payments.length === 0 ? (
        <div className="card"><EmptyState icon={CreditCard} title={t('admin.pay.empty')} /></div>
      ) : (
        <ul className="stagger space-y-2">
          {payments.map((p) => (
            <li key={p.id}>
              <button onClick={() => setParam('open', p.id)} className="card lift flex w-full items-start gap-3 p-3.5 text-left hover:border-brand-400">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                  {p.provider === 'SUMOPOD' ? <QrCode className="h-5 w-5" /> : <CreditCard className="h-5 w-5" />}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-slate-500">{p.order?.orderCode}</span>
                    <PayStatus status={p.status} />
                  </div>
                  <p className="mt-1 truncate font-semibold text-slate-900 dark:text-white">{p.order?.customer?.name}</p>
                  <p className="truncate text-xs text-slate-500">
                    {providerLabel(t, p)} · {formatDateTime(p.paidAt || p.updatedAt)}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-sm font-bold">{formatIDR(p.amount)}</p>
                  {p.fee != null && <p className="mt-1 text-xs text-slate-500">{t('admin.pay.feeShort', { fee: formatIDR(p.fee) })}</p>}
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}

      {openId && <PaymentDetail id={openId} sandbox={gateway.sumopodSandbox} onClose={() => setParam('open', '')} />}
    </div>
  );
}

function Row({ label, children }) {
  return (
    <div className="flex items-start justify-between gap-3 py-1.5">
      <dt className="text-slate-500">{label}</dt>
      <dd className="text-right font-semibold break-all text-slate-900 dark:text-white">{children}</dd>
    </div>
  );
}

function PaymentDetail({ id, sandbox, onClose }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [rawOpen, setRawOpen] = useState(null);
  const { data: p, isLoading, error, refetch } = useQuery({ queryKey: ['admin', 'payments', 'detail', String(id)], queryFn: () => A.getPayment(id) });
  useOrderUpdates(() => qc.invalidateQueries({ queryKey: ['admin', 'payments'] }));

  const simulate = useMutation({
    mutationFn: () => A.simulateSumopodPaid(p.orderId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin'] });
      toast(t('admin.pay.simulated'));
    },
    onError: (e) => toast(errorText(e, t), 'error'),
  });

  const proof = p?.proof || null;
  const canSimulate = sandbox && p?.provider === 'SUMOPOD' && p?.status === 'PENDING';

  return (
    <Modal open wide onClose={onClose} title={p ? `${t('admin.pay.detailTitle')} ${p.order?.orderCode}` : t('admin.pay.detailTitle')}>
      {isLoading ? (
        <Spinner />
      ) : error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : (
        <div className="space-y-4 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <PayStatus status={p.status} />
            <span className="text-slate-500">{providerLabel(t, p)}</span>
            {p.providerStatus && <span className="font-mono text-xs text-slate-500">({p.providerStatus})</span>}
          </div>

          <dl className="divide-y divide-slate-100 rounded-xl bg-slate-50 px-3 dark:divide-slate-800 dark:bg-slate-800/60">
            <Row label={t('admin.pay.customer')}>{p.order?.customer?.name}<br /><span className="font-normal text-slate-500">{p.order?.customer?.email}</span></Row>
            <Row label={t('admin.pay.amount')}>{formatIDR(p.amount)}</Row>
            {p.fee != null && <Row label={t('admin.pay.fee')}>{formatIDR(p.fee)}</Row>}
            {p.netAmount != null && <Row label={t('admin.pay.net')}>{formatIDR(p.netAmount)}</Row>}
            <Row label={t('admin.pay.created')}>{formatDateTime(p.createdAt)}</Row>
            {p.expiresAt && <Row label={t('admin.pay.expires')}>{formatDateTime(p.expiresAt)}</Row>}
            {p.paidAt && <Row label={t('admin.pay.paidAt')}>{formatDateTime(p.paidAt)}</Row>}
            {p.providerPaymentId && <Row label={t('admin.pay.providerId')}><span className="font-mono text-xs">{p.providerPaymentId}</span></Row>}
            <Row label={t('admin.pay.reference')}><span className="font-mono text-xs">{p.midtransOrderId}</span></Row>
          </dl>

          {/* Bukti pembayaran dari gateway / konfirmasi admin */}
          <section className={`rounded-2xl border p-4 ${p.status === 'PAID' ? 'border-brand-300 bg-brand-50 dark:border-brand-800 dark:bg-brand-950/30' : 'border-slate-200 dark:border-slate-700'}`}>
            <h3 className="flex items-center gap-2 font-bold text-slate-900 dark:text-white">
              <ReceiptText className="h-4 w-4" /> {t('admin.pay.proofTitle')}
            </h3>
            {proof ? (
              <dl className="mt-2">
                {proof.reference && <Row label={t('admin.pay.proofRef')}><span className="font-mono text-xs">{proof.reference}</span></Row>}
                {proof.payment_id && <Row label="payment_id"><span className="font-mono text-xs">{proof.payment_id}</span></Row>}
                {proof.event && <Row label={t('admin.pay.proofEvent')}>{proof.event}</Row>}
                {proof.amount != null && <Row label={t('admin.pay.amount')}>{formatIDR(proof.amount)}</Row>}
                {proof.paid_at && <Row label={t('admin.pay.paidAt')}>{formatDateTime(proof.paid_at)}</Row>}
                {proof.method && <Row label={t('admin.payMethodLabel')}>{t(`admin.payMethod.${proof.method}`, proof.method)}</Row>}
                {proof.reference === undefined && proof.confirmedBy && <Row label={t('admin.pay.confirmedBy')}>{proof.confirmedBy}</Row>}
                {proof.simulated && <p className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-amber-700 dark:text-amber-300"><FlaskConical className="h-3.5 w-3.5" />{t('admin.pay.simulatedNote')}</p>}
              </dl>
            ) : (
              <p className="mt-1 text-slate-500">{p.status === 'PENDING' ? t('admin.pay.proofPending') : t('admin.pay.proofNone')}</p>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              {p.redirectUrl && (
                <Button as="a" href={p.redirectUrl} target="_blank" rel="noreferrer" size="sm" variant="secondary">
                  <ExternalLink className="h-4 w-4" /> {t('admin.pay.openLink')}
                </Button>
              )}
              <Button as={Link} to={`/admin/pesanan?open=${p.orderId}`} size="sm" variant="ghost">{t('admin.pay.openOrder')}</Button>
            </div>
          </section>

          {canSimulate && (
            <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 dark:border-amber-800 dark:bg-amber-950/30">
              <p className="flex items-center gap-2 font-bold text-amber-900 dark:text-amber-100"><FlaskConical className="h-4 w-4" />{t('admin.pay.simulateTitle')}</p>
              <p className="mt-1 text-amber-900 dark:text-amber-100">{t('admin.pay.simulateText')}</p>
              <Button className="mt-3" size="sm" loading={simulate.isPending} onClick={() => askConfirm(t('admin.pay.simulateAsk')).then((ok) => ok && simulate.mutate())}>
                {t('admin.pay.simulateButton')}
              </Button>
            </div>
          )}

          {/* Riwayat event: link dibuat, webhook (sah / ditolak), lunas */}
          <section>
            <h3 className="mb-2 font-bold text-slate-900 dark:text-white">{t('admin.pay.eventsTitle')}</h3>
            {p.events?.length ? (
              <ol className="space-y-2">
                {p.events.map((e) => (
                  <li key={e.id} className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 font-semibold">
                        {e.verified ? <ShieldCheck className="h-4 w-4 text-brand-600" /> : <ShieldAlert className="h-4 w-4 text-red-600" />}
                        {e.event}
                      </span>
                      <span className="text-xs text-slate-500">{formatDateTime(e.createdAt)}</span>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      {e.provider}{e.status ? ` · ${e.status}` : ''} · {e.verified ? t('admin.pay.verified') : t('admin.pay.unverified')}
                    </p>
                    {e.payload && (
                      <>
                        <button type="button" onClick={() => setRawOpen(rawOpen === e.id ? null : e.id)} className="mt-1 text-xs font-semibold text-brand-700 dark:text-brand-400">
                          {rawOpen === e.id ? t('admin.pay.hideRaw') : t('admin.pay.showRaw')}
                        </button>
                        {rawOpen === e.id && (
                          <pre className="mt-2 max-h-64 overflow-auto rounded-lg bg-slate-900 p-3 text-[11px] leading-relaxed text-slate-100">{JSON.stringify(e.payload, null, 2)}</pre>
                        )}
                      </>
                    )}
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-slate-500">{t('admin.pay.noEvents')}</p>
            )}
          </section>

          {p.order?.cancelReason && (
            <p className="flex gap-2 rounded-xl bg-red-50 px-3 py-2 text-red-800 dark:bg-red-950/40 dark:text-red-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {p.order.cancelReason}
            </p>
          )}
          {p.status === 'PAID' && (
            <p className="flex items-center gap-2 text-xs text-slate-500"><BadgeCheck className="h-4 w-4 text-brand-600" />{t('admin.pay.financeNote')}</p>
          )}
        </div>
      )}
    </Modal>
  );
}
