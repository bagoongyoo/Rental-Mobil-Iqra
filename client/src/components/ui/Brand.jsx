import { Link } from 'react-router';

export function Logo({ to = '/', small, imgClassName }) {
  const sizeClass = imgClassName || (small ? 'h-7 w-auto' : 'h-8 sm:h-9 w-auto');
  return (
    <Link
      to={to}
      data-brand
      aria-label="Rental Mobil Iqra"
      className="inline-flex shrink-0 items-center select-none"
    >
      <img
        src="/brand/logo-wordmark-light.png"
        alt="Rental Mobil Iqra"
        width={1024}
        height={255}
        className={`${sizeClass} block object-contain dark:hidden`}
      />
      <img
        src="/brand/logo-wordmark-dark.png"
        alt="Rental Mobil Iqra"
        width={1024}
        height={255}
        className={`${sizeClass} hidden object-contain dark:block`}
      />
    </Link>
  );
}
