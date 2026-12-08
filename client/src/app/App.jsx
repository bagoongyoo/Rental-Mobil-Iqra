import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ConfirmHost, ErrorBoundary, FormGuard, Spinner, Toaster } from '../components/ui';
import { RequireRole } from './RequireRole';
import { CustomerLayout } from './CustomerLayout';
import { HomePage } from '../features/customer/HomePage';
import { SearchPage } from '../features/customer/SearchPage';

// Halaman pelanggan selain Beranda & Cari dimuat saat dibuka, supaya kunjungan pertama ringan.
const named = (loader, name) => lazy(() => loader().then((m) => ({ default: m[name] })));
const CheckoutPage = named(() => import('../features/customer/CheckoutPage'), 'CheckoutPage');
const BookingsPage = named(() => import('../features/customer/BookingsPage'), 'BookingsPage');
const BookingDetailPage = named(() => import('../features/customer/BookingDetailPage'), 'BookingDetailPage');
const AccountPage = named(() => import('../features/customer/AccountPage'), 'AccountPage');
const DashboardPage = named(() => import('../features/customer/DashboardPage'), 'DashboardPage');
const PhotoCreditsPage = named(() => import('../features/customer/PhotoCreditsPage'), 'PhotoCreditsPage');
const LoginPage = named(() => import('../features/customer/AuthPages'), 'LoginPage');
const RegisterPage = named(() => import('../features/customer/AuthPages'), 'RegisterPage');
const PrivacyPage = named(() => import('../features/customer/LegalPages'), 'PrivacyPage');
const TermsPage = named(() => import('../features/customer/LegalPages'), 'TermsPage');
const NotFoundPage = named(() => import('../features/customer/LegalPages'), 'NotFoundPage');

// Halaman driver dari Dev 3, dimuat terpisah supaya halaman pelanggan tetap ringan.
const DriverDashboardPage = lazy(() => import('../features/driver').then((m) => ({ default: m.DriverDashboardPage })));
const DriverAttendancePage = lazy(() => import('../features/driver').then((m) => ({ default: m.DriverAttendancePage })));
const DriverRegisterPage = lazy(() => import('../features/driver').then((m) => ({ default: m.DriverRegisterPage })));
const DriverLayout = lazy(() => import('../features/driver/DriverLayout').then((m) => ({ default: m.DriverLayout })));

// Panel admin dari Dev 1 (features/admin), juga dimuat terpisah.
const AdminApp = lazy(() => import('../features/admin'));
const ForgotPasswordPage = lazy(() => import('../features/account/AccountSecurity').then((m) => ({ default: m.ForgotPasswordPage })));
const ResetPasswordPage = lazy(() => import('../features/account/AccountSecurity').then((m) => ({ default: m.ResetPasswordPage })));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      // Error 4xx (tidak ditemukan, tidak berhak, data salah) tidak akan berubah bila diulang: langsung tampilkan pesannya.
      retry: (count, error) => !(error?.status >= 400 && error.status < 500) && count < 1,
      refetchOnWindowFocus: false,
    },
  },
});

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Toaster />
        <ConfirmHost />
        <FormGuard />
        <ErrorBoundary>
        <Suspense fallback={<Spinner className="min-h-dvh items-center" />}>
          <Routes>
            <Route element={<CustomerLayout />}>
              <Route index element={<HomePage />} />
              <Route path="cari" element={<SearchPage />} />
              <Route path="kredit-foto" element={<PhotoCreditsPage />} />
              <Route path="kebijakan-privasi" element={<PrivacyPage />} />
              <Route path="syarat-ketentuan" element={<TermsPage />} />
              <Route path="masuk" element={<LoginPage />} />
              <Route path="daftar" element={<RegisterPage />} />
              <Route path="lupa-sandi" element={<ForgotPasswordPage />} />
              <Route path="atur-ulang-sandi" element={<ResetPasswordPage />} />
              <Route path="dasbor" element={<RequireRole role="CUSTOMER"><DashboardPage /></RequireRole>} />
              <Route path="pesan" element={<RequireRole role="CUSTOMER"><CheckoutPage /></RequireRole>} />
              <Route path="pesanan" element={<RequireRole role="CUSTOMER"><BookingsPage /></RequireRole>} />
              <Route path="pesanan/:id" element={<RequireRole role="CUSTOMER"><BookingDetailPage /></RequireRole>} />
              <Route path="akun" element={<RequireRole role="CUSTOMER"><AccountPage /></RequireRole>} />
              <Route path="*" element={<NotFoundPage />} />
            </Route>
            <Route path="driver" element={<DriverLayout />}>
              <Route index element={<RequireRole role="DRIVER"><DriverDashboardPage /></RequireRole>} />
              <Route path="absen" element={<RequireRole role="DRIVER"><DriverAttendancePage /></RequireRole>} />
              <Route path="daftar" element={<DriverRegisterPage />} />
              <Route path="*" element={<Navigate to="/driver" replace />} />
            </Route>
            <Route path="admin/*" element={<RequireRole role="ADMIN"><AdminApp /></RequireRole>} />
          </Routes>
        </Suspense>
        </ErrorBoundary>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
