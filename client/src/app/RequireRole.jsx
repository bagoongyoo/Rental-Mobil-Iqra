import { useEffect } from 'react';
import { Navigate, useLocation } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { homeFor, useAuth } from '../lib/auth';
import { Spinner } from '../components/ui';

/**
 * Halaman khusus peran tertentu. Belum login -> ke halaman masuk lalu kembali ke sini.
 *
 * Peran yang tersimpan di browser bisa diubah pengguna, jadi sebelum halaman peran dibuka
 * peran dicek ulang ke server (GET /auth/me). Server tetap menolak data yang bukan haknya;
 * pengecekan ini memastikan tampilan admin/driver juga tidak terbuka untuk peran lain.
 */
export function RequireRole({ role, children }) {
  const { token, user, setUser } = useAuth();
  const location = useLocation();
  const me = useQuery({
    queryKey: ['auth-me', token],
    queryFn: () => api('/auth/me').then((r) => r.data.user),
    enabled: !!token,
    staleTime: 5 * 60_000,
    retry: false,
  });

  // Samakan data di browser dengan server (mis. peran/nama berubah atau diubah manual).
  useEffect(() => {
    if (me.data && user && (me.data.role !== user.role || me.data.name !== user.name)) setUser({ ...user, ...me.data });
  }, [me.data, user, setUser]);

  if (!token || !user) return <Navigate to={`/masuk?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  if (me.isPending) return <Spinner className="min-h-[60dvh] items-center" />;
  // Gagal karena jaringan (mis. driver sedang offline): pakai peran tersimpan; data tetap dijaga server.
  const realRole = me.data?.role ?? user.role;
  if (realRole !== role) return <Navigate to={homeFor(realRole)} replace />;
  return children;
}
