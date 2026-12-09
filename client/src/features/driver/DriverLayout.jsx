// Kerangka halaman driver (Dev 3 — Light Mode lembut & Dark Mode Pine-Obsidian + Luminous Mint):
// header ringkas (logo, bahasa, tema), floating pill dock di HP, sidebar bersih di desktop.
import { Link, Outlet, useLocation, useNavigate } from 'react-router';
import { Suspense, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { History, ListChecks, LogOut, ScanFace, UserRound } from 'lucide-react';
import { ErrorBoundary, InteractiveBackdrop, LangToggle, Logo, SlidingIndicator, Spinner, ThemeToggle, TropicBand, BatikBackdrop } from '../../components/ui';
import { useAuth } from '../../lib/auth';
import { disconnectSocket } from '../../lib/socket';
import './driverTheme.css';

export function useDriverLogout() {
  const logout = useAuth((s) => s.logout);
  const navigate = useNavigate();
  return () => {
    disconnectSocket();
    logout();
    navigate('/driver/daftar', { replace: true });
  };
}

export function DriverLayout() {
  const { t } = useTranslation();
  const { pathname, search } = useLocation();
  const isHistory = new URLSearchParams(search).get('tab') === 'history';
  const sideRef = useRef(null);
  const dockRef = useRef(null);
  const navKey = `${pathname}${search}`;
  const user = useAuth((s) => s.user);
  const isDriver = user?.role === 'DRIVER';
  const logout = useDriverLogout();

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  const items = [
    {
      to: '/driver',
      end: true,
      icon: ListChecks,
      label: t('driver.nav.tasks'),
      matches: (path) => path === '/driver' && !isHistory,
    },
    {
      to: '/driver/absen',
      end: false,
      icon: ScanFace,
      label: t('driver.nav.attendance'),
      matches: (path) => path.startsWith('/driver/absen'),
    },
    {
      to: '/driver?tab=history',
      end: true,
      icon: History,
      label: t('driver.nav.history'),
      matches: (path) => path === '/driver' && isHistory,
    },
    {
      to: '/driver/daftar',
      end: false,
      icon: UserRound,
      label: t('driver.nav.profile'),
      matches: (path) => path.startsWith('/driver/daftar'),
    },
  ];

  return (
    <div className="driver-theme relative isolate min-h-dvh bg-[#FDF8EA] text-[#13261D] md:flex dark:bg-[#0B140F] dark:text-[#F9F3E3]">
      {/* Latar beranimasi di belakang konten, mengikuti kursor / gulir */}
      <BatikBackdrop />
      <InteractiveBackdrop variant="page" />
      {/* Sidebar layar lebar (hanya saat sudah masuk sebagai driver) */}
      {isDriver && (
        <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col border-r border-[#EAE3D4] bg-white md:flex dark:border-white/[0.08] dark:bg-[#111A15]">
          <TropicBand />
          <div className="flex min-h-16 items-center justify-center gap-2 px-4 py-2">
            <Logo to="/driver" imgClassName="h-8 w-auto" />
            <span className="shrink-0 rounded-full border border-[#E0D8C5] bg-[#F5EFDF] px-2.5 py-0.5 text-[10px] font-bold tracking-wider text-[#1B4B35] uppercase dark:border-transparent dark:bg-[#E5DECD] dark:text-[#121C17]">
              Driver
            </span>
          </div>

          <nav ref={sideRef} className="relative flex-1 space-y-1.5 overflow-y-auto px-3.5 py-3">
            <SlidingIndicator containerRef={sideRef} selector='a[aria-current="page"]' watch={navKey} className="rounded-full bg-[#22352B] shadow-xs dark:bg-[#E5DECD]" />
            {items.map((n) => {
              const active = n.matches(pathname);
              return (
                <Link
                  key={n.to}
                  to={n.to}
                  aria-current={active ? 'page' : undefined}
                  className={`btn-press nav-item relative flex items-center gap-3 rounded-full px-4 py-2.5 text-sm font-bold ${
                    active
                      ? 'text-[#FFFFFF] dark:text-[#121C17]'
                      : 'text-[#676655] hover:bg-[#F5EFDF] hover:text-[#13261D] dark:text-[#A69A80] dark:hover:bg-white/[0.06] dark:hover:text-white'
                  }`}
                >
                  <n.icon className="h-4.5 w-4.5" />
                  {n.label}
                </Link>
              );
            })}
          </nav>

          <div className="border-t border-[#EAE3D4] p-3.5 dark:border-white/[0.08]">
            <div className="flex items-center gap-1">
              <LangToggle />
              <ThemeToggle up align="left" />
              <button
                onClick={logout}
                className="ml-auto grid h-10 w-10 place-items-center rounded-full text-[#676655] transition hover:bg-[#F5EFDF] hover:text-[#13261D] dark:text-[#A69A80] dark:hover:bg-white/[0.08] dark:hover:text-white"
                aria-label={t('driver.nav.logout')}
                title={t('driver.nav.logout')}
              >
                <LogOut className="h-4.5 w-4.5" />
              </button>
            </div>
            <p className="truncate px-2 pt-1.5 text-xs font-medium text-[#777665] dark:text-[#988D73]">{user?.name}</p>
          </div>
        </aside>
      )}

      <div className="relative min-w-0 flex-1">
        <header
          className={`sticky top-0 z-[1000] border-b border-[#EAE3D4]/90 bg-sand-50/90 backdrop-blur-md dark:border-white/[0.08] dark:bg-[#0B140F]/85 ${
            isDriver ? 'md:hidden' : ''
          }`}
        >
          <TropicBand />
          <div className="flex h-14 items-center gap-2 px-4">
          <Logo to={isDriver ? '/driver' : '/'} small />
          <span className="rounded-full border border-[#E0D8C5] bg-[#F5EFDF] px-2.5 py-0.5 text-[10px] font-bold tracking-wider text-[#1B4B35] uppercase dark:border-transparent dark:bg-[#E5DECD] dark:text-[#121C17]">
            Driver
          </span>
          <div className="ml-auto flex items-center">
            <LangToggle />
            <ThemeToggle />
          </div>
          </div>
        </header>

        <main className={`mx-auto max-w-3xl px-4 pt-4 md:px-8 md:pt-8 ${isDriver ? 'pb-28 md:pb-12' : 'pb-10'}`}>
          <ErrorBoundary resetKey={pathname}>
            <Suspense fallback={<Spinner className="min-h-[50dvh] items-center" />}>
              <div key={pathname} className="page-enter">
                <Outlet />
              </div>
            </Suspense>
          </ErrorBoundary>
        </main>

        {/* Navigasi bawah HP: dock kaca mengambang (Light: putih, Dark: obsidian), indikator aktif beranimasi */}
        {isDriver && (
          <div className="pointer-events-none fixed inset-x-0 bottom-0 z-[1000] flex justify-center px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:hidden">
            <nav
              ref={dockRef}
              aria-label="Navigasi driver"
              className="pointer-events-auto relative grid w-full max-w-md grid-cols-4 gap-1 rounded-[1.75rem] border border-[#E3DDCD] bg-white/95 p-1.5 shadow-[0_12px_30px_rgba(16,52,42,0.14)] backdrop-blur-xl dark:border-white/12 dark:bg-[#1A231E]/95 dark:shadow-[0_14px_34px_rgba(4,12,9,0.45)]"
            >
              <SlidingIndicator containerRef={dockRef} selector='a[aria-current="page"]' watch={navKey} className="rounded-[1.3rem] bg-[#22352B] shadow-xs dark:bg-[#E5DECD]" />
              {items.map((n) => {
                const active = n.matches(pathname);
                return (
                  <Link
                    key={n.to}
                    to={n.to}
                    aria-current={active ? 'page' : undefined}
                    className={`btn-press nav-item relative flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-[1.3rem] text-[11px] font-bold ${
                      active
                        ? 'text-[#FFFFFF] dark:text-[#121C17]'
                        : 'text-[#676655] hover:text-[#13261D] dark:text-[#B0A489] dark:hover:text-white'
                    }`}
                  >
                    <n.icon className="nav-icon h-[18px] w-[18px]" />
                    <span>{n.label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>
        )}
      </div>
    </div>
  );
}
