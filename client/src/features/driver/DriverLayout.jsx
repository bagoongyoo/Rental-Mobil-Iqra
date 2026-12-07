// Kerangka halaman driver (Dev 3 — Light Mode lembut & Dark Mode Pine-Obsidian + Luminous Mint):
// header ringkas (logo, bahasa, tema), floating pill dock di HP, sidebar bersih di desktop.
import { Link, Outlet, useLocation, useNavigate } from 'react-router';
import { Suspense, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { History, ListChecks, LogOut, ScanFace, UserRound } from 'lucide-react';
import { ErrorBoundary, LangToggle, Logo, Spinner, ThemeToggle } from '../../components/ui';
import { useAuth } from '../../lib/auth';
import { usePrefs } from '../../lib/prefs';
import { disconnectSocket } from '../../lib/socket';
import './driverTheme.css';

const DRIVER_INIT_LIGHT_KEY = 'iqra-driver-init-light-token';

export function useDriverLogout() {
  const logout = useAuth((s) => s.logout);
  const navigate = useNavigate();
  return () => {
    try {
      sessionStorage.removeItem(DRIVER_INIT_LIGHT_KEY);
    } catch {
      /* abaikan bila sessionStorage diblokir */
    }
    disconnectSocket();
    logout();
    navigate('/driver/daftar', { replace: true });
  };
}

export function DriverLayout() {
  const { t } = useTranslation();
  const { pathname, search } = useLocation();
  const isHistory = new URLSearchParams(search).get('tab') === 'history';
  const user = useAuth((s) => s.user);
  const token = useAuth((s) => s.token);
  const isDriver = user?.role === 'DRIVER';
  const logout = useDriverLogout();

  // Pastikan setiap sesi login baru driver selalu dimulai di Light Mode
  // (driver tetap bisa mengganti tema secara manual setelah masuk).
  useEffect(() => {
    if (!isDriver || !token) return;
    try {
      if (sessionStorage.getItem(DRIVER_INIT_LIGHT_KEY) !== token) {
        usePrefs.getState().setTheme('light');
        sessionStorage.setItem(DRIVER_INIT_LIGHT_KEY, token);
      }
    } catch {
      usePrefs.getState().setTheme('light');
    }
  }, [isDriver, token]);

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
    <div className="driver-theme min-h-dvh bg-[#F5F6F4] text-[#102620] md:flex dark:bg-[#0F1211] dark:text-[#EEF5F1]">
      {/* Sidebar layar lebar (hanya saat sudah masuk sebagai driver) */}
      {isDriver && (
        <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col border-r border-[#E0E5E2] bg-white md:flex dark:border-white/[0.08] dark:bg-[#141917]">
          <div className="flex h-16 items-center gap-2 px-5">
            <Logo to="/driver" small />
            <span className="rounded-full border border-[#CFDCD5] bg-[#EBF1EE] px-2.5 py-0.5 text-[10px] font-bold tracking-wider text-[#124B3B] uppercase dark:border-transparent dark:bg-[#D6E2DC] dark:text-[#121C19]">
              Driver
            </span>
          </div>

          <nav className="flex-1 space-y-1.5 overflow-y-auto px-3.5 py-3">
            {items.map((n) => {
              const active = n.matches(pathname);
              return (
                <Link
                  key={n.to}
                  to={n.to}
                  aria-current={active ? 'page' : undefined}
                  className={`btn-press flex items-center gap-3 rounded-full px-4 py-2.5 text-sm font-bold transition ${
                    active
                      ? 'bg-[#1F352E] text-[#FFFFFF] shadow-xs dark:bg-[#D6E2DC] dark:text-[#121C19]'
                      : 'text-[#546B63] hover:bg-[#ECF0EE] hover:text-[#102620] dark:text-[#8CA198] dark:hover:bg-white/[0.06] dark:hover:text-white'
                  }`}
                >
                  <n.icon className="h-4.5 w-4.5" />
                  {n.label}
                </Link>
              );
            })}
          </nav>

          <div className="border-t border-[#E0E5E2] p-3.5 dark:border-white/[0.08]">
            <div className="flex items-center gap-1">
              <LangToggle />
              <ThemeToggle />
              <button
                onClick={logout}
                className="ml-auto grid h-10 w-10 place-items-center rounded-full text-[#546B63] transition hover:bg-[#ECF0EE] hover:text-[#102620] dark:text-[#8CA198] dark:hover:bg-white/[0.08] dark:hover:text-white"
                aria-label={t('driver.nav.logout')}
                title={t('driver.nav.logout')}
              >
                <LogOut className="h-4.5 w-4.5" />
              </button>
            </div>
            <p className="truncate px-2 pt-1.5 text-xs font-medium text-[#647B73] dark:text-[#7E948B]">{user?.name}</p>
          </div>
        </aside>
      )}

      <div className="min-w-0 flex-1">
        <header
          className={`sticky top-0 z-[1000] flex h-14 items-center gap-2 border-b border-[#E0E5E2]/90 bg-white/85 px-4 backdrop-blur-md dark:border-white/[0.08] dark:bg-[#0F1211]/85 ${
            isDriver ? 'md:hidden' : ''
          }`}
        >
          <Logo to={isDriver ? '/driver' : '/'} small />
          <span className="rounded-full border border-[#CFDCD5] bg-[#EBF1EE] px-2.5 py-0.5 text-[10px] font-bold tracking-wider text-[#124B3B] uppercase dark:border-transparent dark:bg-[#D6E2DC] dark:text-[#121C19]">
            Driver
          </span>
          <div className="ml-auto flex items-center">
            <LangToggle />
            <ThemeToggle />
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
              aria-label="Navigasi driver"
              className="pointer-events-auto grid w-full max-w-md grid-cols-4 gap-1 rounded-[1.75rem] border border-[#D8DFDC] bg-white/95 p-1.5 shadow-[0_12px_30px_rgba(16,52,42,0.14)] backdrop-blur-xl dark:border-white/12 dark:bg-[#1B2220]/95 dark:shadow-[0_14px_34px_rgba(4,12,9,0.45)]"
            >
              {items.map((n) => {
                const active = n.matches(pathname);
                return (
                  <Link
                    key={n.to}
                    to={n.to}
                    aria-current={active ? 'page' : undefined}
                    className={`btn-press relative flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-[1.3rem] text-[11px] font-bold transition-colors ${
                      active
                        ? 'bg-[#1F352E] text-[#FFFFFF] shadow-xs dark:bg-[#D6E2DC] dark:text-[#121C19]'
                        : 'text-[#546B63] hover:text-[#102620] dark:text-[#96ABA2] dark:hover:text-white'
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
