import { NavLink, Outlet, Link, useLocation } from 'react-router';
import { Suspense, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Home, LayoutDashboard, ReceiptText, UserRound, LogIn } from 'lucide-react';
import { ErrorBoundary, Logo, ThemeToggle, LangToggle, Spinner, TropicBand, BatikBackdrop } from '../components/ui';
import { useSite } from '../lib/site';
import { waLink } from '../features/customer/palu';
import { homeFor, useAuth } from '../lib/auth';

export function CustomerLayout() {
  const { t } = useTranslation();
  const user = useAuth((s) => s.user);
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  const isCustomer = user?.role === 'CUSTOMER';
  // Menu Pesanan (daftar & detail) di HP: footer disembunyikan supaya tidak mengganggu; ruang navigasi bawah tetap ada.
  const hideFooterMobile = pathname.startsWith('/pesanan');
  const site = useSite();

  // Pelanggan yang sudah masuk mendapat menu Dasbor. Item terakhir (Akun/Masuk) hanya tampil di navigasi bawah HP.
  const nav = [
    { to: '/', icon: Home, label: t('nav.home'), end: true },
    ...(isCustomer ? [{ to: '/dasbor', icon: LayoutDashboard, label: t('nav.dashboard') }] : []),
    { to: '/pesanan', icon: ReceiptText, label: t('nav.bookings') },
    { to: isCustomer ? '/akun' : '/masuk', icon: isCustomer ? UserRound : LogIn, label: isCustomer ? t('nav.account') : t('nav.login') },
  ];

  // Menu aktif untuk penanda geser (sama dengan aturan NavLink: Beranda harus persis "/").
  const activeIndex = nav.findIndex((n) => (n.end ? pathname === n.to : pathname === n.to || pathname.startsWith(`${n.to}/`)));

  return (
    <div className="relative isolate flex min-h-dvh flex-col">
      <BatikBackdrop />
      <header className="sticky top-0 z-[1000] border-b border-slate-200/70 bg-sand-50/90 backdrop-blur-md dark:border-slate-800 dark:bg-slate-950/85">
        <TropicBand />
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-2 px-4 sm:h-16">
          <Logo />
          <nav className="ml-8 hidden items-center gap-1 md:flex">
            {nav.slice(0, -1).map((n) => (
              <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => `rounded-lg px-3 py-2 text-sm font-semibold ${isActive ? 'text-brand-700 dark:text-brand-400' : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'}`}>
                {n.label}
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto flex items-center">
            <LangToggle />
            <ThemeToggle />
            {user ? (
              <Link to={isCustomer ? '/akun' : homeFor(user.role)} className="ml-1 hidden items-center gap-2 rounded-xl py-1.5 pr-3 pl-1.5 text-sm font-semibold hover:bg-slate-100 md:flex dark:hover:bg-slate-800">
                <span className="grid h-7 w-7 place-items-center rounded-full bg-brand-100 text-xs font-bold text-brand-800 dark:bg-brand-900 dark:text-brand-200">{user.name[0]}</span>
                {user.name.split(' ')[0]}
              </Link>
            ) : (
              <Link to="/masuk" className="ml-1 hidden h-10 items-center rounded-full bg-brand-700 px-5 text-sm font-semibold text-white hover:bg-brand-800 md:flex">
                {t('nav.login')}
              </Link>
            )}
          </div>
        </div>
      </header>

      <main className={`flex-1 ${hideFooterMobile ? 'pb-24 md:pb-0' : ''}`}>
        <ErrorBoundary resetKey={pathname}>
          <Suspense fallback={<Spinner className="min-h-[50dvh] items-center" />}>
            <div key={pathname} className="page-enter">
              <Outlet />
            </div>
          </Suspense>
        </ErrorBoundary>
      </main>

      {/* Di HP ada ruang bawah untuk navigasi bawah (pb-24). */}
      <footer className={`${hideFooterMobile ? 'hidden md:block' : ''} border-t border-slate-200 bg-white pt-8 pb-24 text-sm text-slate-500 md:pb-8 dark:border-slate-800 dark:bg-slate-950`}>
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 md:flex-row md:flex-wrap md:items-center md:justify-between">
          <Logo small />
          <div className="space-y-1">
            <p>© {new Date().getFullYear()} {site.name} · {t('footer.tagline')}</p>
            <nav className="flex flex-wrap gap-x-4 gap-y-1">
              <Link to="/syarat-ketentuan" className="hover:underline">{t('footer.terms')}</Link>
              <Link to="/kebijakan-privasi" className="hover:underline">{t('footer.privacy')}</Link>
              <Link to="/kredit-foto" className="hover:underline">{t('credits.link')}</Link>
              {site.whatsapp && <a href={waLink(site.whatsapp)} target="_blank" rel="noreferrer" className="hover:underline">WhatsApp</a>}
              {site.email && <a href={`mailto:${site.email}`} className="hover:underline">{site.email}</a>}
            </nav>
          </div>
          <Link to="/driver/daftar" className="font-semibold text-brand-700 hover:underline dark:text-brand-400">{t('footer.becomeDriver')}</Link>
        </div>
      </footer>

      {/* Navigasi bawah untuk HP: satu penanda (garis atas + latar lembut di belakang ikon) bergeser ke menu aktif */}
      <nav className="fixed inset-x-0 bottom-0 z-[1000] border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden dark:border-slate-800 dark:bg-slate-950/95">
        <div className={`relative grid ${nav.length === 4 ? 'grid-cols-4' : 'grid-cols-3'}`}>
          <span
            aria-hidden
            className={`nav-slider pointer-events-none absolute inset-y-0 left-0 flex justify-center ${activeIndex < 0 ? 'opacity-0' : 'opacity-100'}`}
            style={{ width: `${100 / nav.length}%`, transform: `translateX(${Math.max(0, activeIndex) * 100}%)` }}
          >
            <span className="absolute top-0 h-[3px] w-8 rounded-b-full bg-brand-600" />
            <span className="absolute top-2.5 h-7 w-12 rounded-full bg-brand-50 dark:bg-brand-900/50" />
          </span>
          {nav.map((n) => (
            <NavLink key={n.label} to={n.to} end={n.end} className={({ isActive }) => `btn-press nav-item relative flex flex-col items-center gap-0.5 pt-2.5 pb-2 text-[11px] font-semibold ${isActive ? 'text-brand-700 dark:text-brand-400' : 'text-slate-500 active:text-slate-700'}`}>
              <span className="grid h-7 w-12 place-items-center rounded-full">
                <n.icon className="nav-icon h-5 w-5" />
              </span>
              {n.label}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
}
