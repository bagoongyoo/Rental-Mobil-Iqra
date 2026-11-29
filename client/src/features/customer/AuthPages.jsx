import { useEffect, useState } from 'react';
import { MailCheck, ShieldCheck } from 'lucide-react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api';
import { homeFor, useAuth } from '../../lib/auth';
import { Button, Consent, ErrorNote, Field } from '../../components/ui';
import { PhoneInput } from '../../components/ui/PhoneInput';
import { EMAIL_PATTERN, NAME_PATTERN, cleanEmail, cleanName } from '../../lib/identity';
import { PASSWORD_PATTERN } from '../../lib/password';

function AuthShell({ title, subtitle, children, footer }) {
  return (
    <div className="mx-auto flex max-w-md flex-col px-4 py-8 sm:py-14">
      <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">{title}</h1>
      <p className="mt-1 mb-6 text-sm text-slate-500">{subtitle}</p>
      <div className="card p-5">{children}</div>
      {footer && <div className="mt-5 text-center text-sm text-slate-500">{footer}</div>}
    </div>
  );
}

export function LoginPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { user, login } = useAuth();
  const [alreadyIn] = useState(() => Boolean(user)); // hanya alihkan jika sudah login sebelum membuka halaman ini
  const [form, setForm] = useState({ email: '', password: '' });
  const next = params.get('next');
  // Admin: langkah kedua (kode dikirim ke email). Berisi { challenge, sentTo, resendInSec, devCode? }.
  const [twoFactor, setTwoFactor] = useState(null);
  const finish = ({ token, user: u }) => {
    login(token, u);
    navigate(next && u.role === 'CUSTOMER' ? next : homeFor(u.role), { replace: true });
  };
  const m = useMutation({
    mutationFn: () => api('/auth/login', { method: 'POST', body: form }),
    onSuccess: ({ data }) => (data.twoFactor ? setTwoFactor(data) : finish(data)),
  });
  if (alreadyIn && user) return <Navigate to={homeFor(user.role)} replace />;
  if (twoFactor) {
    return (
      <AuthShell title={t('auth.twoFactor.title')} subtitle={t('auth.twoFactor.subtitle')}>
        <TwoFactorStep info={twoFactor} onInfo={setTwoFactor} onDone={finish} onBack={() => { setTwoFactor(null); setForm((f) => ({ ...f, password: '' })); }} />
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title={t('auth.loginTitle')}
      subtitle={t('auth.loginSubtitle')}
      footer={<>{t('auth.noAccount')} <Link to={`/daftar${next ? `?next=${encodeURIComponent(next)}` : ''}`} className="font-bold text-brand-700 dark:text-brand-400">{t('auth.registerLink')}</Link></>}
    >
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          m.mutate();
        }}
      >
        <Field label="Email"><input className="input" type="email" autoComplete="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
        <Field label={t('auth.password')}><input className="input" type="password" autoComplete="current-password" required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></Field>
        <p className="-mt-1 text-right text-sm"><Link to="/lupa-sandi" className="font-semibold text-brand-700 dark:text-brand-400">{t('security.forgotLink')}</Link></p>
        <ErrorNote error={m.error} />
        <Button type="submit" size="lg" className="w-full" loading={m.isPending}>{t('nav.login')}</Button>
      </form>
      <p className="mt-4 text-center text-xs text-slate-500">{t('auth.roleHint')}</p>
    </AuthShell>
  );
}

/** Langkah kedua login admin: isi 6 angka dari email, bisa kirim ulang setelah jeda. */
function TwoFactorStep({ info, onInfo, onDone, onBack }) {
  const { t } = useTranslation();
  const [code, setCode] = useState('');
  const [wait, setWait] = useState(info.resendInSec || 0);
  useEffect(() => {
    setWait(info.resendInSec || 0);
  }, [info]);
  useEffect(() => {
    if (wait <= 0) return;
    const id = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(id);
  }, [wait]);
  const verify = useMutation({
    mutationFn: () => api('/auth/login/verify', { method: 'POST', body: { challenge: info.challenge, code } }),
    onSuccess: ({ data }) => onDone(data),
    onError: (e) => e.status === 401 && onBack(), // tiket kedaluwarsa: kembali ke langkah 1
  });
  const resend = useMutation({
    mutationFn: () => api('/auth/login/resend', { method: 'POST', body: { challenge: info.challenge } }),
    onSuccess: ({ data }) => {
      setCode('');
      onInfo(data);
    },
  });

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        verify.mutate();
      }}
    >
      <div className="flex gap-3 rounded-xl bg-brand-50 p-3 text-sm text-brand-900 dark:bg-brand-950/50 dark:text-brand-100">
        <MailCheck className="mt-0.5 h-5 w-5 shrink-0" />
        <p>{t('auth.twoFactor.sent', { to: info.sentTo })}</p>
      </div>
      <Field label={t('auth.twoFactor.codeLabel')} hint={t('auth.twoFactor.codeHint')}>
        <input
          className="input text-center text-2xl font-bold tracking-[0.5em] tabular-nums"
          inputMode="numeric"
          autoComplete="one-time-code"
          autoFocus
          required
          pattern="\d{6}"
          maxLength={6}
          data-guard-pattern={t('auth.twoFactor.codeFormat')}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
        />
      </Field>
      {info.devCode && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">{t('auth.twoFactor.devCode', { code: info.devCode })}</p>}
      <ErrorNote error={verify.error || resend.error} />
      <Button type="submit" size="lg" className="w-full" loading={verify.isPending}><ShieldCheck className="h-5 w-5" />{t('auth.twoFactor.verify')}</Button>
      <div className="flex items-center justify-between text-sm">
        <button type="button" onClick={onBack} className="font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-white">{t('auth.twoFactor.back')}</button>
        <button type="button" disabled={wait > 0 || resend.isPending} onClick={() => resend.mutate()} className="font-semibold text-brand-700 disabled:text-slate-400 dark:text-brand-400">
          {wait > 0 ? t('auth.twoFactor.resendIn', { s: wait }) : t('auth.twoFactor.resend')}
        </button>
      </div>
    </form>
  );
}

export function RegisterPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const login = useAuth((s) => s.login);
  const [form, setForm] = useState({ name: '', email: '', phone: '', password: '' });
  const [agree, setAgree] = useState(false);
  const m = useMutation({
    mutationFn: () => api('/auth/register', { method: 'POST', body: form }),
    onSuccess: ({ data: { token, user } }) => {
      login(token, user);
      navigate(params.get('next') || '/dasbor', { replace: true });
    },
  });
  const err = m.error?.details || {};
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  return (
    <AuthShell
      title={t('auth.registerTitle')}
      subtitle={t('auth.registerSubtitle')}
      footer={<>{t('auth.haveAccount')} <Link to="/masuk" className="font-bold text-brand-700 dark:text-brand-400">{t('nav.login')}</Link></>}
    >
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          m.mutate();
        }}
      >
        {/* Nama hanya huruf & spasi; email lengkap; telepon "+62 812 2941 9850" (lib/identity) */}
        <Field label={t('auth.name')} error={err.name} hint={t('auth.nameHint')}>
          <input
            className="input"
            autoComplete="name"
            required
            minLength={2}
            maxLength={100}
            pattern={NAME_PATTERN}
            data-guard-pattern={t('validation.name')}
            value={form.name}
            onChange={(e) => setForm({ ...form, name: cleanName(e.target.value) })}
            onBlur={() => setForm((f) => ({ ...f, name: f.name.trim() }))}
          />
        </Field>
        <Field label="Email" error={err.email}>
          <input
            className="input"
            type="email"
            autoComplete="email"
            required
            pattern={EMAIL_PATTERN}
            data-guard-pattern={t('validation.emailFull')}
            value={form.email}
            onChange={(e) => setForm({ ...form, email: cleanEmail(e.target.value) })}
            placeholder="nama@email.com"
          />
        </Field>
        {/* <div>, bukan <label>: supaya klik teks label tidak membuka daftar negara */}
        <div>
          <label htmlFor="register-phone" className="field-label">{t('auth.phone')}</label>
          <PhoneInput id="register-phone" required value={form.phone} onChange={(phone) => setForm((f) => ({ ...f, phone }))} />
          {err.phone ? <span className="mt-1 block text-xs text-red-600">{err.phone}</span> : <span className="mt-1 block text-xs text-slate-500">{t('auth.phoneHint')}</span>}
        </div>
        <Field label={t('auth.password')} error={err.password} hint={t('auth.passwordHint')}><input className="input" type="password" autoComplete="new-password" required minLength={8} maxLength={100} pattern={PASSWORD_PATTERN} data-guard-pattern={t('validation.password')} value={form.password} onChange={set('password')} /></Field>
        <Consent i18nKey="legal.agreeAccount" checked={agree} onChange={setAgree} className="pt-1" />
        <ErrorNote error={m.error?.details ? null : m.error} />
        <Button type="submit" size="lg" className="w-full" loading={m.isPending}>{t('auth.registerButton')}</Button>
      </form>
    </AuthShell>
  );
}
