// Latar hero beranimasi yang mengikuti gerakan pengguna:
// - desktop (mouse): cahaya warna bergeser lembut mengikuti kursor di area hero;
// - layar sentuh: bergeser mengikuti gulir halaman (parallax);
// - selalu ada gerak pelan (melayang) supaya tidak kaku.
// Ringan: hanya transform di GPU, berhenti saat diam / tidak terlihat; statis bila prefers-reduced-motion.
import { useEffect, useRef } from 'react';

export function InteractiveBackdrop({ className = '' }) {
  const ref = useRef(null);

  useEffect(() => {
    const el = ref.current;
    const host = el?.parentElement;
    if (!el || !host) return undefined;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined;

    let tx = 0;
    let ty = 0;
    let x = 0;
    let y = 0;
    let raf = 0;
    let visible = true;

    const loop = () => {
      // Mengejar target perlahan (lerp) supaya gerakannya lembut, bukan menempel kaku pada kursor.
      x += (tx - x) * 0.07;
      y += (ty - y) * 0.07;
      el.style.setProperty('--mx', x.toFixed(4));
      el.style.setProperty('--my', y.toFixed(4));
      raf = Math.abs(tx - x) > 0.0005 || Math.abs(ty - y) > 0.0005 ? requestAnimationFrame(loop) : 0;
    };
    const kick = () => {
      if (!raf && visible) raf = requestAnimationFrame(loop);
    };

    const fine = window.matchMedia?.('(hover: hover) and (pointer: fine)').matches;
    const onMove = (e) => {
      const r = host.getBoundingClientRect();
      tx = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width - 0.5) * 2));
      ty = Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height - 0.5) * 2));
      kick();
    };
    const onLeave = () => {
      tx = 0;
      ty = 0;
      kick();
    };
    const onScroll = () => {
      const r = host.getBoundingClientRect();
      ty = Math.max(-1, Math.min(1, -r.top / Math.max(1, r.height)));
      tx = ty * 0.4;
      kick();
    };

    if (fine) {
      host.addEventListener('pointermove', onMove, { passive: true });
      host.addEventListener('pointerleave', onLeave);
    } else {
      window.addEventListener('scroll', onScroll, { passive: true });
      onScroll();
    }
    // Hemat baterai: hentikan saat hero tidak terlihat.
    const io = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      el.classList.toggle('ibg-paused', !visible);
      if (visible) kick();
    });
    io.observe(host);

    return () => {
      host.removeEventListener('pointermove', onMove);
      host.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('scroll', onScroll);
      io.disconnect();
      cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <div ref={ref} aria-hidden className={`interactive-bg pointer-events-none absolute inset-0 overflow-hidden ${className}`}>
      <span className="ibg-blob ibg-a" />
      <span className="ibg-blob ibg-b" />
      <span className="ibg-blob ibg-c" />
    </div>
  );
}
