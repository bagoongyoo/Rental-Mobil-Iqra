import { useQuery } from '@tanstack/react-query';
import { api } from './api';

// Info publik website (nama, WhatsApp admin, email, alamat), diatur di server/.env (SITE_*).
const FALLBACK = { name: 'Rental Mobil Iqra', whatsapp: '', email: '', address: '', hours: '' };

export function useSite() {
  const { data } = useQuery({
    queryKey: ['site'],
    queryFn: () => api('/site').then((r) => r.data),
    staleTime: 10 * 60_000,
  });
  return data || FALLBACK;
}
