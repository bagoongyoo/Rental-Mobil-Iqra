import { Link } from 'react-router';
import { Trans, useTranslation } from 'react-i18next';

const linkClass = 'font-semibold text-brand-700 underline underline-offset-2 dark:text-brand-400';

/**
 * Kotak centang persetujuan (wajib) dengan tautan ke Syarat & Ketentuan dan Kebijakan Privasi.
 * Teks memakai <terms>…</terms> dan <privacy>…</privacy> di file terjemahan.
 * Tautan dibuka di tab baru supaya isian formulir tidak hilang.
 */
export function Consent({ i18nKey, checked, onChange, className = '' }) {
  const { t } = useTranslation();
  return (
    <label data-guard-anchor="after" className={`flex items-start gap-2.5 rounded-xl text-sm text-slate-600 dark:text-slate-300 ${className}`}>
      <input
        type="checkbox"
        required
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        data-guard-message={t('legal.mustAgree')}
        className="mt-0.5 h-4 w-4 shrink-0 accent-brand-700"
      />
      <span>
        <Trans
          i18nKey={i18nKey}
          components={{
            terms: <Link to="/syarat-ketentuan" target="_blank" rel="noopener" className={linkClass} />,
            privacy: <Link to="/kebijakan-privasi" target="_blank" rel="noopener" className={linkClass} />,
          }}
        />
      </span>
    </label>
  );
}
