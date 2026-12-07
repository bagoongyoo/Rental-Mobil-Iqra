// Latar beranimasi yang mengikuti gerakan pengguna:
// - desktop (mouse): cahaya warna bergeser mengikuti kursor + sorot cahaya kecil yang menyusul kursor;
// - layar sentuh: bergeser mengikuti gulir halaman (parallax);
// - selalu ada gerak melayang supaya tidak kaku.
// variant "hero": di dalam bagian hero berwarna (beranda, dasbor pelanggan), mengikuti kursor di area itu.
// variant "page": latar seluruh halaman dashboard admin/driver (warna lebih lembut, di belakang konten).
// Ringan: hanya transform di GPU, berhenti saat diam / tidak terlihat; statis bila prefers-reduced-motion.
import { useEffect, useRef } from 'react';

export function InteractiveBackdrop({ variant = 'hero', className = '' }) {
  const ref = useRef(null);
  const page = variant === 'page';

  useEffect(() => {
    const el = ref.current;
    const host = page ? window : el?.parentElement;
    if (!el || !host) return undefined;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined;

    let tx = 0;
    let ty = 0;
    let x = 0;
    let y = 0;
    let px = 0.5; // posisi sorot cahaya (0..1)
    let py = 0.5;
    let tpx = 0.5;
    let tpy = 0.5;
    let raf = 0;
    let visible = true;

    const loop = () => {
      // Menyusul target perlahan (lerp): lembut, tidak menempel kaku pada kursor.
      x += (tx - x) * 0.09;
      y += (ty - y) * 0.09;
      px += (tpx - px) * 0.14;
      py += (tpy - py) * 0.14;
      el.style.setProperty('--mx', x.toFixed(4));
      el.style.setProperty('--my', y.toFixed(4));
      el.style.setProperty('--px', `${(px * 100).toFixed(2)}%`);
      el.style.setProperty('--py', `${(py * 100).toFixed(2)}%`);
      const moving = Math.abs(tx - x) + Math.abs(ty - y) + Math.abs(tpx - px) + Math.abs(tpy - py) > 0.001;
      raf = moving ? requestAnimationFrame(loop) : 0;
    };
    const kick = () => {
      if (!raf && visible) raf = requestAnimationFrame(loop);
    };
    const rect = () => (page ? { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight } : el.parentElement.getBoundingClientRect());

    const fine = window.matchMedia?.('(hover: hover) and (pointer: fine)').matches;
    const onMove = (e) => {
      const r = rect();
      const nx = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
      const ny = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
      tx = (nx - 0.5) * 2;
      ty = (ny - 0.5) * 2;
      tpx = nx;
      tpy = ny;
      el.classList.add('ibg-active');
      kick();
    };
    const onLeave = () => {
      tx = 0;
      ty = 0;
      el.classList.remove('ibg-active');
      kick();
    };
    const onScroll = () => {
      if (page) {
        const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
        ty = (window.scrollY / max - 0.5) * 2;
      } else {
        const r = el.parentElement.getBoundingClientRect();
        ty = Math.max(-1, Math.min(1, -r.top / Math.max(1, r.height)));
      }
      tx = ty * 0.5;
      kick();
    };

    const target = page ? window : el.parentElement;
    if (fine) {
      target.addEventListener('pointermove', onMove, { passive: true });
      (page ? document.documentElement : target).addEventListener('pointerleave', onLeave);
    } else {
      window.addEventListener('scroll', onScroll, { passive: true });
      onScroll();
    }
    // Hemat baterai: hentikan saat tidak terlihat (hero tergulir keluar / tab disembunyikan).
    const io = page
      ? null
      : new IntersectionObserver(([entry]) => {
          visible = entry.isIntersecting;
          el.classList.toggle('ibg-paused', !visible);
          if (visible) kick();
        });
    io?.observe(el.parentElement);

    return () => {
      target.removeEventListener('pointermove', onMove);
      (page ? document.documentElement : target).removeEventListener('pointerleave', onLeave);
      window.removeEventListener('scroll', onScroll);
      io?.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [page]);

  return (
    <div
      ref={ref}
      aria-hidden
      className={`interactive-bg ${page ? 'ibg-page fixed' : 'absolute'} pointer-events-none inset-0 overflow-hidden ${className}`}
    >
      <span className="ibg-blob ibg-a" />
      <span className="ibg-blob ibg-b" />
      <span className="ibg-blob ibg-c" />
      <span className="ibg-spot" />
    </div>
  );
}
