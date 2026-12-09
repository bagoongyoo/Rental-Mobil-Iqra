// Verifikasi absen driver (Dev 3):
// Tampilan daftar baris ringkas (seragam dengan halaman Pesanan) agar tidak berupa kotak-kotak foto besar.
// Klik satu baris untuk membuka modal periksa (perbandingan foto profil, foto serah terima 4:3 utuh tanpa
// memotong watermark, strip foto kondisi mobil + odometer, info GPS, serta navigasi ← / → antar antrian).
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  CarFront,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Gauge,
  MapPin,
  ScanFace,
  UserRound,
} from 'lucide-react';
import {
  Badge,
  Button,
  EmptyState,
  Field,
  ListSkeleton,
  Modal,
  Segmented,
  Select,
  ErrorState,
  errorText,
  toast,
} from '../../components/ui';
import { formatDateTime, timeAgo } from '../../lib/format';
import { connectSocket } from '../../lib/socket';
import { useAuth } from '../../lib/auth';
import * as A from './adminApi';
import { Chips, PageHeader, PrivateImage } from './ui';

const STATUS_TONE = { PENDING: 'amber', APPROVED: 'brand', REJECTED: 'red' };
const TYPE_TONE = { CHECK_IN: 'blue', PICKUP: 'violet', CHECK_OUT: 'slate' };
const TYPES = ['CHECK_IN', 'PICKUP', 'CHECK_OUT'];

function getAttendanceMeta(a, t) {
  const isSelfDrive = a.order?.serviceType === 'SELF_DRIVE';
  const isHandover = isSelfDrive && a.type === 'PICKUP';
  const typeLabel = isSelfDrive
    ? t(`admin.attendance.selfDriveType.${a.type}`, t(`admin.attendance.type.${a.type}`))
    : t(`admin.attendance.withDriverType.${a.type}`, t(`admin.attendance.type.${a.type}`));
  const target =
    a.type === 'PICKUP'
      ? isSelfDrive
        ? t('admin.attendance.targetHandover')
        : t('admin.attendance.targetPickup')
      : t('admin.attendance.targetPool');
  const photoCaption = isHandover
    ? t('admin.attendance.handoverPhoto')
    : t('admin.attendance.attendancePhoto');
  return { isSelfDrive, isHandover, typeLabel, target, photoCaption };
}

/** Thumbnail privat kecil di baris daftar (tanpa <a> agar tidak bersarang di dalam <button>). */
function RowThumb({ load, cacheKey, alt, className = 'h-12 w-12 rounded-xl' }) {
  const [src, setSrc] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let url;
    let alive = true;
    setSrc(null);
    setFailed(false);
    load()
      .then((blob) => {
        if (!alive) return;
        url = URL.createObjectURL(blob);
        setSrc(url);
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cacheKey]);

  return (
    <span className={`relative grid shrink-0 place-items-center overflow-hidden border border-slate-200 bg-slate-100 dark:border-slate-700 dark:bg-slate-800 ${className}`}>
      {src ? (
        <img src={src} alt={alt} className="h-full w-full object-cover" />
      ) : (
        <ScanFace className={`h-4 w-4 ${failed ? 'text-slate-400' : 'animate-pulse text-slate-400'}`} />
      )}
    </span>
  );
}

export function AdminAttendancePage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const token = useAuth((s) => s.token);
  const [params, setParams] = useSearchParams();
  const [openId, setOpenId] = useState(null);

  const status = ['PENDING', 'APPROVED', 'REJECTED'].includes(params.get('status')) ? params.get('status') : 'PENDING';
  const type = TYPES.includes(params.get('type')) ? params.get('type') : '';
  const driverId = /^\d+$/.test(params.get('driverId') || '') ? params.get('driverId') : '';
  const query = { status, type: type || undefined, driverId: driverId || undefined };

  const { data = [], isLoading, error, refetch } = useQuery({
    queryKey: ['admin', 'attendance', query],
    queryFn: () => A.listAttendance(query),
    refetchInterval: 60_000,
  });
  const { data: driversList = [] } = useQuery({
    queryKey: ['admin', 'drivers'],
    queryFn: A.listDrivers,
    staleTime: 60_000,
  });

  const driverOptions = [
    { value: '', label: t('admin.attendance.allDrivers') },
    ...[...driversList]
      .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'id'))
      .map((d) => ({ value: String(d.id), label: d.name })),
  ];
  const selectedDriver = driverId ? driversList.find((d) => String(d.id) === driverId) : null;

  const setParam = (k, v) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    setParams(next, { replace: true });
  };

  // Absen baru dari driver → daftar & badge menu langsung diperbarui.
  useEffect(() => {
    const socket = connectSocket(token);
    if (!socket) return undefined;
    const refresh = () => {
      qc.invalidateQueries({ queryKey: ['admin', 'attendance'] });
      qc.invalidateQueries({ queryKey: ['admin', 'dashboard'] });
    };
    socket.on('attendance:new', refresh);
    return () => socket.off('attendance:new', refresh);
  }, [token, qc]);

  const activeIndex = openId != null ? data.findIndex((item) => item.id === openId) : -1;
  const activeItem = activeIndex >= 0 ? data[activeIndex] : null;

  return (
    <div>
      <PageHeader title={t('admin.nav.attendance')} subtitle={t('admin.attendance.sub')} />

      <Segmented
        className="mb-3 w-full sm:w-auto"
        value={status}
        onChange={(v) => {
          setOpenId(null);
          setParam('status', v === 'PENDING' ? '' : v);
        }}
        options={['PENDING', 'APPROVED', 'REJECTED'].map((s) => ({
          value: s,
          label: t(`admin.attendance.tab.${s}`),
        }))}
      />

      <div className="mb-4 flex flex-wrap items-center gap-2.5">
        <Chips
          value={type}
          onChange={(v) => setParam('type', v)}
          options={[
            { value: '', label: t('admin.all') },
            ...TYPES.map((x) => ({ value: x, label: t(`admin.attendance.type.${x}`) })),
          ]}
        />
        <div className="w-full sm:ml-auto sm:w-56">
          <Select
            size="sm"
            value={driverId}
            onChange={(v) => setParam('driverId', v)}
            options={driverOptions}
            aria-label={t('admin.attendance.filterDriver')}
          />
        </div>
      </div>

      {selectedDriver && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
          <span>{t('admin.attendance.filteredDriver', { name: selectedDriver.name })}</span>
          <button
            type="button"
            onClick={() => setParam('driverId', '')}
            className="font-semibold text-brand-700 hover:underline dark:text-brand-400"
          >
            {t('admin.attendance.allDrivers')}
          </button>
        </div>
      )}

      {status === 'PENDING' && <p className="mb-3 text-sm text-slate-500">{t('admin.attendance.hint')}</p>}

      {isLoading ? (
        <ListSkeleton count={5} />
      ) : error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : data.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={ScanFace}
            title={status === 'PENDING' ? t('admin.attendance.emptyPending') : t('admin.attendance.empty')}
          />
        </div>
      ) : (
        <ul className="stagger space-y-2">
          {data.map((item) => (
            <AttendanceRow key={item.id} item={item} onInspect={() => setOpenId(item.id)} />
          ))}
        </ul>
      )}

      {activeItem && (
        <AttendanceInspectModal
          item={activeItem}
          index={activeIndex}
          total={data.length}
          onPrev={activeIndex > 0 ? () => setOpenId(data[activeIndex - 1].id) : null}
          onNext={activeIndex < data.length - 1 ? () => setOpenId(data[activeIndex + 1].id) : null}
          onReviewed={() => {
            // Pada tab Menunggu, setelah disetujui/ditolak otomatis lanjut ke item berikutnya (atau tutup bila habis).
            if (status === 'PENDING') {
              const remaining = data.filter((x) => x.id !== activeItem.id);
              const nextCandidate = remaining[activeIndex] || remaining[0] || null;
              setOpenId(nextCandidate ? nextCandidate.id : null);
            }
          }}
          onClose={() => setOpenId(null)}
        />
      )}
    </div>
  );
}

/** 1 baris ringkas per absen: thumbnail kecil, driver, jenis, order, jarak & tombol Periksa. */
function AttendanceRow({ item: a, onInspect }) {
  const { t } = useTranslation();
  const { isSelfDrive, typeLabel } = getAttendanceMeta(a, t);

  return (
    <li>
      <button
        type="button"
        onClick={onInspect}
        className="card lift flex w-full items-center gap-3 p-3 text-left hover:border-brand-400"
      >
        <RowThumb
          load={() => A.attendancePhoto(a.id)}
          cacheKey={`row-att-${a.id}-${a.updatedAt}`}
          alt={`${typeLabel} ${a.driver.name}`}
        />

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="truncate text-sm font-bold text-slate-900 dark:text-white">{a.driver.name}</span>
            <Badge tone={TYPE_TONE[a.type]}>{typeLabel}</Badge>
            {a.hasConditionPhoto && (
              <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                <Gauge className="h-3 w-3" /> {t('admin.attendance.withConditionTag')}
              </span>
            )}
            {a.status !== 'PENDING' && (
              <Badge tone={STATUS_TONE[a.status]}>{t(`admin.attendance.tab.${a.status}`)}</Badge>
            )}
          </div>

          <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">{a.order.orderCode}</span>
            {a.order.serviceType && (
              <>
                <span>·</span>
                <span className={isSelfDrive ? 'font-semibold text-sky-700 dark:text-sky-400' : ''}>
                  {t(`service.${a.order.serviceType}`)}
                </span>
              </>
            )}
            {a.order.plateNumber && (
              <>
                <span>·</span>
                <span className="font-mono">{a.order.plateNumber}</span>
              </>
            )}
            {a.order.customerName && (
              <>
                <span>·</span>
                <span className="truncate">{a.order.customerName}</span>
              </>
            )}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2.5">
          <div className="hidden text-right sm:block">
            {a.withinRadius === true ? (
              <Badge tone="brand">{t('admin.attendance.distanceShort', { m: a.distanceMeters })}</Badge>
            ) : a.withinRadius == null ? (
              <Badge tone="amber">{t('admin.attendance.noPinShort')}</Badge>
            ) : null}
            <p className="mt-0.5 text-xs text-slate-500 tabular-nums">{timeAgo(a.capturedAt)}</p>
          </div>
          <span className="inline-flex min-h-9 items-center rounded-xl bg-brand-700 px-3 text-xs font-bold text-white shadow-2xs dark:bg-brand-600">
            {a.status === 'PENDING' ? t('admin.attendance.inspect') : t('admin.attendance.detail')}
          </span>
        </div>
      </button>
    </li>
  );
}

/** Modal Periksa 1 absen dengan foto proporsional (4:3 utuh untuk serah terima kunci; 3:4 sejajar untuk absen wajah). */
function AttendanceInspectModal({ item: a, index, total, onPrev, onNext, onReviewed, onClose }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [rejecting, setRejecting] = useState(false);

  const review = useMutation({
    mutationFn: (body) => A.reviewAttendance(a.id, body),
    onSuccess: (_, body) => {
      qc.invalidateQueries({ queryKey: ['admin', 'attendance'] });
      qc.invalidateQueries({ queryKey: ['admin', 'dashboard'] });
      setRejecting(false);
      toast(body.status === 'APPROVED' ? t('admin.attendance.approved') : t('admin.attendance.rejected'));
      onReviewed?.();
    },
    onError: (e) => toast(errorText(e, t), 'error'),
  });

  const { isSelfDrive, isHandover, typeLabel, target, photoCaption } = getAttendanceMeta(a, t);
  const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${a.lat},${a.lng}`;

  return (
    <>
      <Modal open wide onClose={onClose} title={`${a.driver.name} · ${typeLabel}`}>
        <div className="space-y-4">
          {/* Baris metadata & navigasi antar antrian */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-800/50">
            <div className="flex flex-wrap items-center gap-1.5 text-slate-600 dark:text-slate-300">
              <CarFront className="h-4 w-4 shrink-0 text-slate-400" />
              <span className="font-mono font-bold text-slate-900 dark:text-white">{a.order.orderCode}</span>
              {a.order.serviceType && (
                <Badge tone={isSelfDrive ? 'blue' : 'slate'}>{t(`service.${a.order.serviceType}`)}</Badge>
              )}
              {a.order.plateNumber && <span className="font-mono">· {a.order.plateNumber}</span>}
              {a.order.customerName && <span>· {a.order.customerName}</span>}
              <span className="text-slate-400">· {formatDateTime(a.capturedAt)}</span>
            </div>

            {total > 1 && (
              <div className="flex items-center gap-1">
                <span className="px-1 font-mono text-[11px] text-slate-500 tabular-nums">
                  {index + 1}/{total}
                </span>
                <button
                  type="button"
                  disabled={!onPrev}
                  onClick={onPrev || undefined}
                  aria-label={t('admin.attendance.prevItem')}
                  className="grid h-8 w-8 place-items-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  disabled={!onNext}
                  onClick={onNext || undefined}
                  aria-label={t('admin.attendance.nextItem')}
                  className="grid h-8 w-8 place-items-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            )}
          </div>

          {/* Area Foto:
              - SELF_DRIVE PICKUP (Serah terima kunci + client): 4:3 utuh agar watermark & client tidak terpotong
              - Absen wajah lainnya: 2 kolom sejajar Foto Profil vs Foto Absen */}
          {isHandover ? (
            <div className="space-y-3">
              {a.driver.hasProfilePhoto ? (
                <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-2 dark:border-slate-800 dark:bg-slate-800/40">
                  <div className="w-14 shrink-0">
                    <PrivateImage
                      load={() => A.driverProfilePhoto(a.driver.id)}
                      cacheKey={`profile-${a.driver.id}`}
                      alt={`${t('admin.attendance.profilePhoto')} ${a.driver.name}`}
                      aspect="aspect-square"
                      fit="object-cover"
                    />
                  </div>
                  <div className="min-w-0 flex-1 text-xs">
                    <p className="font-bold text-slate-900 dark:text-white">{t('admin.attendance.profilePhoto')}</p>
                    <p className="text-slate-500 dark:text-slate-400">
                      {t('admin.attendance.profileAvailableHint', { name: a.driver.name })}
                    </p>
                  </div>
                </div>
              ) : (
                <div className="flex items-start gap-2.5 rounded-xl border border-dashed border-amber-400/70 bg-amber-50 px-3 py-2.5 text-xs text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/30 dark:text-amber-200">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{t('admin.attendance.noProfilePhoto')}</span>
                </div>
              )}

              <figure>
                <PrivateImage
                  load={() => A.attendancePhoto(a.id)}
                  cacheKey={`att-${a.id}-${a.updatedAt}`}
                  alt={`${typeLabel} ${a.driver.name}`}
                  aspect="aspect-[4/3]"
                  fit="object-contain"
                />
                <figcaption className="mt-1.5 text-center text-xs font-semibold text-slate-500">
                  {photoCaption}
                </figcaption>
              </figure>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <figure>
                {a.driver.hasProfilePhoto ? (
                  <PrivateImage
                    load={() => A.driverProfilePhoto(a.driver.id)}
                    cacheKey={`profile-${a.driver.id}`}
                    alt={`${t('admin.attendance.profilePhoto')} ${a.driver.name}`}
                    aspect="aspect-[3/4]"
                    fit="object-cover"
                    emptyText={t('admin.attendance.noProfilePhoto')}
                  />
                ) : (
                  <div className="flex aspect-[3/4] flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 text-center dark:border-slate-700 dark:bg-slate-800/50">
                    <span className="grid h-10 w-10 place-items-center rounded-full bg-white text-slate-400 shadow-2xs dark:bg-slate-900">
                      <UserRound className="h-5 w-5" />
                    </span>
                    <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
                      {t('admin.attendance.noProfileShort')}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">{t('admin.attendance.noProfilePhoto')}</p>
                  </div>
                )}
                <figcaption className="mt-1.5 text-center text-xs font-semibold text-slate-500">
                  {t('admin.attendance.profilePhoto')}
                </figcaption>
              </figure>
              <figure>
                <PrivateImage
                  load={() => A.attendancePhoto(a.id)}
                  cacheKey={`att-${a.id}-${a.updatedAt}`}
                  alt={`${typeLabel} ${a.driver.name}`}
                  aspect="aspect-[3/4]"
                  fit="object-cover"
                />
                <figcaption className="mt-1.5 text-center text-xs font-semibold text-slate-500">
                  {photoCaption}
                </figcaption>
              </figure>
            </div>
          )}

          {/* Strip Foto Kondisi Mobil & Odometer (kompak, klik foto untuk buka ukuran penuh) */}
          {a.hasConditionPhoto && (
            <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/80 p-2.5 dark:border-slate-800 dark:bg-slate-800/50">
              <div className="w-28 shrink-0">
                <PrivateImage
                  load={() => A.attendancePhoto(a.id, 'condition')}
                  cacheKey={`cond-${a.id}-${a.updatedAt}`}
                  alt={t('admin.attendance.conditionPhoto')}
                  aspect="aspect-[4/3]"
                  fit="object-cover"
                />
              </div>
              <div className="min-w-0 flex-1 space-y-0.5 text-xs">
                <p className="flex items-center gap-1.5 font-bold text-slate-900 dark:text-white">
                  <Gauge className="h-3.5 w-3.5 text-brand-700 dark:text-brand-400" />
                  {t('admin.attendance.conditionPhoto')}
                </p>
                {a.odometerKm != null && (
                  <p className="font-semibold text-slate-700 tabular-nums dark:text-slate-200">
                    {t('admin.attendance.odometer', { km: a.odometerKm.toLocaleString('id-ID') })}
                  </p>
                )}
                {a.notes && <p className="line-clamp-2 text-slate-500 dark:text-slate-400">{a.notes}</p>}
              </div>
            </div>
          )}

          {!a.hasConditionPhoto && a.notes && (
            <p className="rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
              {a.notes}
            </p>
          )}

          {/* Lokasi & GPS: 1 kotak rapi, tombol Buka lokasi rata kanan */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-800/50">
            <div className="flex flex-wrap items-center gap-2">
              <MapPin className="h-4 w-4 shrink-0 text-slate-400" />
              {a.withinRadius === true && (
                <Badge tone="brand">
                  {t('admin.attendance.within', { m: a.distanceMeters, target, max: a.radiusMeters })}
                </Badge>
              )}
              {a.withinRadius == null && <Badge tone="amber">{t('admin.attendance.noPin')}</Badge>}
              {a.accuracy != null && (
                <span className="text-slate-500">{t('admin.attendance.accuracy', { m: Math.round(a.accuracy) })}</span>
              )}
            </div>
            <a
              href={mapsUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex shrink-0 items-center gap-1 font-bold text-brand-700 hover:underline dark:text-brand-400"
            >
              <ExternalLink className="h-3.5 w-3.5" /> {t('admin.attendance.openMap')}
            </a>
          </div>

          {/* Aksi Verifikasi */}
          {a.status === 'PENDING' ? (
            <div className="flex gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
              <Button variant="secondary" className="flex-1 text-red-600" onClick={() => setRejecting(true)}>
                {t('admin.reject')}
              </Button>
              <Button
                className="flex-1"
                loading={review.isPending && review.variables?.status === 'APPROVED'}
                onClick={() => review.mutate({ status: 'APPROVED' })}
              >
                {isHandover ? t('admin.attendance.approveHandover') : t('admin.attendance.approveMatch')}
              </Button>
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200/80 bg-slate-50 px-3 py-2.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Badge tone={STATUS_TONE[a.status]}>{t(`admin.attendance.tab.${a.status}`)}</Badge>
                <span>
                  {t('admin.attendance.reviewedBy', {
                    name: a.reviewedBy?.name || '-',
                    when: formatDateTime(a.reviewedAt),
                  })}
                </span>
              </div>
              {a.reviewNote && (
                <p className="mt-1.5 text-sm text-slate-700 dark:text-slate-200">
                  {t('admin.rejectReason')}: {a.reviewNote}
                </p>
              )}
            </div>
          )}
        </div>
      </Modal>

      {rejecting && (
        <RejectAttendanceDialog
          name={a.driver.name}
          loading={review.isPending}
          onClose={() => setRejecting(false)}
          onSubmit={(reviewNote) => review.mutate({ status: 'REJECTED', reviewNote })}
        />
      )}
    </>
  );
}

/** Alasan tolak wajib diisi; driver melihatnya dan diminta absen ulang. */
function RejectAttendanceDialog({ name, onSubmit, onClose, loading }) {
  const { t } = useTranslation();
  const [reason, setReason] = useState('');
  return (
    <Modal
      open
      onClose={onClose}
      title={`${t('admin.reject')} · ${name}`}
      footer={
        <>
          <Button variant="secondary" className="flex-1" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button variant="danger" className="flex-1" type="submit" form="reject-attendance-form" loading={loading}>
            {t('admin.reject')}
          </Button>
        </>
      }
    >
      <form
        id="reject-attendance-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (reason.trim().length >= 3) onSubmit(reason.trim());
        }}
      >
        <Field label={t('admin.rejectReason')} hint={t('admin.attendance.rejectHint')}>
          <textarea
            className="input"
            rows={3}
            autoFocus
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={t('admin.attendance.rejectPlaceholder')}
            required
            minLength={3}
            maxLength={255}
          />
        </Field>
      </form>
    </Modal>
  );
}
