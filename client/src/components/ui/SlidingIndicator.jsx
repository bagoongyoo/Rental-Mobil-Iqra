// Penanda yang bergeser ke elemen aktif di dalam sebuah wadah (menu samping, navigasi bawah, tab).
// Wadah harus `position: relative`. Elemen aktif dicari dengan `selector` (mis. a[aria-current="page"]),
// diukur ulang saat `watch` berubah atau ukuran wadah/elemen berubah. Posisi pertama tanpa animasi.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

export function SlidingIndicator({ containerRef, selector, watch, className = '', speed = 'nav' }) {
  const selfRef = useRef(null);
  const [box, setBox] = useState(null);
  const [animate, setAnimate] = useState(false);

  useLayoutEffect(() => {
    // Wadah = induk penanda ini. (Ref wadah dari luar belum terpasang saat efek anak berjalan pertama kali.)
    const wrap = selfRef.current?.parentElement || containerRef?.current;
    if (!wrap) return undefined;
    const measure = () => {
      const el = wrap.querySelector(selector);
      const next = el ? { left: el.offsetLeft, top: el.offsetTop, width: el.offsetWidth, height: el.offsetHeight } : null;
      // Hindari render ulang bila posisi tidak berubah (ResizeObserver juga terpicu oleh penanda sendiri).
      setBox((prev) => (prev && next && prev.left === next.left && prev.top === next.top && prev.width === next.width && prev.height === next.height ? prev : next));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(wrap);
    [...wrap.children].filter((c) => c.getAttribute('aria-hidden') !== 'true').forEach((c) => ro.observe(c));
    return () => ro.disconnect();
  }, [containerRef, selector, watch]);

  useEffect(() => {
    if (!box || animate) return undefined;
    const id = requestAnimationFrame(() => setAnimate(true));
    return () => cancelAnimationFrame(id);
  }, [box, animate]);

  return (
    <span
      ref={selfRef}
      aria-hidden
      className={`pointer-events-none absolute top-0 left-0 ${animate ? (speed === 'tab' ? 'slide-ind-tab' : 'slide-ind-nav') : ''} ${box ? 'opacity-100' : 'opacity-0'} ${className}`}
      style={box ? { width: box.width, height: box.height, transform: `translate3d(${box.left}px, ${box.top}px, 0)` } : undefined}
    />
  );
}
