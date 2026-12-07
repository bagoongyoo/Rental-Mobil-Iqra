import { useState } from 'react';
import { Star } from 'lucide-react';
import { useTranslation } from 'react-i18next';

/** Bintang tampilan saja (mendukung setengah bintang, mis. 4.5). */
export function Stars({ value = 0, size = 'h-4 w-4', className = '' }) {
  const v = Math.max(0, Math.min(5, Number(value) || 0));
  return (
    <span className={`inline-flex items-center gap-0.5 ${className}`} aria-label={`${v.toLocaleString('id-ID')} / 5`} role="img">
      {[1, 2, 3, 4, 5].map((i) => {
        const fill = Math.max(0, Math.min(1, v - (i - 1)));
        return (
          <span key={i} className={`relative inline-block ${size}`}>
            <Star className={`absolute inset-0 ${size} text-slate-300 dark:text-slate-600`} aria-hidden />
            {fill > 0 && (
              <span className="absolute inset-0 overflow-hidden" style={{ width: `${fill * 100}%` }}>
                <Star className={`${size} fill-sun-400 text-sun-400`} aria-hidden />
              </span>
            )}
          </span>
        );
      })}
    </span>
  );
}

/** Lencana kecil "★ 4.7 (12)". Kosong (belum ada ulasan) → teks "Baru". */
export function RatingBadge({ summary, className = '' }) {
  const { t } = useTranslation();
  if (!summary?.count) {
    return <span className={`inline-flex items-center gap-1 text-xs font-semibold text-slate-400 ${className}`}><Star className="h-3.5 w-3.5" aria-hidden />{t('reviews.new')}</span>;
  }
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-bold text-slate-700 dark:text-slate-200 ${className}`} aria-label={t('reviews.badgeLabel', { avg: summary.average, count: summary.count })}>
      <Star className="h-3.5 w-3.5 fill-sun-400 text-sun-400" aria-hidden />
      {summary.average.toLocaleString('id-ID', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
      <span className="font-medium text-slate-400">({summary.count})</span>
    </span>
  );
}

/** Pilih 1–5 bintang. Radio group: bisa dengan klik, sentuh, atau panah kiri/kanan. */
export function StarInput({ value, onChange, label, name, size = 'h-9 w-9', disabled }) {
  const { t } = useTranslation();
  const [hover, setHover] = useState(0);
  const shown = hover || value || 0;
  const words = [t('reviews.word1'), t('reviews.word2'), t('reviews.word3'), t('reviews.word4'), t('reviews.word5')];
  return (
    <fieldset disabled={disabled} className="min-w-0">
      {label && <legend className="field-label">{label}</legend>}
      <div className="flex items-center gap-3">
        <div className="flex" role="radiogroup" aria-label={label} onMouseLeave={() => setHover(0)}>
          {[1, 2, 3, 4, 5].map((i) => (
            <label key={i} className="cursor-pointer p-0.5" onMouseEnter={() => setHover(i)}>
              <input type="radio" name={name} value={i} checked={value === i} onChange={() => onChange(i)} className="peer sr-only" aria-label={`${i} — ${words[i - 1]}`} />
              <Star
                aria-hidden
                className={`${size} rounded-md transition duration-150 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand-500 ${
                  i <= shown ? 'star-on fill-sun-400 text-sun-400' : 'text-slate-300 hover:text-sun-300 dark:text-slate-600'
                } ${i <= shown && i === value ? 'anim-pop' : ''}`}
              />
            </label>
          ))}
        </div>
        <span className={`text-sm font-semibold transition ${shown ? 'text-slate-700 dark:text-slate-200' : 'text-slate-400'}`} aria-live="polite">
          {shown ? words[shown - 1] : t('reviews.pick')}
        </span>
      </div>
    </fieldset>
  );
}
