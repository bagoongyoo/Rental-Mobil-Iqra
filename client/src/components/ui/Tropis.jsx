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

const reduceMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * Nilai scroll yang "menyusul" pelan (lerp) lalu diteruskan ke `apply(cur)` tiap frame.
 * Berhenti sendiri saat sudah diam; tidak berjalan bila prefers-reduced-motion.
 */
function useSmoothScroll(apply) {
  const applyRef = useRef(apply);
  applyRef.current = apply;
  useEffect(() => {
    if (reduceMotion()) return undefined;
    let target = window.scrollY;
    let cur = target;
    let raf = 0;
    const paint = () => {
      cur += (target - cur) * 0.1; // lembut, tidak patah-patah
      applyRef.current(cur);
      raf = Math.abs(target - cur) > 0.2 ? requestAnimationFrame(paint) : 0;
    };
    const onScroll = () => {
      target = window.scrollY;
      if (!raf) raf = requestAnimationFrame(paint);
    };
    applyRef.current(cur);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(raf);
    };
  }, []);
}

// Gelombang berulang (periodik) selebar 2x layar, supaya bisa digeser tanpa celah.
const SPAN = 2880;
const BACK_PERIOD = 720;
const FRONT_PERIOD = 960;
const crest = (y, amp, period) => {
  let d = `M0 ${y} Q${period / 4} ${y - amp} ${period / 2} ${y}`;
  for (let x = period; x <= SPAN; x += period / 2) d += ` T${x} ${y}`;
  return d;
};
// Isi ombak dibuat lebih dalam dari kotak svg (V140) supaya tepi bawahnya selalu penuh.
const BACK_D = `${crest(58, 34, BACK_PERIOD)} V140 H0Z`;
const FRONT_D = `${crest(84, 26, FRONT_PERIOD)} V140 H0Z`;
const BACK_FOAM = crest(58, 34, BACK_PERIOD);
const FRONT_FOAM = crest(84, 26, FRONT_PERIOD);
// Percikan air di atas puncak ombak depan (diulang tiap periode agar tetap mulus saat digeser).
const SPRAY = [];
for (let x0 = 0; x0 < SPAN; x0 += FRONT_PERIOD) {
  SPRAY.push([x0 + 210, 64, 3.2], [x0 + 236, 58, 2], [x0 + 258, 66, 2.6], [x0 + 196, 56, 1.6], [x0 + 700, 92, 2.4], [x0 + 724, 86, 1.6]);
}

/**
 * Ombak dua lapis dengan buih terkoyak & percikan. Saat halaman di-scroll, lapisan bergeser
 * berlawanan arah (depan lebih cepat) sambil sedikit naik-turun, seperti ombak bergulung.
 * Taruh TEPAT SETELAH hero (bukan di dalamnya): komponen membungkus diri dengan wadah setinggi 0
 * sehingga ombak menutup dasar hero dan menumpuk 1px ke blok di bawahnya (tanpa garis celah).
 * variant "sea": lapisan depan sewarna pita laut (`.sea-band`) di bawahnya (beranda).
 * variant "shore": lapisan depan sewarna latar halaman (dasbor pelanggan).
 */
export function TropicWave({ variant = 'sea', className = '' }) {
  const backRef = useRef(null);
  const frontRef = useRef(null);

  useSmoothScroll((cur) => {
    const back = -((cur * 0.7) % BACK_PERIOD);
    const front = -(FRONT_PERIOD - ((cur * 1.25) % FRONT_PERIOD));
    const bobBack = Math.sin(cur / 140 + 1) * 4;
    const bobFront = Math.sin(cur / 110) * 5;
    backRef.current?.setAttribute('transform', `translate(${back.toFixed(2)} ${bobBack.toFixed(2)})`);
    frontRef.current?.setAttribute('transform', `translate(${front.toFixed(2)} ${bobFront.toFixed(2)})`);
  });

  return (
    <div aria-hidden className="relative z-0 h-0">
      <svg viewBox="0 0 1440 120" preserveAspectRatio="none" className={`tropis-wave tropis-wave--${variant} pointer-events-none absolute inset-x-0 -bottom-px block h-12 w-full sm:h-16 lg:h-20 ${className}`}>
        <g ref={backRef}>
          <path className="tropis-wave-back" d={BACK_D} />
          <path className="tropis-foam tropis-foam-back" d={BACK_FOAM} />
        </g>
        <g ref={frontRef} transform={`translate(${-FRONT_PERIOD} 0)`}>
          <path className="tropis-wave-front" d={FRONT_D} />
          <path className="tropis-foam tropis-foam-front" d={FRONT_FOAM} />
          <g className="tropis-spray">
            {SPRAY.map(([x, y, r]) => <circle key={`${x}-${y}`} cx={x} cy={y} r={r} />)}
          </g>
        </g>
      </svg>
    </div>
  );
}

/**
 * Gradasi biru lembut di bawah pita laut, menyatu ke latar halaman. Makin panjang
 * saat halaman di-scroll ke bawah. Taruh di dalam elemen `relative` (pita laut), di belakang konten.
 */
export function SeaFade() {
  const ref = useRef(null);
  useSmoothScroll((cur) => {
    const p = Math.min(1, Math.max(0, cur / 320));
    const el = ref.current;
    if (!el) return;
    // Hanya panjangnya yang berubah; bagian atas selalu pekat agar menyambung mulus dengan pita laut.
    el.style.transform = `scaleY(${(0.45 + 0.95 * p).toFixed(3)})`;
  });
  return <div ref={ref} aria-hidden className="sea-fade" />;
}
