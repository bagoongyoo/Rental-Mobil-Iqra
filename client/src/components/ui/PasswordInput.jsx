import { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { useTranslation } from 'react-i18next';

/** Kolom kata sandi dengan tombol mata untuk melihat / menyembunyikan isinya. */
export function PasswordInput({ className = '', ...props }) {
  const { t } = useTranslation();
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <input {...props} type={show ? 'text' : 'password'} className={`input pr-11 ${className}`} />
      <button
        type="button"
        onClick={() => setShow((v) => !v)}
        aria-label={show ? t('auth.hidePassword') : t('auth.showPassword')}
        aria-pressed={show}
        title={show ? t('auth.hidePassword') : t('auth.showPassword')}
        className="absolute top-1/2 right-1.5 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
      >
        {show ? <EyeOff key="off" className="anim-pop h-[18px] w-[18px]" /> : <Eye key="on" className="anim-pop h-[18px] w-[18px]" />}
      </button>
    </div>
  );
}
