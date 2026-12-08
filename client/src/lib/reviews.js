// Rating & ulasan + unduh invoice PDF (Dev 2).
import { useQuery } from '@tanstack/react-query';
import { api, apiBlob } from './api';

/** Rata-rata tiap tipe mobil: { [carTypeId]: { average, count } } (publik, di-cache 5 menit). */
export function useReviewSummary() {
  return useQuery({
    queryKey: ['review-summary'],
    queryFn: () => api('/reviews/summary', { auth: false }).then((r) => r.data || {}),
    staleTime: 5 * 60_000,
  });
}

export const carTypeReviews = (carTypeId) => api(`/reviews/car-types/${carTypeId}`, { auth: false }).then((r) => r.data);
export const submitReview = (body) => api('/reviews', { method: 'POST', body });

/** Unduh invoice + perjanjian sewa (PDF) dengan token, lalu simpan sebagai file. */
export async function downloadInvoice(orderId, orderCode) {
  const blob = await apiBlob(`/invoices/${orderId}`);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Invoice-${orderCode || orderId}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
