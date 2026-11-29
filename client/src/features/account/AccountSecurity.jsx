// Keamanan akun bersama untuk semua peran (dipindahkan dari versi Dev 2):
// ganti kata sandi dengan kode verifikasi (email / WhatsApp) dan halaman lupa kata sandi.
// Server: /api/account (server/src/modules/account).
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { KeyRound, Mail, MessageCircle, FlaskConical } from 'lucide-react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { Button, ErrorNote, Field, Segmented, toast } from '../../components/ui';
import { PASSWORD_PATTERN } from '../../lib/password';

/** Hitung mundur detik (untuk tombol "kirim ulang"). */
function useCountdown() {
  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (left <= 0) return undefined;
    const id = setTimeout(() => setLeft((s) => s - 1), 1000);
    return () => clearTimeout(id);
  }, [left]);
  return [left, setLeft];
}

/** Pilih saluran + tombol kirim kode. `send(channel)` mengembalikan data dari server. */
export function OtpSender({ send, disabledWhatsapp, sent, onSent }) {
  const { t } = useTranslation();
  const [channel, setChannel] = useState('EMAIL');
  const [left, setLeft] = useCountdown();
  const m = useMutation({
    mutationFn: () => send(channel),
    onSuccess: (info) => {
      setLeft(info.resendInSec || 60);
      onSent(info);
    },
    // Server menolak kirim ulang terlalu cepat: ikuti sisa waktunya.
    onError: (err) => {
      if (err?.details?.retryAfter) setLeft(Number(err.details.retryAfter));
    },
  });
  const waiting = Boolean(m.error?.details?.retryAfter);

  return (
    <div className="space-y-2">
      <span className="field-label">{t('security.sendVia')}</span>
      <Segmented
        className="w-full"
        value={channel}
        onChange={setChannel}
        options={[
          { value: 'EMAIL', label: <span className="flex items-center justify-center gap-1.5"><Mail className="h-4 w-4" />Email</span> },
          { value: 'WHATSAPP', label: <span className="flex items-center justify-center gap-1.5"><MessageCircle className="h-4 w-4" />WhatsApp</span> },
        ]}
      />
      {channel === 'WHATSAPP' && disabledWhatsapp && <p className="text-xs text-amber-700 dark:text-amber-300">{t('security.noPhone')}</p>}
      <Button
        type="button"
        variant={sent ? 'secondary' : 'primary'}
        className="w-full"
        loading={m.isPending}
        disabled={left > 0 || (channel === 'WHATSAPP' && disabledWhatsapp)}
        onClick={() => m.mutate()}
      >
        {left > 0 ? t('security.resendIn', { s: left }) : sent ? t('security.resend') : t('security.sendCode')}
      </Button>
      {!waiting && <ErrorNote error={m.error} />}
    </div>
  );
}

/** Info "kode dikirim ke ..." + kode uji saat server dalam mode simulasi. */
export function OtpSentNote({ info }) {
  const { t } = useTranslation();
  if (!info) return null;
  return (
    <div className="space-y-2">
      <p className="rounded-lg bg-brand-50 px-3 py-2 text-xs text-brand-900 dark:bg-brand-950/50 dark:text-brand-200">
        {info.sentTo ? t('security.sentTo', { to: info.sentTo, min: info.expiresInMin }) : t('security.sentGeneric', { min: info.expiresInMin })}
      </p>
      {info.devCode && (
        <p className="flex items-start gap-2 rounded-lg border border-dashed border-amber-400 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
          <FlaskConical className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            {t('security.devCode')} <b className="font-mono text-sm tracking-widest">{info.devCode}</b>
          </span>
        </p>
      )}
    </div>
  );
}

const codeInputProps = {
  inputMode: 'numeric',
  autoComplete: 'one-time-code',
  pattern: '\\d{6}',
  maxLength: 6,
  className: 'input font-mono text-lg tracking-[0.4em]',
  placeholder: '••••••',
};

const MIN_PASSWORD = 8;

/** Kartu ganti kata sandi untuk pengguna yang sudah masuk (dipakai di panel admin; bisa dipakai peran lain). */
export function ChangePasswordCard() {
  const { t } = useTranslation();
  const { user, login } = useAuth();
  const [info, setInfo] = useState(null);
  const [f, setF] = useState({ code: '', newPassword: '', confirm: '' });
  const mismatch = f.confirm && f.confirm !== f.newPassword;
  const save = useMutation({
    mutationFn: () => api('/account/password', { method: 'POST', body: { code: f.code, newPassword: f.newPassword } }),
    onSuccess: ({ data }) => {
      // Token lama tidak berlaku lagi; simpan token baru supaya perangkat ini tetap masuk.
      login(data.token, data.user || user);
      toast(t('security.changed'));
      setInfo(null);
      setF({ code: '', newPassword: '', confirm: '' });
    },
  });
  const err = save.error?.details || {};

  return (
    <section className="card space-y-3 p-4">
      <div>
        <h2 className="flex items-center gap-2 font-bold text-slate-900 dark:text-white">
          <KeyRound className="h-4 w-4 text-brand-600" />
          {t('security.changeTitle')}
        </h2>
        <p className="mt-0.5 text-sm text-slate-500">{t('security.changeText')}</p>
      </div>
      <OtpSender
        send={(channel) => api('/account/password/otp', { method: 'POST', body: { channel } }).then((r) => r.data)}
        disabledWhatsapp={!user?.phone}
        sent={Boolean(info)}
        onSent={setInfo}
      />
      <OtpSentNote info={info} />
      {info && (
        <form
          className="space-y-3 border-t border-dashed border-slate-200 pt-3 dark:border-slate-700"
          onSubmit={(e) => {
            e.preventDefault();
            if (!mismatch) save.mutate();
          }}
        >
          <Field label={t('security.code')} error={err.code && save.error.message}>
            <input {...codeInputProps} required value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.replace(/\D/g, '') })} />
          </Field>
          <Field label={t('security.newPassword')} error={err.newPassword} hint={t('security.passwordHint')}>
            <input className="input" type="password" autoComplete="new-password" required minLength={MIN_PASSWORD} maxLength={100} pattern={PASSWORD_PATTERN} data-guard-pattern={t('validation.password')} value={f.newPassword} onChange={(e) => setF({ ...f, newPassword: e.target.value })} />
          </Field>
          <Field label={t('security.confirmPassword')} error={mismatch ? t('security.mismatch') : null}>
            <input className="input" type="password" autoComplete="new-password" required value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })} />
          </Field>
          <ErrorNote error={err.code || err.newPassword ? null : save.error} />
          <p className="text-xs text-slate-500">{t('security.otherDevices')}</p>
          <Button type="submit" className="w-full" loading={save.isPending} disabled={Boolean(mismatch)}>
            {t('security.savePassword')}
          </Button>
        </form>
      )}
    </section>
  );
}

/** Halaman /lupa-sandi: kirim kode ke email/WhatsApp akun, lalu buat kata sandi baru. Untuk semua peran. */
export function ForgotPasswordPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [info, setInfo] = useState(null);
  const [f, setF] = useState({ code: '', newPassword: '', confirm: '' });
  const mismatch = f.confirm && f.confirm !== f.newPassword;
  const reset = useMutation({
    mutationFn: () => api('/account/forgot-password/reset', { method: 'POST', body: { email, code: f.code, newPassword: f.newPassword } }),
    onSuccess: (r) => {
      toast(r.message);
      navigate('/masuk', { replace: true });
    },
  });
  const err = reset.error?.details || {};
  const validEmail = /^\S+@\S+\.\S+$/.test(email);

  return (
    <div className="mx-auto flex max-w-md flex-col px-4 py-8 sm:py-14">
      <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">{t('security.forgotTitle')}</h1>
      <p className="mt-1 mb-6 text-sm text-slate-500">{t('security.forgotText')}</p>
      <div className="card space-y-3 p-5">
        <Field label="Email">
          <input className="input" type="email" autoComplete="email" required value={email} disabled={Boolean(info)} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        {validEmail && (
          <OtpSender
            send={(channel) => api('/account/forgot-password/otp', { method: 'POST', body: { email, channel } }).then((r) => r.data)}
            sent={Boolean(info)}
            onSent={setInfo}
          />
        )}
        <OtpSentNote info={info} />
        {info && (
          <form
            className="space-y-3 border-t border-dashed border-slate-200 pt-3 dark:border-slate-700"
            onSubmit={(e) => {
              e.preventDefault();
              if (!mismatch) reset.mutate();
            }}
          >
            <Field label={t('security.code')} error={err.code && reset.error.message}>
              <input {...codeInputProps} required value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.replace(/\D/g, '') })} />
            </Field>
            <Field label={t('security.newPassword')} error={err.newPassword} hint={t('security.passwordHint')}>
              <input className="input" type="password" autoComplete="new-password" required minLength={MIN_PASSWORD} maxLength={100} pattern={PASSWORD_PATTERN} data-guard-pattern={t('validation.password')} value={f.newPassword} onChange={(e) => setF({ ...f, newPassword: e.target.value })} />
            </Field>
            <Field label={t('security.confirmPassword')} error={mismatch ? t('security.mismatch') : null}>
              <input className="input" type="password" autoComplete="new-password" required value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })} />
            </Field>
            <ErrorNote error={err.code || err.newPassword ? null : reset.error} />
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
