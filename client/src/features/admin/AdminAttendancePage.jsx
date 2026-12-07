// Verifikasi absen driver: admin mencocokkan foto absen (masuk pool, jemput di lokasi, pulang pool)
// dengan foto profil driver, lalu menyetujui atau menolak. Jarak ke pool / titik jemput dihitung server.
// API dari modul driver (Dev 3): GET/PATCH /api/drivers/attendance.
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CarFront, ExternalLink, Gauge, MapPin, ScanFace, UserRound } from 'lucide-react';
import { Badge, Button, EmptyState, ErrorNote, Field, Modal, Segmented, Select, Spinner, errorText, toast, ListSkeleton, ErrorState } from '../../components/ui';
import { formatDateTime, timeAgo } from '../../lib/format';
import { connectSocket } from '../../lib/socket';
import { useAuth } from '../../lib/auth';
import * as A from './adminApi';
import { Chips, PageHeader, PrivateImage } from './ui';

const STATUS_TONE = { PENDING: 'amber', APPROVED: 'brand', REJECTED: 'red' };
const TYPE_TONE = { CHECK_IN: 'blue', PICKUP: 'violet', CHECK_OUT: 'slate' };
const TYPES = ['CHECK_IN', 'PICKUP', 'CHECK_OUT'];

export function AdminAttendancePage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const token = useAuth((s) => s.token);
  const [params, setParams] = useSearchParams();
  const status = ['PENDING', 'APPROVED', 'REJECTED'].includes(params.get('status')) ? params.get('status') : 'PENDING';
  const type = TYPES.includes(params.get('type')) ? params.get('type') : '';
  const driverId = /^\d+$/.test(params.get('driverId') || '') ? params.get('driverId') : '';
  const query = { status, type: type || undefined, driverId: driverId || undefined };
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['admin', 'attendance', query], queryFn: () => A.listAttendance(query), refetchInterval: 60_000 });
  const { data: driversList = [] } = useQuery({ queryKey: ['admin', 'drivers'], queryFn: A.listDrivers, staleTime: 60_000 });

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

  return (
    <div>
      <PageHeader title={t('admin.nav.attendance')} subtitle={t('admin.attendance.sub')} />
      <Segmented
        className="mb-3 w-full sm:w-auto"
        value={status}
        onChange={(v) => setParam('status', v === 'PENDING' ? '' : v)}
        options={['PENDING', 'APPROVED', 'REJECTED'].map((s) => ({ value: s, label: t(`admin.attendance.tab.${s}`) }))}
      />
      <div className="mb-4 flex flex-wrap items-center gap-2.5">
        <Chips
          value={type}
          onChange={(v) => setParam('type', v)}
          options={[{ value: '', label: t('admin.all') }, ...TYPES.map((x) => ({ value: x, label: t(`admin.attendance.type.${x}`) }))]}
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
          <span>
            {t('admin.attendance.filteredDriver', { name: selectedDriver.name })}
          </span>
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
        <ListSkeleton count={4} />
      ) : error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : data.length === 0 ? (
        <div className="card">
          <EmptyState icon={ScanFace} title={status === 'PENDING' ? t('admin.attendance.emptyPending') : t('admin.attendance.empty')} />
        </div>
      ) : (
        <ul className="stagger grid gap-3 lg:grid-cols-2">
          {data.map((a) => (
            <AttendanceCard key={a.id} item={a} />
          ))}
        </ul>
      )}
    </div>
  );
}

function AttendanceCard({ item: a }) {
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
    },
    onError: (e) => toast(errorText(e, t), 'error'),
  });

  const isSelfDrive = a.order?.serviceType === 'SELF_DRIVE';
  const typeLabel = isSelfDrive
    ? t(`admin.attendance.selfDriveType.${a.type}`, t(`admin.attendance.type.${a.type}`))
    : t(`admin.attendance.withDriverType.${a.type}`, t(`admin.attendance.type.${a.type}`));
  const target =
    a.type === 'PICKUP'
      ? isSelfDrive
        ? t('admin.attendance.targetHandover')
        : t('admin.attendance.targetPickup')
      : t('admin.attendance.targetPool');
  const photoCaption =
    isSelfDrive && a.type === 'PICKUP'
      ? t('admin.attendance.handoverPhoto')
      : t('admin.attendance.attendancePhoto');
  const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${a.lat},${a.lng}`;

  return (
    <li className="card p-4">
      {/* Driver, jenis absen, waktu */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 truncate font-semibold text-slate-900 dark:text-white">
            <UserRound className="h-4 w-4 shrink-0 text-slate-400" /> {a.driver.name}
          </p>
          <p className="truncate text-xs text-slate-500">
            {formatDateTime(a.capturedAt)} · {timeAgo(a.capturedAt)}
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <Badge tone={TYPE_TONE[a.type]}>{typeLabel}</Badge>
          {a.status !== 'PENDING' && <Badge tone={STATUS_TONE[a.status]}>{t(`admin.attendance.tab.${a.status}`)}</Badge>}
        </div>
      </div>

      <p className="mt-2 flex flex-wrap items-center gap-1.5 text-sm text-slate-600 dark:text-slate-400">
        <CarFront className="h-4 w-4 shrink-0 text-slate-400" />
        <span className="font-mono text-xs font-semibold">{a.order.orderCode}</span>
        {a.order.serviceType && (
          <Badge tone={isSelfDrive ? 'blue' : 'slate'}>{t(`service.${a.order.serviceType}`)}</Badge>
        )}
        {a.order.plateNumber && <span className="font-mono text-xs">· {a.order.plateNumber}</span>}
        {a.order.customerName && <span className="truncate">· {a.order.customerName}</span>}
      </p>

      {/* Foto profil vs foto absen: inti verifikasi */}
      <div className="mt-3 grid grid-cols-2 gap-2">
        <figure>
          <PrivateImage
            load={() => A.driverProfilePhoto(a.driver.id)}
            cacheKey={`profile-${a.driver.id}`}
            alt={`${t('admin.attendance.profilePhoto')} ${a.driver.name}`}
            aspect="aspect-[3/4]"
            fit="object-cover"
            emptyText={t('admin.attendance.noProfilePhoto')}
          />
          <figcaption className="mt-1 text-center text-xs font-semibold text-slate-500">{t('admin.attendance.profilePhoto')}</figcaption>
        </figure>
        <figure>
          <PrivateImage
            load={() => A.attendancePhoto(a.id)}
            cacheKey={`att-${a.id}-${a.updatedAt}`}
            alt={`${typeLabel} ${a.driver.name}`}
            aspect="aspect-[3/4]"
            fit="object-cover"
          />
          <figcaption className="mt-1 text-center text-xs font-semibold text-slate-500">{photoCaption}</figcaption>
        </figure>
      </div>

      {/* Foto kondisi mobil & odometer (SELF_DRIVE pada CHECK_IN; WITH_DRIVER pada PICKUP) */}
      {a.hasConditionPhoto && (
        <div className="mt-3">
          <p className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-slate-500">
            <Gauge className="h-3.5 w-3.5" /> {t('admin.attendance.conditionPhoto')}
            {a.odometerKm != null && <span>· {t('admin.attendance.odometer', { km: a.odometerKm.toLocaleString('id-ID') })}</span>}
          </p>
          <PrivateImage load={() => A.attendancePhoto(a.id, 'condition')} cacheKey={`cond-${a.id}-${a.updatedAt}`} alt={t('admin.attendance.conditionPhoto')} />
        </div>
      )}

      {/* Lokasi: jarak dihitung server */}
      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
        <MapPin className="h-4 w-4 text-slate-400" />
        {a.withinRadius === true && (
          <Badge tone="brand">{t('admin.attendance.within', { m: a.distanceMeters, target, max: a.radiusMeters })}</Badge>
        )}
        {a.withinRadius == null && <Badge tone="amber">{t('admin.attendance.noPin')}</Badge>}
        {a.accuracy != null && <span className="text-slate-500">{t('admin.attendance.accuracy', { m: Math.round(a.accuracy) })}</span>}
        <a href={mapsUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-brand-700 hover:underline dark:text-brand-400">
          <ExternalLink className="h-3.5 w-3.5" /> {t('admin.attendance.openMap')}
        </a>
      </div>
      {a.notes && <p className="mt-2 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">{a.notes}</p>}

      {a.status === 'PENDING' ? (
        <div className="mt-3 flex gap-2">
          <Button variant="secondary" className="flex-1 text-red-600" onClick={() => setRejecting(true)}>
            {t('admin.reject')}
          </Button>
          <Button className="flex-1" loading={review.isPending && review.variables?.status === 'APPROVED'} onClick={() => review.mutate({ status: 'APPROVED' })}>
            {t('admin.attendance.approveMatch')}
          </Button>
        </div>
      ) : (
        <p className="mt-3 text-xs text-slate-500">
          {t('admin.attendance.reviewedBy', { name: a.reviewedBy?.name || '-', when: formatDateTime(a.reviewedAt) })}
          {a.reviewNote && <span className="mt-0.5 block text-sm text-slate-700 dark:text-slate-300">{t('admin.rejectReason')}: {a.reviewNote}</span>}
        </p>
      )}

      {rejecting && <RejectAttendanceDialog name={a.driver.name} loading={review.isPending} onClose={() => setRejecting(false)} onSubmit={(reviewNote) => review.mutate({ status: 'REJECTED', reviewNote })} />}
    </li>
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
          <Button variant="secondary" className="flex-1" onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="danger" className="flex-1" type="submit" form="reject-attendance-form" loading={loading}>{t('admin.reject')}</Button>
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
          <textarea className="input" rows={3} autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t('admin.attendance.rejectPlaceholder')} required minLength={3} maxLength={255} />
        </Field>
      </form>
    </Modal>
  );
}
