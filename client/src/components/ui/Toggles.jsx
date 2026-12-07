import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Check, Moon, Sun, Monitor } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { usePrefs } from '../../lib/prefs';
import { usePresence } from './usePresence';

const THEMES = [
  { value: 'light', icon: Sun },
  { value: 'dark', icon: Moon },
  { value: 'system', icon: Monitor },
];

/** Tombol tema: membuka menu kecil Terang / Gelap / Ikuti perangkat. Default: Terang. */
export function ThemeToggle({ className = '', up = false, align = 'right' }) {
  const { t } = useTranslation();
  const theme = usePrefs((s) => s.theme);
  const setTheme = usePrefs((s) => s.setTheme);
  const [open, setOpen] = useState(false);
  const presence = usePresence(open);
  const ref = useRef(null);
  const menuId = useId();
  const Icon = (THEMES.find((x) => x.value === theme) || THEMES[0]).icon;
  const label = `${t('prefs.theme')}: ${t(`prefs.${theme}`)}`;

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => !ref.current?.contains(e.target) && setOpen(false);
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const choose = (value) => {
    setTheme(value);
    setOpen(false);
  };

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={label}
        title={label}
        className={`btn-press grid h-10 w-10 place-items-center rounded-xl text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 ${open ? 'bg-slate-100 dark:bg-slate-800' : ''} ${className}`}
      >
        <Icon key={theme} className="anim-pop h-5 w-5" />
      </button>
      {presence.mounted && (
        <div
          id={menuId}
          role="menu"
          aria-label={t('prefs.theme')}
          className={`${presence.closing ? 'dropdown-out pointer-events-none' : 'dropdown-pop dropdown-items'} ${up ? 'bottom-full mb-2' : 'top-full mt-2'} ${align === 'left' ? 'left-0' : 'right-0'} ${up ? (align === 'left' ? 'origin-bottom-left' : 'origin-bottom-right') : align === 'left' ? 'origin-top-left' : 'origin-top-right'} absolute z-[1100] w-48 rounded-2xl border border-slate-200 bg-white p-1.5 text-slate-700 shadow-xl shadow-slate-900/10 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200`}
        >
          {THEMES.map((o) => {
            const active = theme === o.value;
            return (
              <button
                key={o.value}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                onClick={() => choose(o.value)}
                className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm transition-colors ${
                  active ? 'bg-brand-700 font-bold text-white' : 'font-medium hover:bg-brand-50 hover:text-brand-800 dark:hover:bg-brand-950 dark:hover:text-brand-200'
                }`}
              >
                <o.icon className="h-4 w-4 shrink-0" />
                <span className="flex-1">{t(`prefs.${o.value}`)}</span>
                {active && <Check className="h-4 w-4 shrink-0" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function LangToggle({ className = '' }) {
  const lang = usePrefs((s) => s.lang);
  const setLang = usePrefs((s) => s.setLang);
  return (
    <button
      onClick={() => setLang(lang === 'id' ? 'en' : 'id')}
      className={`h-10 rounded-xl px-2.5 text-sm font-bold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 ${className}`}
      aria-label={lang === 'id' ? 'Switch to English' : 'Ganti ke Bahasa Indonesia'}
    >
      <span key={lang} className="anim-pop inline-block">{lang === 'id' ? 'ID' : 'EN'}</span>
    </button>
  );
}

/**
 * Pilihan segmen (tab kecil). sliding: sorotan putih bergeser ke pilihan aktif
 * (sama halusnya dengan pilihan Dengan driver / Lepas kunci di beranda).
 */
export function Segmented({ value, onChange, options, className = '', sliding = false }) {
  const wrapRef = useRef(null);
  const [pill, setPill] = useState(null); // { left, width } posisi sorotan
  const [animate, setAnimate] = useState(false); // posisi pertama dipasang tanpa animasi

  useLayoutEffect(() => {
    if (!sliding) return undefined;
    const wrap = wrapRef.current;
    const measure = () => {
      const active = wrap?.querySelector('[aria-selected="true"]');
      if (active) setPill({ left: active.offsetLeft, width: active.offsetWidth });
    };
    measure();
    // Ukuran tab bisa berubah (mis. label berganti bahasa): ukur ulang saat wadah atau tab berubah ukuran.
    const ro = new ResizeObserver(measure);
    ro.observe(wrap);
    wrap.querySelectorAll('[role="tab"]').forEach((el) => ro.observe(el));
    return () => ro.disconnect();
  }, [sliding, value, options.length]);

  useEffect(() => {
    if (!sliding || !pill || animate) return undefined;
    const id = requestAnimationFrame(() => setAnimate(true));
    return () => cancelAnimationFrame(id);
  }, [sliding, pill, animate]);

  return (
    <div ref={wrapRef} className={`relative inline-flex rounded-xl bg-slate-100 p-1 dark:bg-slate-800 ${className}`} role="tablist">
      {sliding && pill && (
        <span
          aria-hidden
          className={`pointer-events-none absolute top-1 bottom-1 left-0 rounded-lg bg-white shadow-sm dark:bg-slate-950 ${animate ? 'segment-pill' : ''}`}
          style={{ width: pill.width, transform: `translateX(${pill.left}px)` }}
        />
      )}
      {options.map((o) => {
        const selected = value === o.value;
        const activeLook = sliding ? 'text-slate-900 dark:text-white' : 'bg-white text-slate-900 shadow-sm dark:bg-slate-950 dark:text-white';
        return (
          <button
            type="button"
            key={o.value}
            role="tab"
            aria-selected={selected}
            onClick={() => onChange(o.value)}
            className={`relative flex-1 rounded-lg px-3 py-1.5 text-sm font-semibold whitespace-nowrap ${sliding ? 'segment-option' : 'transition'} ${
              selected ? activeLook : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
