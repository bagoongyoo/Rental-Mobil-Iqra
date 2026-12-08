// Warna unit mobil: pilihan warna umum + "warna lain" (nama & kode bebas).
// Server menyimpan nama warna (`color`, mis. "Merah") dan kode warnanya (`colorHex`, mis. "#dc2626").
// Unit lama yang belum punya kode warna dicocokkan dari namanya.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Plus } from 'lucide-react';
import { Field } from '../../components/ui';

export const UNIT_COLORS = [
  { name: 'Putih', hex: '#f8fafc' },
  { name: 'Hitam', hex: '#111827' },
  { name: 'Silver', hex: '#c0c4cc' },
  { name: 'Abu-abu', hex: '#6b7280' },
  { name: 'Merah', hex: '#dc2626' },
  { name: 'Maroon', hex: '#7f1d1d' },
  { name: 'Biru', hex: '#1d4ed8' },
  { name: 'Hijau', hex: '#15803d' },
  { name: 'Kuning', hex: '#facc15' },
  { name: 'Oranye', hex: '#ea580c' },
  { name: 'Cokelat', hex: '#78350f' },
  { name: 'Krem', hex: '#e7d8b5' },
];

// Nama lain yang sering diketik untuk warna yang sama.
const ALIASES = {
  white: 'Putih', 'putih mutiara': 'Putih', 'pearl white': 'Putih',
  black: 'Hitam', 'hitam metalik': 'Hitam',
  'silver metalik': 'Silver', perak: 'Silver',
  abu: 'Abu-abu', 'abu abu': 'Abu-abu', grey: 'Abu-abu', gray: 'Abu-abu',
  red: 'Merah', blue: 'Biru', green: 'Hijau', yellow: 'Kuning',
  orange: 'Oranye', jingga: 'Oranye', coklat: 'Cokelat', brown: 'Cokelat', beige: 'Krem',
};

const norm = (s) => String(s || '').trim().toLowerCase().replace(/[-_]+/g, ' ').replace(/\s+/g, ' ');

/** Warna di daftar pilihan yang namanya cocok, atau null. */
export function presetFor(name) {
  const n = norm(name);
  if (!n) return null;
  const alias = ALIASES[n];
  return UNIT_COLORS.find((c) => norm(c.name) === n || c.name === alias) || null;
}

/** Kode warna unit: dari server, kalau belum ada ditebak dari nama warnanya. */
export const unitColorHex = (unit) => unit?.colorHex || presetFor(unit?.color)?.hex || null;

/** Terang/gelap, supaya bulatan putih/krem tetap terlihat (diberi garis tepi lebih tegas). */
function isLight(hex) {
  const n = parseInt(hex.slice(1), 16);
  return 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 200;
}

export function ColorDot({ hex, className = 'h-3 w-3' }) {
  if (!hex) return null;
  return (
    <span
      aria-hidden="true"
      className={`inline-block shrink-0 rounded-full border ${isLight(hex) ? 'border-slate-400' : 'border-black/10 dark:border-white/20'} ${className}`}
      style={{ backgroundColor: hex }}
    />
  );
}

/**
 * Pilihan warna untuk form unit. `value` = { color, colorHex }.
 * Warna yang tidak ada di daftar otomatis dibuka di mode "Warna lain".
 */
export function UnitColorPicker({ value, onChange, error }) {
  const { t } = useTranslation();
  const preset = presetFor(value.color);
  const [custom, setCustom] = useState(() => Boolean(value.color) && (!preset || (value.colorHex && value.colorHex !== preset.hex)));
  const selected = custom ? null : preset?.name;

  return (
    <div>
      <p className="field-label" id="unit-color-label">{t('admin.color')}</p>
      <div role="radiogroup" aria-labelledby="unit-color-label" className="grid grid-cols-4 gap-2 sm:grid-cols-7">
        {UNIT_COLORS.map((c) => {
          const active = selected === c.name;
          return (
            <button
              key={c.name}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => {
                setCustom(false);
                onChange({ color: c.name, colorHex: c.hex });
              }}
              className={`flex flex-col items-center gap-1 rounded-xl border px-1 py-2 text-[11px] font-medium transition ${active ? 'border-brand-600 bg-brand-50 text-brand-900 ring-1 ring-brand-600 dark:bg-brand-950/50 dark:text-brand-100' : 'border-slate-200 text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:text-slate-300'}`}
            >
              <span className="relative grid place-items-center">
                <ColorDot hex={c.hex} className="h-7 w-7" />
                {active && <Check className={`absolute h-4 w-4 ${isLight(c.hex) ? 'text-slate-900' : 'text-white'}`} strokeWidth={3} />}
              </span>
              <span className="w-full truncate text-center">{c.name}</span>
            </button>
          );
        })}
        <button
          type="button"
          role="radio"
          aria-checked={custom}
          onClick={() => {
            setCustom(true);
            if (preset) onChange({ color: '', colorHex: value.colorHex || '#0f766e' });
          }}
          className={`flex flex-col items-center gap-1 rounded-xl border border-dashed px-1 py-2 text-[11px] font-medium transition ${custom ? 'border-brand-600 bg-brand-50 text-brand-900 ring-1 ring-brand-600 dark:bg-brand-950/50 dark:text-brand-100' : 'border-slate-300 text-slate-600 hover:border-slate-400 dark:border-slate-600 dark:text-slate-300'}`}
        >
          <span className="grid h-7 w-7 place-items-center rounded-full bg-[conic-gradient(#dc2626,#facc15,#15803d,#1d4ed8,#7c3aed,#dc2626)]">
            <Plus className="h-4 w-4 rounded-full bg-white/80 text-slate-900" strokeWidth={3} />
          </span>
          <span className="w-full truncate text-center">{t('admin.otherColor')}</span>
        </button>
      </div>

      {custom && (
        <div className="mt-3 flex items-end gap-2">
          <Field label={t('admin.colorName')} className="flex-1">
            <input
              className="input"
              value={value.color}
              onChange={(e) => {
                // Nama yang dikenal (mis. "hitam") langsung memakai kode warnanya, supaya nama & bulatan tidak beda.
                const known = presetFor(e.target.value);
                onChange({ color: e.target.value, colorHex: known ? known.hex : value.colorHex });
              }}
              placeholder={t('admin.colorNamePlaceholder')}
              required
              minLength={2}
              maxLength={30}
              autoFocus
            />
          </Field>
          <label className="flex flex-col items-center gap-1 text-xs text-slate-500">
            <span>{t('admin.colorCode')}</span>
            <input
              type="color"
              className="h-11 w-14 cursor-pointer rounded-lg border border-slate-300 bg-white p-1 dark:border-slate-600 dark:bg-slate-900"
              value={value.colorHex || '#0f766e'}
              onChange={(e) => onChange({ ...value, colorHex: e.target.value })}
              aria-label={t('admin.colorCode')}
            />
          </label>
        </div>
      )}
      {error && <p className="mt-1.5 text-sm text-red-600">{error}</p>}
    </div>
  );
}
