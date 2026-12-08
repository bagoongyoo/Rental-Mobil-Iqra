// Dekorasi tema "Tropis Sulawesi": pita ornamen bermotif tenun, batik bomba, dan ombak laut.
// Murni hiasan (aria-hidden).
import { useEffect, useRef } from 'react';

/** Pita tipis bermotif tenun di paling atas header (pelanggan, admin, driver). */
export function TropicBand({ className = '' }) {
  return <div aria-hidden className={`tropis-band ${className}`} />;
}

/** Aksen batik bomba tipis di latar utama dashboard (lapisan tetap di belakang konten). */
export function BatikBackdrop() {
  return <div aria-hidden className="batik-bg" />;
}

// Gelombang berulang (periodik) selebar 2x layar, supaya bisa digeser tanpa celah.
const BACK_PERIOD = 720;
const FRONT_PERIOD = 960;
const wavePath = (y, amp, period, bottom) => {
  let d = `M0 ${y} Q${period / 4} ${y - amp} ${period / 2} ${y}`;
  for (let x = period; x <= 2880; x += period / 2) d += ` T${x} ${y}`;
  return `${d} V${bottom} H0Z`;
};
const BACK_D = wavePath(60, 30, BACK_PERIOD, 120);
const FRONT_D = wavePath(86, 22, FRONT_PERIOD, 120);

/**
 * Ombak dua lapis di dasar hero pasir. Saat halaman di-scroll ke bawah, kedua lapisan bergeser
 * pelan ke arah berlawanan (lapisan depan lebih cepat) seperti ombak bergulung.
 * variant "sea": lapisan depan menyatu dengan pita laut (`.sea-band`) di bawahnya (beranda).
 * variant "shore": lapisan depan menyatu dengan latar halaman (dasbor pelanggan).
 * Letakkan di dalam elemen `relative`. Diam bila prefers-reduced-motion.
 */
export function TropicWave({ variant = 'sea', className = '' }) {
  const backRef = useRef(null);
  const frontRef = useRef(null);

  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined;
    let target = window.scrollY;
    let cur = target;
    let raf = 0;
    const paint = () => {
      cur += (target - cur) * 0.12; // menyusul pelan: lembut, tidak patah-patah
      const back = -((cur * 0.35) % BACK_PERIOD);
      const front = -(FRONT_PERIOD - ((cur * 0.6) % FRONT_PERIOD));
      backRef.current?.setAttribute('transform', `translate(${back.toFixed(2)} 0)`);
      frontRef.current?.setAttribute('transform', `translate(${front.toFixed(2)} 0)`);
      raf = Math.abs(target - cur) > 0.3 ? requestAnimationFrame(paint) : 0;
    };
    const onScroll = () => {
      target = window.scrollY;
      if (!raf) raf = requestAnimationFrame(paint);
    };
    paint();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <svg aria-hidden viewBox="0 0 1440 120" preserveAspectRatio="none" className={`tropis-wave tropis-wave--${variant} pointer-events-none absolute inset-x-0 bottom-0 block h-12 w-full sm:h-16 lg:h-20 ${className}`}>
      <path ref={backRef} className="tropis-wave-back" d={BACK_D} />
      <path ref={frontRef} className="tropis-wave-front" d={FRONT_D} transform={`translate(${-FRONT_PERIOD} 0)`} />
    </svg>
  );
}
