// Akun admin: profil singkat dan ganti kata sandi (pakai kata sandi lama).
// Lupa kata sandi ada di halaman masuk (/lupa-sandi). Akun admin tidak bisa dihapus dari aplikasi.
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { ShieldCheck } from 'lucide-react';
import { useAuth } from '../../lib/auth';
import { ChangePasswordCard } from '../account/AccountSecurity';
import { PageHeader } from './ui';

export function AdminAccountPage() {
  const { t } = useTranslation();
  const user = useAuth((s) => s.user);

  return (
    <div className="max-w-xl">
      <PageHeader title={t('admin.nav.account')} subtitle={t('admin.accountSub')} />
      <section className="card mb-4 flex items-center gap-3 p-4">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-brand-100 text-lg font-bold text-brand-800 dark:bg-brand-900 dark:text-brand-200">
          {user?.name?.[0] || 'A'}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold text-slate-900 dark:text-white">{user?.name}</p>
          <p className="truncate text-sm text-slate-500">{user?.email}</p>
          <p className="truncate text-xs text-slate-500">{user?.phone || t('admin.noPhone')}</p>
        </div>
        <span className="flex items-center gap-1 rounded-full bg-slate-900 px-2 py-0.5 text-[11px] font-bold tracking-wide text-white uppercase dark:bg-white dark:text-slate-900">
          <ShieldCheck className="h-3.5 w-3.5" />
          Admin
        </span>
      </section>

      <ChangePasswordCard />

      <p className="mt-4 text-sm text-slate-500">
        {t('admin.forgotHint')}{' '}
        <Link to="/lupa-sandi" className="font-semibold text-brand-700 dark:text-brand-400">{t('security.forgotLink')}</Link>
      </p>
      <p className="mt-2 text-sm text-slate-500">{t('admin.adminNotDeletable')}</p>
    </div>
  );
}
