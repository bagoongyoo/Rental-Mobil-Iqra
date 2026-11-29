// Kebijakan Privasi & Syarat Ketentuan (teks di locales: legal.privacy / legal.terms).
// Kontak di bagian bawah diambil dari server/.env (SITE_*), jadi tidak perlu build ulang bila berubah.
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Mail, MapPin, MessageCircle, SearchX } from 'lucide-react';
import { Button } from '../../components/ui';
import { useSite } from '../../lib/site';
import { waLink } from './palu';

// Ubah tanggal ini setiap isi kebijakan diubah.
const UPDATED_AT = '2026-11-30';

function LegalPage({ kind }) {
  const { t, i18n } = useTranslation();
  const site = useSite();
  const sections = t(`legal.${kind}.sections`, { returnObjects: true });
  const date = new Date(UPDATED_AT).toLocaleDateString(i18n.language === 'en' ? 'en-GB' : 'id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
  const hasContact = site.whatsapp || site.email || site.address;

  return (
    <article className="mx-auto max-w-3xl px-4 py-6 sm:py-10">
      <h1 className="text-2xl font-extrabold text-slate-900 sm:text-3xl dark:text-white">{t(`legal.${kind}.title`)}</h1>
      <p className="mt-1 text-sm text-slate-500">{t('legal.updated', { date })}</p>
      <p className="mt-4 text-slate-700 dark:text-slate-300">{t(`legal.${kind}.intro`, { name: site.name })}</p>

      {Array.isArray(sections) &&
        sections.map((s) => (
          <section key={s.h} className="mt-6">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">{s.h}</h2>
            <ul className="mt-2 list-disc space-y-1.5 pl-5 text-slate-700 dark:text-slate-300">
              {s.p.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </section>
        ))}

      {hasContact && (
        <section className="card mt-8 p-4">
          <h2 className="font-bold text-slate-900 dark:text-white">{t('legal.contactTitle')}</h2>
          <ul className="mt-2 space-y-2 text-sm text-slate-700 dark:text-slate-300">
            {site.whatsapp && (
              <li className="flex items-center gap-2">
                <MessageCircle className="h-4 w-4 text-brand-600" />
                <a href={waLink(site.whatsapp)} target="_blank" rel="noreferrer" className="font-semibold text-brand-700 hover:underline dark:text-brand-400">+{site.whatsapp}</a>
              </li>
            )}
            {site.email && (
              <li className="flex items-center gap-2">
                <Mail className="h-4 w-4 text-brand-600" />
                <a href={`mailto:${site.email}`} className="font-semibold text-brand-700 hover:underline dark:text-brand-400">{site.email}</a>
              </li>
            )}
            {site.address && (
              <li className="flex items-start gap-2">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />
                <span>{site.address}</span>
              </li>
            )}
          </ul>
        </section>
      )}
    </article>
  );
}

export const PrivacyPage = () => <LegalPage kind="privacy" />;
export const TermsPage = () => <LegalPage kind="terms" />;

export function NotFoundPage() {
  const { t } = useTranslation();
  return (
    <div className="mx-auto flex max-w-md flex-col items-center px-4 py-20 text-center">
      <SearchX className="h-12 w-12 text-slate-400" />
      <h1 className="mt-4 text-2xl font-extrabold text-slate-900 dark:text-white">{t('notFound.title')}</h1>
      <p className="mt-2 text-slate-600 dark:text-slate-400">{t('notFound.text')}</p>
      <Button as={Link} to="/" className="mt-6">{t('notFound.home')}</Button>
    </div>
  );
}
