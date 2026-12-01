// Info publik website dari .env (SITE_*). Dipakai site.routes dan modul pembayaran.
/** Nomor WhatsApp ke format 62xxxxxxxxxx (tanpa +, spasi, atau 0 di depan). */
function waNumber(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  return digits;
}

function siteInfo() {
  return {
    name: process.env.SITE_NAME || 'Rental Mobil Iqra',
    whatsapp: waNumber(process.env.SITE_WHATSAPP),
    email: process.env.SITE_EMAIL || '',
    address: process.env.SITE_ADDRESS || '',
    hours: process.env.SITE_HOURS || '',
  };
}

module.exports = { siteInfo, waNumber };
