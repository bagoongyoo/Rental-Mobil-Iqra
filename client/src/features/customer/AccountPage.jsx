import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { LogOut, ShieldCheck } from 'lucide-react';
import { myDocuments } from '../../lib/adapters';
import { api } from '../../lib/api';
import { NAME_PATTERN, cleanName } from '../../lib/identity';
import { useAuth } from '../../lib/auth';
import { usePrefs } from '../../lib/prefs';
import { Button, ErrorNote, Field, Segmented, toast } from '../../components/ui';
import { PhoneInput } from '../../components/ui/PhoneInput';
import { DocumentUpload } from './DocumentUpload';

export function AccountPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const { theme, setTheme, lang, setLang } = usePrefs();
  const docsQ = useQuery({ queryKey: ['my-docs'], queryFn: myDocuments });
  const docs = Object.fromEntries((docsQ.data || []).map((d) => [d.type, d]));

  useEffect(() => {
    if (window.location.hash === '#dokumen') document.getElementById('dokumen')?.scrollIntoView();
  }, []);

  return (
    <div className="mx-auto max-w-2xl space-y-4 px-4 py-4 sm:py-6">
      <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">{t('account.title')}</h1>

      <ProfileForm />

      <section id="dokumen" className="card scroll-mt-20 p-4">
        <h2 className="flex items-center gap-2 font-bold text-slate-900 dark:text-white"><ShieldCheck className="h-4 w-4 text-brand-600" />{t('account.documents')}</h2>
        <p className="mt-1 mb-3 text-sm text-slate-500">{t('account.documentsText')}</p>
        <div className="space-y-2">
          <DocumentUpload type="KTP" doc={docs.KTP} />
          <DocumentUpload type="SIM" doc={docs.SIM} />
        </div>
      </section>

      <section className="card space-y-4 p-4">
        <h2 className="font-bold text-slate-900 dark:text-white">{t('prefs.title')}</h2>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-semibold">{t('prefs.language')}</span>
          <Segmented sliding value={lang} onChange={setLang} options={[{ value: 'id', label: 'Indonesia' }, { value: 'en', label: 'English' }]} />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-semibold">{t('prefs.theme')}</span>
          <Segmented sliding value={theme} onChange={setTheme} options={['light', 'dark', 'system'].map((v) => ({ value: v, label: t(`prefs.${v}`) }))} />
        </div>
      </section>

      <Button
        variant="ghost"
        className="w-full !text-red-600 dark:!text-red-400"
        onClick={() => {
          logout();
          navigate('/');
        }}
      >
        <LogOut className="h-4 w-4" /> {t('nav.logout')}
      </Button>

    </div>
  );
}

/** Ubah nama, telepon, dan alamat (PATCH /api/profile). Email hanya ditampilkan. */
function ProfileForm() {
  const { t } = useTranslation();
  const { token, user, setUser } = useAuth();
  const qc = useQueryClient();
  const initial = { name: user.name || '', phone: user.phone || '', address: user.address || '' };
  const [form, setForm] = useState(initial);
  // Data akun berubah dari tempat lain (mis. sinkron dari server): ikuti selama belum ada isian yang diubah.
  const [base, setBase] = useState(initial);
  if (base.name !== initial.name || base.phone !== initial.phone || base.address !== initial.address) {
    setBase(initial);
    if (form.name.trim() === base.name && form.phone === base.phone && form.address.trim() === base.address) setForm(initial);
  }
  const dirty = form.name.trim() !== initial.name || form.phone !== initial.phone || form.address.trim() !== initial.address;
  const m = useMutation({
    mutationFn: () => api('/profile', { method: 'PATCH', body: { name: form.name.trim(), phone: form.phone, address: form.address.trim() } }),
    onSuccess: ({ data }) => {
      setUser({ ...user, ...data.user });
      // Samakan cache /auth/me (RequireRole) supaya data lama tidak menimpa profil baru.
      qc.setQueryData(['auth-me', token], (old) => (old ? { ...old, ...data.user } : old));
      setForm({ name: data.user.name || '', phone: data.user.phone || '', address: data.user.address || '' });
      toast(t('account.profileSaved'), 'success');
    },
  });
  const err = m.error?.details || {};

  return (
    <section className="card p-4">
      <h2 className="font-bold text-slate-900 dark:text-white">{t('account.profile')}</h2>
      <p className="mt-1 mb-3 text-sm text-slate-500">{t('account.profileText')}</p>
      <form
        className="grid gap-3 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (dirty) m.mutate();
        }}
      >
        <Field label={t('auth.name')} error={err.name}>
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
        {/* <div>, bukan <label>: supaya klik teks label tidak membuka daftar negara */}
        <div>
          <label htmlFor="profile-phone" className="field-label">{t('auth.phone')}</label>
          <PhoneInput id="profile-phone" required value={form.phone} onChange={(phone) => setForm((f) => ({ ...f, phone }))} />
          {err.phone && <span className="mt-1 block text-xs text-red-600">{err.phone}</span>}
        </div>
        <Field label={t('account.address')} error={err.address} hint={t('account.addressHint')} className="sm:col-span-2">
          <textarea className="input" rows={2} maxLength={255} autoComplete="street-address" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
        </Field>
        <Field label="Email" hint={t('account.emailLocked')} className="sm:col-span-2">
          <input className="input" value={user.email} disabled />
        </Field>
        <div className="sm:col-span-2">
          <ErrorNote error={m.error?.details ? null : m.error} />
          <div className="flex items-center justify-end gap-3">
            {!dirty && !m.isPending && <span className="text-xs text-slate-500">{t('account.noChanges')}</span>}
            <Button type="submit" disabled={!dirty} loading={m.isPending}>{t('account.saveProfile')}</Button>
          </div>
        </div>
      </form>
    </section>
  );
}
