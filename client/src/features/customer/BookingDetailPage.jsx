import { useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, Clock3, FileDown, CarFront, UserRound, MapPin, CreditCard, Navigation, LocateFixed, ExternalLink, Copy, Landmark, MessageCircle, QrCode, Info } from 'lucide-react';
import { api } from '../../lib/api';
import { formatDateTime, formatIDR } from '../../lib/format';
import { myBooking } from '../../lib/adapters';
import { useOrderUpdates } from '../../lib/useOrderUpdates';
import { CustomerDriverMap } from '../driver';
import { Button, CarImage, ErrorNote, ErrorState, Modal, OrderTimeline, Skeleton, StatusBadge, toast } from '../../components/ui';
import { downloadInvoice } from '../../lib/reviews';
import { ReviewSection } from './ReviewSection';
import { mapsLink } from '../../lib/maps';
import { waLink } from './palu';
import { useSite } from '../../lib/site';

const PAID_STATUSES = ['PAID', 'CONFIRMED', 'ONGOING', 'COMPLETED'];

/** Instruksi bayar manual: rekening tujuan + kirim bukti ke WhatsApp admin. Admin lalu mengonfirmasi di panel. */
function ManualPayment({ info = {}, booking }) {
  const { t } = useTranslation();
  const copy = async (text) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(t('detail.manualCopied'));
    } catch {
      /* clipboard diblokir: pelanggan bisa menyalin manual */
    }
  };
  const message = t('detail.manualProofMessage', { code: booking.code, amount: formatIDR(booking.totalPrice) });
  return (
    <div className="mt-4 space-y-3 border-t border-amber-200 pt-4 dark:border-amber-900">
      <p className="text-sm text-amber-900 dark:text-amber-100">{t('detail.manualText')}</p>
      {info.accountNumber && (
        <div className="rounded-xl bg-white p-3 dark:bg-slate-900">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-slate-500"><Landmark className="h-3.5 w-3.5" />{info.bankName || t('detail.manualBank')}</p>
          <div className="mt-1 flex items-center justify-between gap-2">
            <p className="text-lg font-extrabold tracking-wide text-slate-900 tabular-nums dark:text-white">{info.accountNumber}</p>
            <Button size="sm" variant="secondary" onClick={() => copy(info.accountNumber.replace(/\s/g, ''))}><Copy className="h-4 w-4" />{t('detail.manualCopy')}</Button>
          </div>
          {info.accountHolder && <p className="text-sm text-slate-600 dark:text-slate-300">{t('detail.manualHolder', { name: info.accountHolder })}</p>}
          <div className="mt-2 flex items-center justify-between gap-2 border-t border-slate-100 pt-2 dark:border-slate-800">
            <p className="text-sm text-slate-600 dark:text-slate-300">{t('detail.manualAmount')} <strong className="text-slate-900 dark:text-white">{formatIDR(booking.totalPrice)}</strong></p>
            <Button size="sm" variant="ghost" onClick={() => copy(String(booking.totalPrice))}><Copy className="h-4 w-4" />{t('detail.manualCopy')}</Button>
          </div>
        </div>
      )}
      {info.note && <p className="text-sm text-amber-900 dark:text-amber-100">{info.note}</p>}
      {info.whatsapp ? (
        <Button as="a" href={waLink(info.whatsapp, message)} target="_blank" rel="noreferrer" className="w-full !bg-[#25D366] !text-slate-950 hover:!bg-[#1ebe5b]">
          <MessageCircle className="h-4 w-4" /> {info.accountNumber ? t('detail.manualSendProof') : t('detail.manualContact')}
        </Button>
      ) : (
        !info.accountNumber && <p className="text-sm font-semibold text-amber-900 dark:text-amber-100">{t('detail.manualNoInfo')}</p>
      )}
    </div>
  );
}

/** Status pembayaran QRIS (Sumopod): link aktif, kembali dari halaman pembayaran, info sandbox. */
function SumopodPending({ booking, returnedFrom, sandbox }) {
  const { t } = useTranslation();
  const p = booking.payment;
  const linkActive = p?.provider === 'SUMOPOD' && p.status === 'PENDING' && p.redirectUrl;
  return (
    <div className="mt-4 space-y-2 border-t border-amber-200 pt-4 text-sm text-amber-900 dark:border-amber-900 dark:text-amber-100">
      {returnedFrom === 'selesai' && <p className="flex gap-2 font-semibold"><Info className="mt-0.5 h-4 w-4 shrink-0" />{t('detail.qrisReturned')}</p>}
      {returnedFrom === 'batal' && <p className="flex gap-2 font-semibold"><Info className="mt-0.5 h-4 w-4 shrink-0" />{t('detail.qrisCancelled')}</p>}
      <p>{linkActive ? t('detail.qrisActive') : t('detail.qrisHint')}</p>
      {linkActive && (
        <a href={p.redirectUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 font-semibold underline">
          <ExternalLink className="h-4 w-4" /> {t('detail.qrisOpen')}
        </a>
      )}
      {sandbox && <p className="text-xs opacity-80">{t('detail.qrisSandbox')}</p>}
    </div>
  );
}

function useCountdown(to) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!to) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [to]);
  if (!to) return null;
  const s = Math.max(0, Math.floor((new Date(to).getTime() - now) / 1000));
  const pad = (n) => String(n).padStart(2, '0');
  // Batas bayar mode manual bisa beberapa jam: tampilkan J:MM:SS bila ≥ 1 jam.
  if (s >= 3600) return `${Math.floor(s / 3600)}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
  return `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;
}

/** Muat Snap.js Midtrans sekali saja. */
function loadSnap(clientKey, isProduction) {
  if (window.snap) return Promise.resolve(window.snap);
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = isProduction ? 'https://app.midtrans.com/snap/snap.js' : 'https://app.sandbox.midtrans.com/snap/snap.js';
    s.dataset.clientKey = clientKey;
    s.onload = () => resolve(window.snap);
    s.onerror = reject;
    document.body.appendChild(s);
  });
}

export function BookingDetailPage() {
  const { id } = useParams();
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [simOpen, setSimOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['booking', id], queryFn: () => myBooking(id) });
  // Mode bayar: simulate (development), manual (transfer/tunai dikonfirmasi admin), midtrans.
  const payConfig = useQuery({ queryKey: ['payment-config'], queryFn: () => api('/payments/config').then((r) => r.data), staleTime: 5 * 60_000 });
  const isManual = payConfig.data?.mode === 'manual';
  const isSumopod = payConfig.data?.mode === 'sumopod';
  // Kembali dari halaman pembayaran Sumopod: ?bayar=selesai | batal
  const [searchParams] = useSearchParams();
  const returnedFrom = searchParams.get('bayar');
  // Tab untuk halaman pembayaran dibuka saat tombol ditekan (sebelum menunggu server) supaya tidak diblokir browser.
  const payTab = useRef(null);
  const b = data?.booking;
  const hasPin = b?.pickupLat != null && b?.pickupLng != null;
  const countdown = useCountdown(b?.status === 'PENDING_PAYMENT' ? b.expiresAt : null);
  // Update status realtime (Socket.IO Dev 3)
  useOrderUpdates(() => {
    refetch();
    qc.invalidateQueries({ queryKey: ['my-bookings'] });
  }, id);

  const pay = useMutation({
    mutationFn: () => api(`/payments/${id}/pay`, { method: 'POST' }),
    onSuccess: async ({ data: res }) => {
      if (res.mode === 'sumopod') {
        const tab = payTab.current;
        payTab.current = null;
        if (tab && !tab.closed) tab.location.href = res.paymentUrl;
        else window.location.href = res.paymentUrl;
        refetch();
        return;
      }
      if (res.mode === 'simulate') return setSimOpen(true);
      const snap = await loadSnap(res.clientKey, res.isProduction);
      snap.pay(res.token, { onSuccess: () => refetch(), onPending: () => refetch(), onClose: () => refetch() });
    },
  });
  const startPay = () => {
    if (isSumopod) {
      try {
        payTab.current = window.open('', '_blank');
      } catch {
        payTab.current = null;
      }
    }
    pay.mutate(undefined, {
      onError: () => {
        payTab.current?.close();
        payTab.current = null;
      },
    });
  };
  const simulate = useMutation({
    mutationFn: () => api(`/payments/${id}/simulate-success`, { method: 'POST' }),
    onSuccess: () => {
      setSimOpen(false);
      toast(t('detail.paidToast'));
      refetch();
    },
  });
  const cancel = useMutation({
    mutationFn: () => api(`/bookings/${id}/cancel`, { method: 'POST', body: {} }),
    onSuccess: () => {
      setCancelOpen(false);
      refetch();
    },
  });

  if (isLoading) return <DetailSkeleton />;
  if (!b) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-4">
        <ErrorState error={error || { status: 404 }} onRetry={() => refetch()} action={<Button as={Link} to="/pesanan" variant="secondary">{t('bookings.title')}</Button>} />
      </div>
    );
  }

  const qtyUnit = b.package === 'MONTHLY' ? 'month' : b.package === 'YEARLY' ? 'year' : 'day';
  // Sudah dibayar & mulai < 24 jam lagi: tidak bisa batal sendiri (aturan server), arahkan ke admin via WhatsApp.
  const lateCancel = ['PAID', 'CONFIRMED'].includes(b.status) && new Date(b.startAt).getTime() - Date.now() < CANCEL_LIMIT_MS;
  const canCancel = ['PENDING_PAYMENT', 'PAID', 'CONFIRMED'].includes(b.status) && !lateCancel;

  return (
    <div className="mx-auto max-w-3xl px-4 py-4 sm:py-6">
      <Link to="/pesanan" className="mb-3 flex items-center gap-1.5 text-sm font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-white">
        <ArrowLeft className="h-4 w-4" /> {t('bookings.title')}
      </Link>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-semibold text-slate-500">{t('detail.code')}</p>
          <h1 className="text-2xl font-extrabold tracking-wide text-slate-900 dark:text-white">{b.code}</h1>
        </div>
        <StatusBadge status={b.status} />
      </div>

      {b.status !== 'EXPIRED' && <InvoiceButton booking={b} paid={PAID_STATUSES.includes(b.status)} />}

      {/* Progres pesanan */}
      <OrderTimeline booking={b} className="mb-4" />

      {/* Pembayaran */}
      {b.status === 'PENDING_PAYMENT' && (
        <section className="mb-4 rounded-2xl border border-amber-300 bg-amber-50 p-4 dark:border-amber-800 dark:bg-amber-950/40">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-amber-900 dark:text-amber-200">{t('detail.payBefore')}</p>
              <p className="flex items-center gap-1.5 text-2xl font-extrabold text-amber-900 tabular-nums dark:text-amber-100"><Clock3 className="h-5 w-5" />{countdown}</p>
            </div>
            {!isManual && (
              <Button size="lg" onClick={startPay} loading={pay.isPending || payConfig.isPending}>
                {isSumopod ? <QrCode className="h-5 w-5" /> : <CreditCard className="h-5 w-5" />} {isSumopod ? t('detail.payQris') : t('detail.payNow')}
              </Button>
            )}
          </div>
          {isManual && <ManualPayment info={payConfig.data.manual} booking={b} />}
          {isSumopod && <SumopodPending booking={b} returnedFrom={returnedFrom} sandbox={payConfig.data?.sandbox} />}
          <ErrorNote className="mt-3" error={pay.error} />
        </section>
      )}
      {b.status === 'PAID' && <p className="card mb-4 p-4 text-sm text-slate-600 dark:text-slate-300">{t('detail.waitingAssign')}</p>}
      {b.status === 'CANCELLED' && (b.cancelReason || b.paidAt) && (
        <div className="card mb-4 space-y-1 p-4 text-sm text-slate-600 dark:text-slate-300">
          {b.cancelReason && <p><span className="font-semibold text-slate-900 dark:text-white">{t('detail.cancelReason')}</span> {b.cancelReason}</p>}
          {b.paidAt && <p>{t('detail.refundInfo')}</p>}
        </div>
      )}

      {/* Posisi driver */}
      {b.status === 'ONGOING' && b.service === 'WITH_DRIVER' && (
        <section className="card mb-4 overflow-hidden">
          <div className="flex items-center justify-between p-4 pb-3">
            <h2 className="flex items-center gap-2 font-bold text-slate-900 dark:text-white"><Navigation className="h-4 w-4 text-brand-600" />{t('detail.driverLocation')}</h2>
          </div>
          {/* Peta posisi driver dari modul Dev 3 */}
          <div className="px-4 pb-4"><CustomerDriverMap orderId={b.id} /></div>
        </section>
      )}

      <section className="card overflow-hidden">
        <div className="flex gap-3 p-4">
          <CarImage type={b.carType} className="h-20 w-28 shrink-0 rounded-xl" />
          <div>
            <p className="text-xs font-semibold text-slate-500">{t(`service.${b.service}`)} · {t(`package.${b.package}`)}</p>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">{b.carType.brand} {b.carType.name}</h2>
            {b.unit && <p className="text-sm font-semibold text-brand-700 dark:text-brand-400">{b.unit.plate} · {b.unit.color}</p>}
          </div>
        </div>
        <dl className="divide-y divide-slate-100 border-t border-slate-100 text-sm dark:divide-slate-800 dark:border-slate-800">
          <Row icon={Clock3} label={t('detail.schedule')}>{formatDateTime(b.startAt)} → {formatDateTime(b.endAt)}<br /><span className="text-slate-500">{t(`unit.${qtyUnit}`, { count: b.quantity })}</span></Row>
          <Row icon={MapPin} label={b.service === 'WITH_DRIVER' ? t('checkout.pickup') : t('checkout.delivery')}>
            {b.pickupAddress}, {b.city}
            <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
              {hasPin && <span className="flex items-center gap-1 font-semibold text-brand-700 dark:text-brand-400"><LocateFixed className="h-3.5 w-3.5" />{t('pickup.pinSaved')}</span>}
              <a href={mapsLink(b)} target="_blank" rel="noreferrer" className="flex items-center gap-1 font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-white"><ExternalLink className="h-3.5 w-3.5" />{t('pickup.openMaps')}</a>
            </span>
          </Row>
          {b.service === 'WITH_DRIVER' && <Row icon={UserRound} label={t('detail.driver')}>{b.driver ? `${b.driver.name} · ${b.driver.phone || ''}` : t('detail.notAssigned')}</Row>}
          {b.service === 'SELF_DRIVE' && <Row icon={CarFront} label={t('detail.unit')}>{b.unit ? b.unit.plate : t('detail.notAssigned')}</Row>}
          {b.notes && <Row label={t('checkout.notes')}>{b.notes}</Row>}
          {(b.serviceFee > 0 || b.deliveryFee > 0) && (
            <div className="space-y-1 p-4 text-sm">
              <div className="flex justify-between"><span className="text-slate-500">{t('detail.rent')}</span><span>{formatIDR(b.unitPrice * b.quantity)}</span></div>
              {b.serviceFee > 0 && <div className="flex justify-between"><span className="text-slate-500">{t('checkout.serviceFee')}</span><span>{formatIDR(b.serviceFee)}</span></div>}
              {b.deliveryFee > 0 && <div className="flex justify-between"><span className="text-slate-500">{t('checkout.deliveryFee')}</span><span>{formatIDR(b.deliveryFee)}</span></div>}
            </div>
          )}
          <div className="flex justify-between p-4 text-base font-extrabold text-slate-900 dark:text-white">
            <span>{t('checkout.total')}</span>
            <span>{formatIDR(b.totalPrice)}</span>
          </div>
        </dl>
      </section>

      {b.status === 'COMPLETED' && <ReviewSection booking={b} onSaved={refetch} />}

      {lateCancel && <LateCancelCard booking={b} />}

      {canCancel && (
        <Button variant="ghost" className="mt-4 w-full !text-red-600 dark:!text-red-400" onClick={() => setCancelOpen(true)}>
          {t('detail.cancel')}
        </Button>
      )}

      <Modal
        open={simOpen}
        onClose={() => setSimOpen(false)}
        title={t('detail.simTitle')}
        footer={
          <>
            <Button variant="secondary" className="flex-1" onClick={() => setSimOpen(false)}>{t('common.cancel')}</Button>
            <Button className="flex-1" loading={simulate.isPending} onClick={() => simulate.mutate()}>{t('detail.simPay', { amount: formatIDR(b.totalPrice) })}</Button>
          </>
        }
      >
        <p className="text-sm text-slate-600 dark:text-slate-300">{t('detail.simText')}</p>
        <ErrorNote className="mt-3" error={simulate.error} />
      </Modal>

      <Modal
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        title={t('detail.cancelTitle')}
        footer={
          <>
            <Button variant="secondary" className="flex-1" onClick={() => setCancelOpen(false)}>{t('common.back')}</Button>
            <Button variant="danger" className="flex-1" loading={cancel.isPending} onClick={() => cancel.mutate()}>{t('detail.cancelConfirm')}</Button>
          </>
        }
      >
        <p className="text-sm text-slate-600 dark:text-slate-300">{b.paidAt ? t('detail.cancelPaidText') : t('detail.cancelText')}</p>
        <ErrorNote className="mt-3" error={cancel.error} />
      </Modal>
    </div>
  );
}

const CANCEL_LIMIT_MS = 24 * 3600000;

/**
 * Pesanan sudah dibayar dan mulai kurang dari 24 jam lagi: pembatalan hanya lewat admin.
 * Tombol WhatsApp per admin (daftar dari server: ADMIN_WHATSAPP), pesan berisi kode pesanan.
 */
function LateCancelCard({ booking }) {
  const { t } = useTranslation();
  const site = useSite();
  const admins = site.admins?.length ? site.admins : site.whatsapp ? [{ name: 'Admin', whatsapp: site.whatsapp }] : [];
  const message = t('detail.lateCancelMessage', { code: booking.code, start: formatDateTime(booking.startAt) });
  return (
    <section className="mt-4 rounded-2xl border border-amber-300/80 bg-amber-50 p-4 dark:border-amber-800/60 dark:bg-amber-950/30">
      <h2 className="flex items-center gap-2 font-bold text-amber-950 dark:text-amber-100"><Clock3 className="h-4 w-4 shrink-0" />{t('detail.lateCancelTitle')}</h2>
      <p className="mt-1 text-sm text-amber-900 dark:text-amber-200">{t('detail.lateCancelText')}</p>
      <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        {admins.map((a) => (
          <Button key={a.whatsapp} as="a" href={waLink(a.whatsapp, message)} target="_blank" rel="noreferrer" className="flex-1 !bg-[#25D366] !text-slate-950 hover:!bg-[#1ebe5b]">
            <MessageCircle className="h-4 w-4" /> {admins.length > 1 ? t('detail.lateCancelChatName', { name: a.name }) : t('detail.lateCancelChat')}
          </Button>
        ))}
      </div>
      {admins.length === 0 && <p className="mt-2 text-sm font-semibold text-amber-900 dark:text-amber-100">{t('detail.lateCancelNoAdmin')}</p>}
    </section>
  );
}

/** Unduh invoice (+ perjanjian sewa bila sudah dibayar) sebagai PDF. */
function InvoiceButton({ booking: b, paid }) {
  const { t } = useTranslation();
  const dl = useMutation({ mutationFn: () => downloadInvoice(b.id, b.code), onSuccess: () => toast(t('invoice.downloaded')) });
  return (
    <div className="mb-4">
      <Button variant="soft" size="sm" className="w-full sm:w-auto" loading={dl.isPending} onClick={() => dl.mutate()}>
        {!dl.isPending && <FileDown className="h-4 w-4" />} {paid ? t('invoice.downloadFull') : t('invoice.download')}
      </Button>
      <ErrorNote className="mt-2" error={dl.error} onRetry={() => dl.mutate()} />
    </div>
  );
}

function DetailSkeleton() {
  const { t } = useTranslation();
  return (
    <div className="mx-auto max-w-3xl px-4 py-4 sm:py-6" role="status" aria-busy="true">
      <span className="sr-only">{t('common.loading')}</span>
      <Skeleton className="mb-4 h-4 w-24" />
      <div className="mb-4 flex items-end justify-between">
        <div className="space-y-2"><Skeleton className="h-3 w-20" /><Skeleton className="h-7 w-52" /></div>
        <Skeleton className="h-6 w-24 rounded-full" />
      </div>
      <div className="card mb-4 grid grid-cols-4 gap-2 p-5">
        {[0, 1, 2, 3].map((i) => <div key={i} className="flex flex-col items-center gap-2"><Skeleton className="h-10 w-10 rounded-full" /><Skeleton className="h-3 w-14" /></div>)}
      </div>
      <div className="card overflow-hidden">
        <div className="flex gap-3 p-4"><Skeleton className="h-20 w-28 rounded-xl" /><div className="flex-1 space-y-2"><Skeleton className="h-3 w-32" /><Skeleton className="h-5 w-40" /><Skeleton className="h-3 w-24" /></div></div>
        {[0, 1, 2].map((i) => <div key={i} className="flex gap-3 border-t border-slate-100 p-4 dark:border-slate-800"><Skeleton className="h-4 w-4" /><div className="flex-1 space-y-2"><Skeleton className="h-3 w-20" /><Skeleton className="h-4 w-3/4" /></div></div>)}
      </div>
    </div>
  );
}

function Row({ icon: Icon, label, children }) {
  return (
    <div className="flex gap-3 p-4">
      {Icon ? <Icon className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" /> : <span className="w-4" />}
      <div className="min-w-0 flex-1">
        <dt className="text-xs font-semibold text-slate-500">{label}</dt>
        <dd className="text-slate-900 dark:text-slate-100">{children}</dd>
      </div>
    </div>
  );
}
