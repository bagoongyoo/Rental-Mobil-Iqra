// Keamanan akun bersama untuk semua peran (admin, pelanggan, driver):
// - ganti kata sandi saat sudah masuk (pakai kata sandi lama)
// - /lupa-sandi: permintaan dikirim ke email kantor, admin meneruskan link sementara ke pemilik akun
// - /atur-ulang-sandi#token=...: buat kata sandi baru dari link itu (sekali pakai, berlaku 30 menit)
// Server: /api/account (server/src/modules/account).
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, FlaskConical, KeyRound, MessageCircle } from 'lucide-react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useSite } from '../../lib/site';
import { waLink } from '../customer/palu';
import { Button, ErrorNote, Field, Spinner, toast } from '../../components/ui';
import { PASSWORD_PATTERN } from '../../lib/password';

const MIN_PASSWORD = 8;

/** Kolom kata sandi baru + ulangi. `f` = { newPassword, confirm }. */
function NewPasswordFields({ f, setF, error }) {
  const { t } = useTranslation();
  const mismatch = f.confirm && f.confirm !== f.newPassword;
  return (
    <>
      <Field label={t('security.newPassword')} error={error} hint={t('security.passwordHint')}>
        <input className="input" type="password" autoComplete="new-password" required minLength={MIN_PASSWORD} maxLength={100} pattern={PASSWORD_PATTERN} data-guard-pattern={t('validation.password')} value={f.newPassword} onChange={(e) => setF({ ...f, newPassword: e.target.value })} />
      </Field>
      <Field label={t('security.confirmPassword')} error={mismatch ? t('security.mismatch') : null}>
        <input className="input" type="password" autoComplete="new-password" required value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })} />
      </Field>
    </>
  );
}

/** Kartu ganti kata sandi untuk pengguna yang sudah masuk (dipakai di panel admin; bisa dipakai peran lain). */
export function ChangePasswordCard() {
  const { t } = useTranslation();
  const { user, login } = useAuth();
  const empty = { oldPassword: '', newPassword: '', confirm: '' };
  const [f, setF] = useState(empty);
  const mismatch = f.confirm && f.confirm !== f.newPassword;
  const save = useMutation({
    mutationFn: () => api('/account/password', { method: 'POST', body: { oldPassword: f.oldPassword, newPassword: f.newPassword } }),
    onSuccess: ({ data }) => {
      // Token lama tidak berlaku lagi; simpan token baru supaya perangkat ini tetap masuk.
      login(data.token, data.user || user);
      toast(t('security.changed'));
      setF(empty);
    },
  });
  const err = save.error?.details || {};

  return (
    <section className="card p-4">
      <h2 className="flex items-center gap-2 font-bold text-slate-900 dark:text-white">
        <KeyRound className="h-4 w-4 text-brand-600" />
        {t('security.changeTitle')}
      </h2>
      <p className="mt-0.5 mb-3 text-sm text-slate-500">{t('security.changeText')}</p>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!mismatch) save.mutate();
        }}
      >
        <Field label={t('security.oldPassword')} error={err.oldPassword}>
          <input className="input" type="password" autoComplete="current-password" required value={f.oldPassword} onChange={(e) => setF({ ...f, oldPassword: e.target.value })} />
        </Field>
        <NewPasswordFields f={f} setF={setF} error={err.newPassword} />
        <ErrorNote error={err.oldPassword || err.newPassword ? null : save.error} />
        <p className="text-xs text-slate-500">{t('security.otherDevices')}</p>
        <Button type="submit" className="w-full" loading={save.isPending} disabled={Boolean(mismatch)}>
          {t('security.savePassword')}
        </Button>
      </form>
    </section>
  );
}

/** Halaman /lupa-sandi: kirim permintaan ke admin. Link dikirim ke email kantor, bukan ke peminta. */
export function ForgotPasswordPage() {
  const { t } = useTranslation();
  const site = useSite();
  const [email, setEmail] = useState('');
  const send = useMutation({
    mutationFn: () => api('/account/forgot-password', { method: 'POST', body: { email } }),
  });
  const done = send.data;

  return (
    <div className="mx-auto flex max-w-md flex-col px-4 py-8 sm:py-14">
      <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">{t('security.forgotTitle')}</h1>
      <p className="mt-1 mb-6 text-sm text-slate-500">{t('security.forgotText')}</p>
      <div className="card space-y-3 p-5">
        {done ? (
          <>
            <p className="flex items-start gap-2 rounded-lg bg-brand-50 px-3 py-2.5 text-sm text-brand-900 dark:bg-brand-950/50 dark:text-brand-200">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{t('security.requestSent', { min: done.data?.expiresInMin || 30 })}</span>
            </p>
            {site.whatsapp && (
              <Button as="a" href={waLink(site.whatsapp, t('security.waMessage', { email }))} target="_blank" rel="noreferrer" className="w-full !bg-[#25D366] !text-slate-950 hover:!bg-[#1ebe5b]">
                <MessageCircle className="mr-1.5 h-4 w-4" />
                {t('security.contactAdmin')}
              </Button>
            )}
            {done.data?.devLink && (
              <p className="flex items-start gap-2 rounded-lg border border-dashed border-amber-400 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
                <FlaskConical className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  {t('security.devLink')}{' '}
                  <a href={done.data.devLink} className="font-semibold break-all underline">{t('security.openLink')}</a>
                </span>
              </p>
            )}
          </>
        ) : (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              send.mutate();
            }}
          >
            <Field label="Email" error={send.error?.details?.email}>
              <input className="input" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <ErrorNote error={send.error?.details?.email ? null : send.error} />
            <Button type="submit" size="lg" className="w-full" loading={send.isPending}>
              {t('security.sendRequest')}
            </Button>
          </form>
        )}
      </div>
      <p className="mt-5 text-center text-sm text-slate-500">
        <Link to="/masuk" className="font-bold text-brand-700 dark:text-brand-400">
          {t('security.backToLogin')}
        </Link>
      </p>
    </div>
  );
}

/** Ambil token dari bagian # alamat, lalu hapus dari bilah alamat supaya tidak tersimpan di riwayat. */
function useTokenFromHash() {
  const [token] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get('token') || '');
  useEffect(() => {
    if (window.location.hash) window.history.replaceState(null, '', window.location.pathname);
  }, []);
  return token;
}

/** Halaman /atur-ulang-sandi#token=...: buat kata sandi baru dari link yang diteruskan admin. */
export function ResetPasswordPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const token = useTokenFromHash();
  const [f, setF] = useState({ newPassword: '', confirm: '' });
  const mismatch = f.confirm && f.confirm !== f.newPassword;
  const check = useQuery({
    queryKey: ['reset-token', token],
    queryFn: () => api('/account/reset-password/check', { method: 'POST', body: { token } }).then((r) => r.data),
    enabled: Boolean(token),
    retry: false,
    staleTime: Infinity,
  });
  const reset = useMutation({
    mutationFn: () => api('/account/reset-password', { method: 'POST', body: { token, newPassword: f.newPassword } }),
    onSuccess: (r) => {
      toast(r.message);
      navigate('/masuk', { replace: true });
    },
  });
  const err = reset.error?.details || {};
  const invalid = !token || check.isError || err.token;

  return (
    <div className="mx-auto flex max-w-md flex-col px-4 py-8 sm:py-14">
      <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">{t('security.resetTitle')}</h1>
      <div className="card mt-6 space-y-3 p-5">
        {invalid ? (
          <>
            <ErrorNote error={{ message: t('security.linkInvalid') }} />
            <Button as={Link} to="/lupa-sandi" variant="secondary" className="w-full">
              {t('security.requestAgain')}
            </Button>
          </>
        ) : check.isPending ? (
          <Spinner />
        ) : (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (!mismatch) reset.mutate();
            }}
          >
            <p className="text-sm text-slate-600 dark:text-slate-300">{t('security.resetFor', { name: check.data.name, email: check.data.email })}</p>
            <NewPasswordFields f={f} setF={setF} error={err.newPassword} />
            <ErrorNote error={err.newPassword ? null : reset.error} />
            <p className="text-xs text-slate-500">{t('security.otherDevices')}</p>
            <Button type="submit" size="lg" className="w-full" loading={reset.isPending} disabled={Boolean(mismatch)}>
              {t('security.savePassword')}
            </Button>
          </form>
        )}
      </div>
      <p className="mt-5 text-center text-sm text-slate-500">
        <Link to="/masuk" className="font-bold text-brand-700 dark:text-brand-400">
          {t('security.backToLogin')}
        </Link>
      </p>
    </div>
  );
}
