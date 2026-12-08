// Pengguna: verifikasi KTP/SIM pelanggan, persetujuan driver, daftar pelanggan (blokir/aktifkan/hapus), akun terhapus.
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, FileCheck2, History, KeyRound, MailCheck, MailWarning, MessageCircle, Search, Trash2, UserPlus, UserRound, UserX, Users } from 'lucide-react';
import { Badge, Button, EmptyState, ErrorNote, Field, Modal, Segmented, Spinner, errorText, toast, ListSkeleton, ErrorState, askConfirm } from '../../components/ui';
import { PhoneInput } from '../../components/ui/PhoneInput';
import { EMAIL_PATTERN, NAME_PATTERN, cleanEmail, cleanName } from '../../lib/identity';
import { PASSWORD_PATTERN } from '../../lib/password';
import { formatDate, formatDateTime, formatTime, timeAgo } from '../../lib/format';
import * as A from './adminApi';
import { Chips, DocImage, PageHeader, statusKey } from './ui';

const DOC_TONE = { PENDING: 'amber', APPROVED: 'brand', REJECTED: 'red' };

export function AdminUsersPage() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'docs';
  const { data: dash } = useQuery({ queryKey: ['admin', 'dashboard'], queryFn: A.getDashboard });
  const todo = dash?.todo || {};
  return (
    <div>
      <PageHeader title={t('admin.nav.users')} subtitle={t('admin.usersSub')} />
      <div className="mb-4">
        <Chips
          value={tab}
          onChange={(v) => setParams({ tab: v }, { replace: true })}
          options={[
            { value: 'docs', label: t('admin.verifyDocs'), count: todo.pendingDocs },
            { value: 'drivers', label: t('admin.drivers'), count: todo.pendingDrivers },
            { value: 'customers', label: t('admin.customers') },
            { value: 'deleted', label: t('admin.deletedAccounts') },
            { value: 'reset', label: t('admin.reset.tab'), count: todo.failedResetEmails },
          ]}
        />
      </div>
      {tab === 'docs' ? <DocsTab /> : tab === 'drivers' ? <DriversTab /> : tab === 'deleted' ? <DeletedTab /> : tab === 'reset' ? <ResetTab /> : <CustomersTab />}
    </div>
  );
}

function useRefresh() {
  const qc = useQueryClient();
  return () => {
    for (const k of ['documents', 'drivers', 'users', 'dashboard']) qc.invalidateQueries({ queryKey: ['admin', k] });
  };
}

/** Dialog alasan penolakan (wajib diisi, akan dilihat pengguna). */
function RejectDialog({ title, onSubmit, onClose, loading }) {
  const { t } = useTranslation();
  const [reason, setReason] = useState('');
  return (
    <Modal
      open
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button variant="secondary" className="flex-1" onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="danger" className="flex-1" type="submit" form="reject-form" loading={loading}>
            {t('admin.reject')}
          </Button>
        </>
      }
    >
      <form
        id="reject-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (reason.trim().length >= 3) onSubmit(reason.trim());
        }}
      >
        <Field label={t('admin.rejectReason')} hint={t('admin.rejectHint')}>
          <textarea className="input" rows={3} autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t('admin.rejectPlaceholder')} required minLength={3} maxLength={255} />
        </Field>
      </form>
    </Modal>
  );
}

// ---------------- Verifikasi KTP/SIM ----------------

function DocsTab() {
  const { t } = useTranslation();
  const [status, setStatus] = useState('PENDING');
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['admin', 'documents', status], queryFn: () => A.listDocuments(status) });

  return (
    <>
      <Segmented
        className="mb-4 w-full sm:w-auto"
        value={status}
        onChange={setStatus}
        options={['PENDING', 'APPROVED', 'REJECTED'].map((s) => ({ value: s, label: t(`admin.docTab.${s}`) }))}
      />
      {status === 'PENDING' && <p className="mb-3 text-sm text-slate-500">{t('admin.docsHint')}</p>}
      {isLoading ? (
        <ListSkeleton count={4} />
      ) : error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : data.length === 0 ? (
        <div className="card"><EmptyState icon={FileCheck2} title={status === 'PENDING' ? t('admin.noPendingDocs') : t('admin.noDocs')} /></div>
      ) : (
        <ul className="stagger grid gap-3 sm:grid-cols-2">
          {data.map((d) => <DocCard key={d.id} doc={d} />)}
        </ul>
      )}
    </>
  );
}

function DocCard({ doc }) {
  const { t } = useTranslation();
  const refresh = useRefresh();
  const [rejecting, setRejecting] = useState(false);
  const review = useMutation({
    mutationFn: (body) => A.reviewDocument(doc.id, body),
    onSuccess: (_, body) => {
      refresh();
      setRejecting(false);
      toast(body.status === 'APPROVED' ? t('admin.docApproved') : t('admin.docRejected'));
    },
    onError: (e) => toast(errorText(e, t), 'error'),
  });

  return (
    <li className="card p-3.5">
      <div className="mb-2 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate font-semibold text-slate-900 dark:text-white">{doc.user.name}</p>
          <p className="truncate text-xs text-slate-500">{doc.user.email}{doc.user.phone && ` · ${doc.user.phone}`}</p>
        </div>
        <Badge tone="blue">{doc.type}</Badge>
      </div>
      <DocImage id={doc.id} alt={`${doc.type} ${doc.user.name}`} />
      <p className="mt-2 text-xs text-slate-500">{t('admin.uploaded')} {timeAgo(doc.updatedAt)}</p>
      {doc.status === 'PENDING' ? (
        <div className="mt-3 flex gap-2">
          <Button variant="secondary" className="flex-1 text-red-600" onClick={() => setRejecting(true)}>{t('admin.reject')}</Button>
          <Button className="flex-1" loading={review.isPending && review.variables?.status === 'APPROVED'} onClick={() => review.mutate({ status: 'APPROVED' })}>{t('admin.approve')}</Button>
        </div>
      ) : (
        <div className="mt-2 flex items-center gap-2 text-sm">
          <Badge tone={DOC_TONE[doc.status]}>{t(`docStatus.${doc.status}`)}</Badge>
          {doc.rejectionReason && <span className="truncate text-slate-500">{doc.rejectionReason}</span>}
        </div>
      )}
      {rejecting && (
        <RejectDialog
          title={`${t('admin.reject')} ${doc.type} · ${doc.user.name}`}
          loading={review.isPending}
          onClose={() => setRejecting(false)}
          onSubmit={(rejectionReason) => review.mutate({ status: 'REJECTED', rejectionReason })}
        />
      )}
    </li>
  );
}

// ---------------- Driver ----------------

function DriversTab() {
  const { t } = useTranslation();
  const [adding, setAdding] = useState(false);
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['admin', 'drivers'], queryFn: A.listDrivers });

  const addButton = (
    <Button size="sm" onClick={() => setAdding(true)}>
      <UserPlus className="h-4 w-4" />
      {t('admin.addDriver')}
    </Button>
  );
  const order = { PENDING: 0, APPROVED: 1, REJECTED: 2 };
  const sorted = data ? [...data].sort((a, b) => (order[a.driverProfile?.approvalStatus] ?? 3) - (order[b.driverProfile?.approvalStatus] ?? 3)) : [];

  return (
    <>
      <div className="mb-3 flex items-center justify-between gap-3">
        <p className="text-sm text-slate-500">{t('admin.addDriverHint')}</p>
        {addButton}
      </div>
      {isLoading ? (
        <ListSkeleton count={4} />
      ) : error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : sorted.length === 0 ? (
        <div className="card"><EmptyState icon={UserRound} title={t('admin.noDrivers')} /></div>
      ) : (
        <ul className="stagger space-y-3">
          {sorted.map((d) => <DriverCard key={d.id} driver={d} />)}
        </ul>
      )}
      {adding && <AddDriverDialog onClose={() => setAdding(false)} />}
    </>
  );
}

const EMPTY_DRIVER = { name: '', email: '', phone: '', licenseNumber: '', password: '' };

/** Form admin membuat akun driver. Akun langsung disetujui, lalu data masuknya ditampilkan untuk dibagikan. */
function AddDriverDialog({ onClose }) {
  const { t } = useTranslation();
  const refresh = useRefresh();
  const [form, setForm] = useState(EMPTY_DRIVER);
  const [created, setCreated] = useState(null);
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v?.target ? v.target.value : v }));

  const save = useMutation({
    mutationFn: () => A.createDriver(form),
    onSuccess: (driver) => {
      refresh();
      setCreated({ email: driver.email, password: form.password, name: driver.name });
      toast(t('admin.driverCreated'));
    },
  });

  const valid = form.name.trim().length >= 2 && form.email.includes('@') && form.phone.trim().length >= 9 && form.licenseNumber.trim().length >= 5 && form.password.length >= 8;

  if (created) {
    return (
      <Modal open onClose={onClose} title={t('admin.driverCreated')} footer={<Button className="flex-1" onClick={onClose}>{t('common.close')}</Button>}>
        <p className="mb-3 text-sm text-slate-600 dark:text-slate-300">{t('admin.driverCreatedHint', { name: created.name })}</p>
        <dl className="rounded-xl bg-slate-50 p-3 text-sm dark:bg-slate-800/60">
          <div className="flex justify-between gap-3 py-1"><dt className="text-slate-500">Email</dt><dd className="font-mono font-semibold break-all">{created.email}</dd></div>
          <div className="flex justify-between gap-3 py-1"><dt className="text-slate-500">{t('auth.password')}</dt><dd className="font-mono font-semibold break-all">{created.password}</dd></div>
        </dl>
      </Modal>
    );
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={t('admin.addDriver')}
      footer={
        <>
          <Button variant="secondary" className="flex-1" onClick={onClose}>{t('common.cancel')}</Button>
          <Button className="flex-1" type="submit" form="add-driver-form" loading={save.isPending}>{t('common.save')}</Button>
        </>
      }
    >
      <form
        id="add-driver-form"
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) save.mutate();
        }}
      >
        <Field label={t('auth.name')}>
          <input
            className="input"
            value={form.name}
            onChange={(e) => set('name')(cleanName(e.target.value))}
            onBlur={() => set('name')(form.name.trim())}
            autoComplete="off"
            required
            minLength={2}
            maxLength={100}
            pattern={NAME_PATTERN}
            data-guard-pattern={t('validation.name')}
            autoFocus
          />
        </Field>
        <Field label="Email">
          <input
            className="input"
            type="email"
            value={form.email}
            onChange={(e) => set('email')(cleanEmail(e.target.value))}
            autoComplete="off"
            inputMode="email"
            required
            pattern={EMAIL_PATTERN}
            data-guard-pattern={t('validation.emailFull')}
          />
        </Field>
        <div>
          <label htmlFor="add-driver-phone" className="field-label">{t('auth.phone')}</label>
          <PhoneInput id="add-driver-phone" required value={form.phone} onChange={set('phone')} />
        </div>
        <Field label={t('admin.simNumber')}>
          <input className="input font-mono" value={form.licenseNumber} onChange={set('licenseNumber')} autoComplete="off" required minLength={5} maxLength={30} />
        </Field>
        <Field label={t('auth.password')} hint={t('admin.driverPasswordHint')}>
          <input className="input" type="text" value={form.password} onChange={set('password')} autoComplete="new-password" required minLength={8} maxLength={100} pattern={PASSWORD_PATTERN} data-guard-pattern={t('validation.password')} />
        </Field>
        <ErrorNote error={save.error} />
      </form>
    </Modal>
  );
}

function DriverCard({ driver: d }) {
  const { t } = useTranslation();
  const refresh = useRefresh();
  const [rejecting, setRejecting] = useState(false);
  const [showDocs, setShowDocs] = useState(false);
  const status = d.driverProfile?.approvalStatus || 'PENDING';
  const docs = (d.documents || []).filter((x) => x.type === 'SIM' || x.type === 'PHOTO');

  const review = useMutation({
    mutationFn: (body) => A.reviewDriver(d.id, body),
    onSuccess: (_, body) => {
      refresh();
      setRejecting(false);
      toast(body.status === 'APPROVED' ? t('admin.driverApproved') : t('admin.driverRejected'));
    },
    onError: (e) => toast(errorText(e, t), 'error'),
  });
  const block = useBlock(d);

  return (
    <li className="card p-4">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-slate-100 font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">{d.name[0]}</span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold text-slate-900 dark:text-white">{d.name}</p>
          <p className="truncate text-xs text-slate-500">{d.email}{d.phone && ` · ${d.phone}`}</p>
          <p className="mt-0.5 text-xs text-slate-500">
            {t('admin.simNumber')}: <span className="font-mono">{d.driverProfile?.licenseNumber || '-'}</span> · {t('admin.registered')} {formatDate(d.createdAt)}
          </p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <Badge tone={DOC_TONE[status]}>{status === 'PENDING' ? t('admin.waitingApproval') : t(`docStatus.${status}`)}</Badge>
          {!d.isActive && <Badge tone="red">{t('admin.blocked')}</Badge>}
          {status === 'APPROVED' && d.isActive && d.driverProfile?.isReady && <Badge tone="brand">{t('admin.ready')}</Badge>}
        </div>
      </div>

      {docs.length > 0 && (
        <>
          <button className="mt-2 text-sm font-semibold text-brand-700 dark:text-brand-400" onClick={() => setShowDocs((v) => !v)}>
            {showDocs ? t('admin.hideDocs') : t('admin.showDocs', { count: docs.length })}
          </button>
          {showDocs && (
            <div className="mt-2 grid grid-cols-2 gap-2">
              {docs.map((x) => (
                <div key={x.id}>
                  <p className="mb-1 text-xs font-semibold text-slate-500">{x.type === 'SIM' ? 'SIM' : t('admin.profilePhoto')}</p>
                  <DocImage id={x.id} alt={`${x.type} ${d.name}`} />
                </div>
              ))}
            </div>
          )}
        </>
      )}

      <div className="mt-3 flex gap-2">
        {status !== 'APPROVED' && (
          <Button size="sm" className="flex-1" loading={review.isPending && review.variables?.status === 'APPROVED'} onClick={() => review.mutate({ status: 'APPROVED' })}>
            {t('admin.approve')}
          </Button>
        )}
        {status === 'PENDING' && (
          <Button size="sm" variant="secondary" className="flex-1 text-red-600" onClick={() => setRejecting(true)}>{t('admin.reject')}</Button>
        )}
        {status === 'APPROVED' && <BlockButton user={d} block={block} />}
        <DeleteUserButton user={d} />
      </div>
      {rejecting && (
        <RejectDialog title={`${t('admin.reject')} · ${d.name}`} loading={review.isPending} onClose={() => setRejecting(false)} onSubmit={(rejectionReason) => review.mutate({ status: 'REJECTED', rejectionReason })} />
      )}
    </li>
  );
}

// ---------------- Pelanggan ----------------

function useBlock(user) {
  const { t } = useTranslation();
  const refresh = useRefresh();
  return useMutation({
    mutationFn: () => A.setUserActive(user.id, !user.isActive),
    onSuccess: (res) => {
      refresh();
      toast(res.isActive ? t('admin.unblocked') : t('admin.blockedToast'));
    },
    onError: (e) => toast(errorText(e, t), 'error'),
  });
}

function BlockButton({ user, block }) {
  const { t } = useTranslation();
  return user.isActive ? (
    <Button size="sm" variant="ghost" className="flex-1 text-red-600" loading={block.isPending} onClick={() => askConfirm(t('admin.confirmBlock'), { tone: 'danger' }).then((ok) => ok && block.mutate())}>
      {t('admin.block')}
    </Button>
  ) : (
    <Button size="sm" variant="soft" className="flex-1" loading={block.isPending} onClick={() => block.mutate()}>
      {t('admin.unblock')}
    </Button>
  );
}

function CustomersTab() {
  const { t } = useTranslation();
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['admin', 'users', 'CUSTOMER', search], queryFn: () => A.listUsers({ role: 'CUSTOMER', q: search || undefined }) });

  return (
    <>
      <form
        className="relative mb-3"
        onSubmit={(e) => {
          e.preventDefault();
          setSearch(q.trim());
        }}
      >
        <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input className="input pl-9" type="search" value={q} onChange={(e) => setQ(e.target.value)} onBlur={() => setSearch(q.trim())} placeholder={t('admin.searchUser')} aria-label={t('admin.searchUser')} />
      </form>
      {isLoading ? (
        <ListSkeleton count={4} />
      ) : error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : data.length === 0 ? (
        <div className="card"><EmptyState icon={Users} title={t('admin.noCustomers')} /></div>
      ) : (
        <ul className="stagger card divide-y divide-slate-100 dark:divide-slate-800">
          {data.map((u) => <CustomerRow key={u.id} user={u} />)}
        </ul>
      )}
    </>
  );
}

function CustomerRow({ user: u }) {
  const { t } = useTranslation();
  const block = useBlock(u);
  return (
    <li className="flex flex-wrap items-center gap-3 px-4 py-3">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand-100 text-sm font-bold text-brand-800 dark:bg-brand-900 dark:text-brand-200">{u.name[0]}</span>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5 truncate text-sm font-semibold">
          {u.name} {!u.isActive && <Badge tone="red">{t('admin.blocked')}</Badge>}
        </p>
        {u.previouslyDeleted && (
          <p className="mt-0.5 flex items-center gap-1 text-xs text-amber-700 dark:text-amber-300" title={t('admin.previouslyDeletedHint')}>
            <History className="h-3.5 w-3.5" />
            {t('admin.previouslyDeleted')}
          </p>
        )}
        <p className="truncate text-xs text-slate-500">{u.email}{u.phone && ` · ${u.phone}`}</p>
        <div className="mt-1 flex flex-wrap gap-1">
          <Badge>{t('admin.orderCount', { count: u.orderCount })}</Badge>
          {u.documents.map((d) => (
            <Badge key={d.id} tone={DOC_TONE[d.status]}>{d.type}: {t(`docStatus.${d.status}`)}</Badge>
          ))}
        </div>
      </div>
      <div className="flex w-full gap-2 sm:w-auto">
        <div className="flex flex-1 sm:w-28 sm:flex-none">
          <BlockButton user={u} block={block} />
        </div>
        <DeleteUserButton user={u} />
      </div>
    </li>
  );
}

// ---------------- Hapus akun ----------------

/** Tombol hapus akun pelanggan / driver. Hapus = soft delete: akun tidak bisa dipakai, riwayat tetap ada. */
function DeleteUserButton({ user }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="ghost" className="shrink-0 text-red-600" onClick={() => setOpen(true)} aria-label={`${t('admin.deleteAccount')} ${user.name}`} title={t('admin.deleteAccount')}>
        <Trash2 className="h-4 w-4" />
      </Button>
      {open && <DeleteUserDialog user={user} onClose={() => setOpen(false)} />}
    </>
  );
}

function DeleteUserDialog({ user, onClose }) {
  const { t } = useTranslation();
  const refresh = useRefresh();
  const [reason, setReason] = useState('');
  const [confirm, setConfirm] = useState('');
  const del = useMutation({
    mutationFn: () => A.deleteUser(user.id, reason.trim()),
    onSuccess: () => {
      refresh();
      onClose();
      toast(t('admin.accountDeleted', { name: user.name }));
    },
  });
  const ready = confirm.trim().toUpperCase() === 'HAPUS';
  const blocking = del.error?.details?.blocking;

  return (
    <Modal
      open
      onClose={onClose}
      title={`${t('admin.deleteAccount')} · ${user.name}`}
      footer={
        <>
          <Button variant="secondary" className="flex-1" onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" form="delete-user-form" variant="danger" className="flex-1" loading={del.isPending} disabled={!ready}>
            {t('admin.deleteAccount')}
          </Button>
        </>
      }
    >
      <form
        id="delete-user-form"
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) del.mutate();
        }}
      >
        <ul className="list-disc space-y-1 rounded-xl bg-slate-50 p-3 pl-7 text-sm text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
          <li>{t('admin.deleteEffect1')}</li>
          <li>{t('admin.deleteEffect2')}</li>
          <li>{t('admin.deleteEffect3')}</li>
        </ul>
        <Field label={t('security.reason')}>
          <input className="input" maxLength={255} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t('admin.deleteReasonPlaceholder')} />
        </Field>
        <Field label={t('security.typeDelete')}>
          <input className="input uppercase" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="HAPUS" autoCapitalize="characters" autoComplete="off" />
        </Field>
        <ErrorNote error={del.error} />
        {blocking?.length > 0 && (
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 text-sm dark:divide-slate-800 dark:border-slate-700">
            {blocking.map((o) => (
              <li key={o.id} className="flex items-center justify-between gap-2 px-3 py-2">
                <span className="min-w-0">
                  <span className="block truncate font-semibold">{o.carType?.name}</span>
                  <span className="text-xs text-slate-500">{o.orderCode} · {formatDate(o.startTime)}</span>
                </span>
                <Badge tone="amber">{t(`status.${statusKey(o.status)}`)}</Badge>
              </li>
            ))}
          </ul>
        )}
      </form>
    </Modal>
  );
}

// ---------------- Akun terhapus ----------------

function DeletedTab() {
  const { t } = useTranslation();
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['admin', 'users', 'deleted', search], queryFn: () => A.listDeletedUsers(search || undefined) });

  return (
    <>
      <p className="mb-3 text-sm text-slate-500">{t('admin.deletedHint')}</p>
      <form
        className="relative mb-3"
        onSubmit={(e) => {
          e.preventDefault();
          setSearch(q.trim());
        }}
      >
        <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input className="input pl-9" type="search" value={q} onChange={(e) => setQ(e.target.value)} onBlur={() => setSearch(q.trim())} placeholder={t('admin.searchUser')} aria-label={t('admin.searchUser')} />
      </form>
      {isLoading ? (
        <ListSkeleton count={4} />
      ) : error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : data.length === 0 ? (
        <div className="card"><EmptyState icon={UserX} title={t('admin.noDeleted')} /></div>
      ) : (
        <ul className="stagger card divide-y divide-slate-100 dark:divide-slate-800">
          {data.map((u) => (
            <li key={u.id} className="flex items-start gap-3 px-4 py-3">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-slate-100 text-sm font-bold text-slate-500 dark:bg-slate-800 dark:text-slate-400">{u.name[0]}</span>
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-1.5 text-sm font-semibold">
                  <span className="truncate">{u.name}</span>
                  <Badge>{u.role === 'DRIVER' ? t('admin.driver') : t('admin.customer')}</Badge>
                </p>
                <p className="truncate text-xs text-slate-500">{u.deletedEmail}{u.phone && ` · ${u.phone}`}</p>
                <p className="mt-1 text-xs text-slate-500">
                  {u.deletedBy === 'ADMIN' ? t('admin.deletedByAdmin') : t('admin.deletedBySelf')} · {formatDate(u.deletedAt)} · {t('admin.orderCount', { count: u.orderCount })}
                </p>
                {u.deleteReason && <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{t('admin.deleteReason')}: {u.deleteReason}</p>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

// ---------- Lupa kata sandi: status email kantor + link cadangan dari admin ----------

const STATE_TONE = { ACTIVE: 'blue', USED: 'brand', REPLACED: 'slate', EXPIRED: 'slate' };
const EMAIL_TONE = { SENT: 'brand', FAILED: 'red', SIMULATED: 'amber', ADMIN: 'violet', PENDING: 'slate' };
const waLink = (phone, text) => `https://wa.me/${String(phone).replace(/\D/g, '').replace(/^0/, '62')}?text=${encodeURIComponent(text)}`;

function EmailHealth({ email }) {
  const { t } = useTranslation();
  if (!email) return null;
  const simulate = email.mode !== 'smtp';
  const bad = !simulate && email.ok === false;
  const tone = bad ? 'border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200' : simulate ? 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200' : 'border-slate-200 bg-white text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200';
  const Icon = bad || simulate ? MailWarning : MailCheck;
  return (
    <div className={`mb-3 flex items-start gap-3 rounded-xl border p-3 text-sm ${tone}`} role={bad ? 'alert' : undefined}>
      <Icon className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
      <div className="min-w-0">
        <p className="font-semibold">
          {simulate ? t('admin.reset.emailSimulate') : bad ? t('admin.reset.emailBad') : email.ok ? t('admin.reset.emailOk', { to: email.recipient }) : t('admin.reset.emailUnknown', { to: email.recipient })}
        </p>
        {bad && <p className="mt-1">{email.hint}</p>}
        {bad && <p className="mt-1 text-xs break-words opacity-80">{email.error}</p>}
        {simulate && <p className="mt-1">{t('admin.reset.emailSimulateHint')}</p>}
      </div>
    </div>
  );
}

function ResetTab() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [filter, setFilter] = useState('ALL');
  const [made, setMade] = useState(null);
  const { data, isLoading, error } = useQuery({
    queryKey: ['admin', 'reset-requests', filter],
    queryFn: () => A.listResetRequests(filter === 'FAILED' ? 'FAILED' : undefined),
    refetchInterval: 30_000,
  });
  const create = useMutation({
    mutationFn: (userId) => A.createResetLink(userId),
    onSuccess: (d) => {
      setMade(d);
      qc.invalidateQueries({ queryKey: ['admin', 'reset-requests'] });
      qc.invalidateQueries({ queryKey: ['admin', 'dashboard'] });
    },
    onError: (e) => toast(errorText(e, t), 'error'),
  });

  return (
    <>
      <p className="mb-3 text-sm text-slate-500">{t('admin.reset.hint')}</p>
      <EmailHealth email={data?.email} />
      <Segmented
        className="mb-3"
        value={filter}
        onChange={setFilter}
        options={[
          { value: 'ALL', label: t('admin.reset.filterAll') },
          { value: 'FAILED', label: data?.failed24h ? `${t('admin.reset.filterFailed')} (${data.failed24h})` : t('admin.reset.filterFailed') },
        ]}
      />
      {isLoading ? (
        <Spinner />
      ) : error ? (
        <ErrorNote error={error} />
      ) : data.items.length === 0 ? (
        <div className="card"><EmptyState icon={KeyRound} title={filter === 'FAILED' ? t('admin.reset.noFailed') : t('admin.reset.empty')} /></div>
      ) : (
        <ul className="card divide-y divide-slate-100 dark:divide-slate-800">
          {data.items.map((r) => {
            const canMake = r.user.role !== 'ADMIN' && !r.user.deleted && r.user.isActive;
            const needsAction = r.emailStatus === 'FAILED' && r.state === 'ACTIVE';
            return (
              <li key={r.id} className={`flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-start ${needsAction ? 'bg-red-50/60 dark:bg-red-950/20' : ''}`}>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-1.5 text-sm font-semibold">
                    <span className="truncate">{r.user.name}</span>
                    <Badge>{t(`admin.reset.role.${r.user.role}`)}</Badge>
                    {r.user.deleted && <Badge tone="red">{t('admin.deletedAccounts')}</Badge>}
                  </p>
                  <p className="truncate text-xs text-slate-500">{r.user.email}{r.user.phone && ` · ${r.user.phone}`}</p>
                  <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                    <span title={formatDateTime(r.createdAt)}>{timeAgo(r.createdAt)}</span>
                    <Badge tone={STATE_TONE[r.state]}>{t(`admin.reset.state.${r.state}`)}</Badge>
                    <Badge tone={EMAIL_TONE[r.emailStatus] || 'slate'}>{t(`admin.reset.email.${r.emailStatus}`, { defaultValue: r.emailStatus })}</Badge>
                  </p>
                  {r.emailStatus === 'FAILED' && r.emailError && <p className="mt-1 text-xs break-words text-red-700 dark:text-red-300">{r.emailError}</p>}
                </div>
                {canMake && (
                  <Button size="sm" variant={needsAction ? 'primary' : 'secondary'} loading={create.isPending && create.variables === r.user.id} onClick={() => create.mutate(r.user.id)}>
                    <KeyRound className="h-4 w-4" />
                    {t('admin.reset.makeLink')}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <ResetLinkModal result={made} onClose={() => setMade(null)} />
    </>
  );
}

/** Link hanya tampil sekali di sini. Setelah ditutup, buat link baru bila perlu (link lama otomatis hangus). */
function ResetLinkModal({ result, onClose }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  if (!result) return null;
  const { user, link, expiresAt, ttlMin } = result;
  const message = t('admin.reset.waText', { name: user.name, link, min: ttlMin });
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      toast(t('admin.reset.copied'));
    } catch {
      /* clipboard diblokir: link bisa disalin manual dari kotak */
    }
  };
  return (
    <Modal
      open
      onClose={() => { setCopied(false); onClose(); }}
      title={t('admin.reset.modalTitle', { name: user.name })}
      footer={<Button variant="secondary" onClick={() => { setCopied(false); onClose(); }}>{t('admin.reset.close')}</Button>}
    >
      <ol className="mb-3 list-decimal space-y-1 pl-5 text-sm text-slate-600 dark:text-slate-300">
        <li>{t('admin.reset.step1', { phone: user.phone || user.email })}</li>
        <li>{t('admin.reset.step2', { min: ttlMin })}</li>
      </ol>
      <label className="mb-1 block text-xs font-semibold text-slate-500" htmlFor="reset-link">{t('admin.reset.linkLabel')}</label>
      <input id="reset-link" className="input mb-2 font-mono text-xs" readOnly value={link} onFocus={(e) => e.target.select()} />
      <p className="mb-3 text-xs text-slate-500">{t('admin.reset.expires', { time: formatTime(expiresAt) })}</p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={copy}><Copy className="h-4 w-4" />{copied ? t('admin.reset.copied') : t('admin.reset.copy')}</Button>
        {user.phone && (
          <Button size="sm" variant="secondary" as="a" href={waLink(user.phone, message)} target="_blank" rel="noopener noreferrer">
            <MessageCircle className="h-4 w-4" />{t('admin.reset.sendWa')}
          </Button>
        )}
      </div>
      <p className="mt-3 text-xs text-slate-500">{t('admin.reset.onceNote')}</p>
    </Modal>
  );
}
