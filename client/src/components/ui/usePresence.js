import { useEffect, useState } from 'react';

const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * Menahan elemen tetap tampil sebentar setelah ditutup supaya animasi keluar sempat berjalan.
 * → { mounted, closing }: render bila `mounted`, beri kelas animasi keluar bila `closing`.
 */
export function usePresence(open, ms = 160) {
  const [mounted, setMounted] = useState(open);
  useEffect(() => {
    if (open) {
      setMounted(true);
      return undefined;
    }
    if (reducedMotion()) {
      setMounted(false);
      return undefined;
    }
    const id = setTimeout(() => setMounted(false), ms);
    return () => clearTimeout(id);
  }, [open, ms]);
  return { mounted: open || mounted, closing: !open && mounted };
}
