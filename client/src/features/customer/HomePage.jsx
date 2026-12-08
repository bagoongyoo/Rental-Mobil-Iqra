import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { BadgeCheck, ShieldCheck, Wrench, Wallet, Users, Briefcase, Cog, ChevronDown, ChevronLeft, ChevronRight, ArrowRight } from 'lucide-react';
import { listCarTypes } from '../../lib/adapters';
import { dateStrWIB, formatIDR, wibToISO } from '../../lib/format';
import { Badge, CarCardSkeleton, CarImage, CarSvg, RatingBadge, InteractiveBackdrop, TropicWave, SeaFade } from '../../components/ui';
import { useReviewSummary } from '../../lib/reviews';
import { SearchForm, defaultSearch } from './SearchForm';
import { PACKAGE_PRICE_FIELD, SERVICE_PACKAGES } from '../../lib/constants';
import { DEFAULT_CITY } from './palu';

export const toSearchParams = (v) => new URLSearchParams({ service: v.service, package: v.package, city: v.city, date: v.date, time: v.time, qty: String(v.qty) });

/** Tutup FAQ dengan animasi: tahan atribut open sampai animasi keluar selesai. */
function closeFaqAnimated(e) {
  const details = e.currentTarget.parentElement;
  if (!details.open || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  e.preventDefault();
  if (details.classList.contains('faq-closing')) return;
  details.classList.add('faq-closing');
  setTimeout(() => {
    details.open = false;
    details.classList.remove('faq-closing');
  }, 200);
}

/**
 * Deretan geser horizontal (semua ukuran layar). Di desktop, roda mouse saat kursor di atas deretan
 * hanya menggeser ke samping; halaman tidak ikut menggulir walau deretan sudah mentok, kecuali kursor
 * keluar dari deretan.
 */
function HorizontalScroller({ children, className = '', label }) {
  const { t } = useTranslation();
  const ref = useRef(null);
  const [edge, setEdge] = useState({ start: true, end: true });

  const update = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const max = el.scrollWidth - el.clientWidth;
    setEdge({ start: el.scrollLeft <= 2, end: el.scrollLeft >= max - 2 });
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    update();
    const onWheel = (e) => {
      if (e.ctrlKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return; // geser horizontal asli / zoom: biarkan
      const max = el.scrollWidth - el.clientWidth;
      if (max <= 0) return;
      // Kursor di atas deretan: roda selalu untuk geser samping (mentok pun halaman tidak ikut bergulir).
      e.preventDefault();
      el.scrollLeft += e.deltaMode === 1 ? e.deltaY * 40 : e.deltaY;
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
      ro.disconnect();
    };
  }, [update, children]);

  const page = (dir) => {
    const el = ref.current;
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.85, behavior: 'smooth' });
  };

  return (
    <div className="group/scroller relative">
      <div ref={ref} role="region" aria-label={label} tabIndex={0} className={`h-scroller ${className}`}>
        {children}
      </div>
      {/* Tombol geser untuk desktop/tablet dengan mouse */}
      {[
        { dir: -1, hidden: edge.start, icon: ChevronLeft, side: 'left-1 lg:-left-5', text: t('common.previous') },
        { dir: 1, hidden: edge.end, icon: ChevronRight, side: 'right-1 lg:-right-5', text: t('common.next') },
      ].map((b) => (
        <button
          key={b.dir}
          type="button"
          onClick={() => page(b.dir)}
          aria-label={b.text}
          tabIndex={-1}
          className={`absolute top-[38%] z-10 hidden h-10 w-10 -translate-y-1/2 place-items-center rounded-full border border-slate-200 bg-white/95 text-slate-700 shadow-lg shadow-slate-900/10 backdrop-blur transition-opacity duration-300 hover:bg-white [@media(hover:hover)]:grid dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-200 ${b.side} ${b.hidden ? 'pointer-events-none opacity-0' : 'opacity-0 group-hover/scroller:opacity-100 focus-visible:opacity-100'}`}
        >
          <b.icon className="h-5 w-5" />
        </button>
      ))}
    </div>
  );
}

/**
 * Layanan & paket untuk kartu armada: pakai pilihan di form pencarian bila tersedia untuk tipe ini;
 * kalau paketnya tidak ada, pakai paket lain dari layanan yang sama; baru terakhir layanan lainnya.
 */
const PER_LABEL = { HOURS_4: 'home.per4h', HOURS_12: 'home.per12h', HOURS_24: 'home.per24h', DAILY: 'home.perDay', MONTHLY: 'home.perMonth', YEARLY: 'home.perYear' };

function fleetPick(type, search) {
  const has = (pkg) => !!type[PACKAGE_PRICE_FIELD[pkg]];
  if (has(search.package)) return { service: search.service, package: search.package, qty: search.qty || 1 };
  const other = search.service === 'WITH_DRIVER' ? 'SELF_DRIVE' : 'WITH_DRIVER';
  for (const service of [search.service, other]) {
    const pkg = SERVICE_PACKAGES[service].find(has);
    if (pkg) return { service, package: pkg, qty: 1 };
  }
  return { service: search.service, package: search.package, qty: 1 };
}

export function HomePage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  // Klik kartu armada langsung ke halaman pesan memakai pilihan di form pencarian (layanan, paket,
  // tanggal, jam). Sisa unit dihitung untuk jadwal yang sama, jadi angka di kartu sesuai halaman pesan.
  const [search, setSearch] = useState(defaultSearch);
  const fleetDate = search.date || dateStrWIB(1);
  const fleetTime = search.time || '08:00';
  const fleetStart = wibToISO(fleetDate, fleetTime);
  const { data, isLoading } = useQuery({
    queryKey: ['types', fleetDate, fleetTime],
    placeholderData: (prev) => prev,
    queryFn: () => listCarTypes({ startISO: fleetStart, endISO: new Date(new Date(fleetStart).getTime() + 86400000).toISOString() }),
  });
  const ratings = useReviewSummary();

  const perks = [
    { icon: Wallet, title: t('home.perk1'), text: t('home.perk1Text') },
    { icon: BadgeCheck, title: t('home.perk2'), text: t('home.perk2Text') },
    { icon: Wrench, title: t('home.perk3'), text: t('home.perk3Text') },
    { icon: ShieldCheck, title: t('home.perk4'), text: t('home.perk4Text') },
  ];
  const steps = [t('home.step1'), t('home.step2'), t('home.step3')];
  const faqs = [1, 2, 3, 4, 5].map((i) => ({ q: t(`faq.q${i}`), a: t(`faq.a${i}`) }));

  return (
    <>
      {/* Hero */}
      <section className="hero-tropis relative overflow-hidden">
        <InteractiveBackdrop />
        <div className="relative mx-auto grid max-w-6xl gap-6 px-4 pt-8 pb-16 sm:pt-12 sm:pb-20 lg:grid-cols-[1.1fr_0.9fr] lg:items-center lg:pb-24">
          <div>
            <p className="mb-3 inline-flex items-center gap-2 rounded-full bg-white/70 px-3 py-1 text-xs font-semibold text-brand-700 ring-1 ring-brand-700/15 dark:bg-white/10 dark:text-brand-100 dark:ring-white/15">
              <span className="h-1.5 w-1.5 rounded-full bg-coral-400" /> {t('home.eyebrow')}
            </p>
            <h1 className="text-[2rem] leading-[1.1] font-extrabold tracking-tight text-balance sm:text-5xl">{t('home.title')}</h1>
            <p className="mt-3 max-w-xl text-[15px] text-slate-700 sm:text-lg dark:text-brand-100/90">{t('home.subtitle')}</p>
          </div>
          <div className="relative hidden lg:block">
            <div className="absolute inset-x-6 bottom-2 h-10 rounded-[50%] bg-brand-900/20 blur-xl dark:bg-black/30" />
            <CarSvg category="SUV" color="#f98c5f" className="relative w-full drop-shadow-2xl" />
          </div>
        </div>
      </section>
      <TropicWave />

      {/* Pita laut tempat form pencarian, lalu gradasi biru yang menyatu ke halaman */}
      <div className="sea-band relative">
        <SeaFade />
        <div className="relative z-10 mx-auto max-w-6xl px-4 pt-3 pb-10 sm:pt-4 lg:pb-12">
          <SearchForm onChange={setSearch} onSubmit={(v) => navigate(`/cari?${toSearchParams(v)}`)} />
        </div>
      </div>

      {/* Keunggulan */}
      <section className="mx-auto max-w-6xl px-4 py-12">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {perks.map((p) => (
            <div key={p.title} className="card p-4">
              <div className="mb-3 grid h-10 w-10 place-items-center rounded-xl bg-brand-50 text-brand-700 dark:bg-brand-950 dark:text-brand-300">
                <p.icon className="h-5 w-5" />
              </div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">{p.title}</h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-500 sm:text-sm">{p.text}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Armada */}
      <section className="mx-auto max-w-6xl px-4 pb-12">
        <div className="mb-4 flex items-end justify-between gap-4">
          <div>
            <h2 className="text-xl font-extrabold text-slate-900 sm:text-2xl dark:text-white">{t('home.fleetTitle')}</h2>
            <p className="text-sm text-slate-500">{t('home.fleetSubtitle')}</p>
          </div>
        </div>
        {isLoading && <CarCardSkeleton count={5} className="-mx-4 flex gap-3 overflow-hidden px-4 pb-2 [&>div]:w-60 [&>div]:shrink-0 sm:[&>div]:w-64 lg:[&>div]:w-72" />}
        <HorizontalScroller label={t('home.fleetTitle')} className="stagger no-scrollbar -mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto scroll-px-4 px-4 pt-1 pb-3 [@media(hover:hover)]:snap-none">
          {(data || []).map((type) => {
            const pick = fleetPick(type, search);
            const from = type[PACKAGE_PRICE_FIELD[pick.package]];
            return (
              <Link
                key={type.id}
                to={`/pesan?${toSearchParams({ ...pick, city: search.city || DEFAULT_CITY, date: fleetDate, time: fleetTime })}&carTypeId=${type.id}`}
                aria-label={`${t('home.bookCar', { car: type.name })}${type.available != null ? ` · ${type.available > 0 ? t('search.left', { count: type.available }) : t('search.soldOut')}` : ''}`}
                className="card lift group w-60 shrink-0 snap-start overflow-hidden sm:w-64 lg:w-72"
              >
                <div className="relative overflow-hidden">
                  <CarImage type={type} className="aspect-[16/9] transition duration-500 group-hover:scale-[1.04]" />
                  {type.available != null && (
                    <div className="absolute top-3 left-3">
                      {type.available <= 0 ? <Badge tone="red">{t('search.soldOut')}</Badge> : <Badge tone={type.available <= 2 ? 'amber' : 'brand'}>{t('search.left', { count: type.available })}</Badge>}
                    </div>
                  )}
                </div>
                <div className="p-3.5">
                  <p className="text-xs font-semibold text-slate-500">{type.brand} · {t(`category.${type.category}`)}</p>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-bold text-slate-900 dark:text-white">{type.name}</h3>
                    <RatingBadge summary={ratings.data?.[type.id]} />
                  </div>
                  <div className="mt-2 flex gap-3 text-xs text-slate-500">
                    <span className="flex items-center gap-1"><Users className="h-3.5 w-3.5" />{type.seats}</span>
                    <span className="flex items-center gap-1"><Briefcase className="h-3.5 w-3.5" />{type.luggage}</span>
                    <span className="flex items-center gap-1"><Cog className="h-3.5 w-3.5" />{t(`transmission.${type.transmission}`)}</span>
                  </div>
                  <p className="mt-3 text-xs text-slate-500">
                    {t('home.from')} <span className="text-base font-extrabold text-brand-700 dark:text-brand-400">{formatIDR(from)}</span>
                    {t(PER_LABEL[pick.package])}
                  </p>
                </div>
              </Link>
            );
          })}
        </HorizontalScroller>
      </section>

      {/* Cara pesan */}
      <section className="border-y border-slate-200 bg-white py-12 dark:border-slate-800 dark:bg-slate-900/50">
        <div className="mx-auto max-w-6xl px-4">
          <h2 className="mb-6 text-xl font-extrabold text-slate-900 sm:text-2xl dark:text-white">{t('home.howTitle')}</h2>
          <ol className="grid gap-4 sm:grid-cols-3">
            {steps.map((s, i) => (
              <li key={s} className="flex gap-3">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-sun-400 font-extrabold text-slate-900">{i + 1}</span>
                <div>
                  <p className="font-bold text-slate-900 dark:text-white">{s}</p>
                  <p className="text-sm text-slate-500">{t(`home.step${i + 1}Text`)}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* FAQ */}
      <section className="mx-auto max-w-3xl px-4 py-12">
        <h2 className="mb-4 text-xl font-extrabold text-slate-900 sm:text-2xl dark:text-white">{t('home.faqTitle')}</h2>
        <div className="card divide-y divide-slate-100 dark:divide-slate-800">
          {faqs.map((f) => (
            <details key={f.q} className="faq-item group px-4 py-3">
              <summary onClick={closeFaqAnimated} className="flex cursor-pointer list-none items-center justify-between gap-3 font-semibold text-slate-900 dark:text-white">
                {f.q}
                <ChevronDown className="h-4 w-4 shrink-0 text-slate-400 transition group-open:rotate-180" />
              </summary>
              <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">{f.a}</p>
            </details>
          ))}
        </div>
        <Link to="/driver/daftar" className="mt-6 flex items-center justify-between rounded-2xl bg-slate-900 p-4 text-white md:hidden dark:bg-slate-800">
          <span className="text-sm font-semibold">{t('footer.becomeDriver')}</span>
          <ArrowRight className="h-4 w-4" />
        </Link>
      </section>
    </>
  );
}
