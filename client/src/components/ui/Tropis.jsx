// Dekorasi tema "Tropis Sulawesi": pita ornamen bermotif tenun dan ombak laut.
// Murni hiasan (aria-hidden), tanpa animasi tambahan.

/** Pita tipis bermotif tenun di paling atas header (pelanggan, admin, driver). */
export function TropicBand({ className = '' }) {
  return <div aria-hidden className={`tropis-band ${className}`} />;
}

/** Aksen batik bomba tipis di latar utama dashboard (lapisan tetap di belakang konten). */
export function BatikBackdrop() {
  return <div aria-hidden className="batik-bg" />;
}

/**
 * Ombak dua lapis di dasar hero pasir, menyambung ke pita laut di bawahnya.
 * Letakkan di dalam elemen `relative`; warna lapisan depan sama dengan `.sea-band`.
 */
export function TropicWave({ className = '' }) {
  return (
    <svg aria-hidden viewBox="0 0 1440 120" preserveAspectRatio="none" className={`tropis-wave pointer-events-none absolute inset-x-0 bottom-0 block h-12 w-full sm:h-16 lg:h-20 ${className}`}>
      <path className="tropis-wave-back" d="M0 58c120-26 240-34 360-20s240 46 360 46 240-36 360-46 240 6 360 22v60H0z" />
      <path className="tropis-wave-front" d="M0 84c140-22 260-30 380-16s230 38 350 38 250-34 370-40 220 8 340 22v32H0z" />
    </svg>
  );
}
