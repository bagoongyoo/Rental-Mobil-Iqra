// Data dashboard driver lewat TanStack Query (sama seperti bagian lain aplikasi):
// profil driver, daftar tugas sesuai filter, tugas aktif, dan foto profil privat.
// Event Socket.IO hanya menandai data basi (invalidate), TanStack Query yang memuat ulang.
import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { fetchAuthorizedAsset, getDriverTasksApi, getMyDriverProfileApi } from '../api/driverApi';
import { connectSocket } from '../../../lib/socket';
import { useAuth } from '../../../lib/auth';

// 401/403 (sesi habis, akun diblokir / belum disetujui) tidak perlu dicoba ulang.
const retry = (count, err) => ![401, 403].includes(err?.status) && count < 1;

export function useDriverDashboardData(taskFilter) {
  const qc = useQueryClient();
  const authToken = useAuth((s) => s.token);
  const setAuthUser = useAuth((s) => s.setUser);
  const enabled = Boolean(authToken);

  const profileQ = useQuery({
    queryKey: ['driver', 'profile'],
    queryFn: () => getMyDriverProfileApi().then((r) => r?.data || null),
    enabled,
    retry,
  });
  const tasksQ = useQuery({
    queryKey: ['driver', 'tasks', taskFilter],
    queryFn: () => getDriverTasksApi(taskFilter).then((r) => r?.data || []),
    enabled,
    retry,
  });
  const activeQ = useQuery({
    queryKey: ['driver', 'tasks', 'active'],
    queryFn: () => getDriverTasksApi('active').then((r) => r?.data || []),
    enabled,
    retry,
  });

  const profile = profileQ.data || null;
  const photoPath = profile?.driverProfile?.photoFilePath || null;
  const photoQ = useQuery({
    queryKey: ['driver', 'photo', photoPath],
    queryFn: () => fetchAuthorizedAsset('/drivers/me/photo'),
    enabled: enabled && Boolean(photoPath),
    staleTime: Infinity,
  });
  // Lepas ObjectURL foto lama saat diganti / halaman ditutup.
  const profilePhotoUrl = photoQ.data?.previewUrl || null;
  useEffect(() => () => profilePhotoUrl && URL.revokeObjectURL(profilePhotoUrl), [profilePhotoUrl]);

  // Nama & status di header aplikasi ikut data terbaru dari server.
  useEffect(() => {
    if (profile) setAuthUser(profile);
  }, [profile, setAuthUser]);

  // Realtime: perubahan status pesanan → muat ulang data driver.
  useEffect(() => {
    const socket = connectSocket(authToken);
    if (!socket) return undefined;
    const refresh = () => qc.invalidateQueries({ queryKey: ['driver'] });
    socket.on('order:status:update', refresh);
    socket.on('booking:updated', refresh);
    return () => {
      socket.off('order:status:update', refresh);
      socket.off('booking:updated', refresh);
    };
  }, [authToken, qc]);

  const error = profileQ.error || tasksQ.error || activeQ.error || null;
  return {
    profile,
    profilePhotoUrl,
    tasks: tasksQ.data || [],
    activeTasksPool: (taskFilter === 'active' ? tasksQ.data : activeQ.data) || [],
    loading: profileQ.isPending || tasksQ.isPending,
    fetching: profileQ.isFetching || tasksQ.isFetching || activeQ.isFetching,
    error,
    refetch: () => qc.invalidateQueries({ queryKey: ['driver'] }),
    /** Perbarui status siap jalan di cache tanpa memuat ulang semuanya. */
    setDriverProfile: (driverProfile) =>
      qc.setQueryData(['driver', 'profile'], (prev) => (prev ? { ...prev, driverProfile } : prev)),
  };
}
