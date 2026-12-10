// Info publik website dari .env (SITE_*, ADMIN_WHATSAPP, POOL_*). Dipakai site.routes dan modul pembayaran.
const { getAttendanceConfig } = require('../../config/attendance');

/** Nomor WhatsApp ke format 62xxxxxxxxxx (tanpa +, spasi, atau 0 di depan). */
function waNumber(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  return digits;
}

// Nomor admin bawaan bila ADMIN_WHATSAPP belum diisi.
const DEFAULT_ADMINS = 'Admin Iqra:+62 813-4479-2241';

/**
 * Daftar admin yang bisa dihubungi lewat WhatsApp (mis. untuk pembatalan < 24 jam).
 * ADMIN_WHATSAPP="Admin Iqra:+62 813-4479-2241, Admin Malam:+62 812-xxxx"  (nama opsional; pisahkan dengan koma)
 */
function adminContacts() {
  return String(process.env.ADMIN_WHATSAPP || DEFAULT_ADMINS)
    .split(/[,;\n]/)
    .map((entry) => {
      const i = entry.lastIndexOf(':');
      const name = i > 0 ? entry.slice(0, i).trim() : '';
      const whatsapp = waNumber(i > 0 ? entry.slice(i + 1) : entry);
      return whatsapp.length >= 9 ? { name: name || 'Admin', whatsapp } : null;
    })
    .filter(Boolean);
}

function siteInfo() {
  const admins = adminContacts();
  return {
    name: process.env.SITE_NAME || 'Rental Mobil Iqra',
    whatsapp: waNumber(process.env.SITE_WHATSAPP) || admins[0]?.whatsapp || '',
    admins,
    email: process.env.SITE_EMAIL || '',
    address: process.env.SITE_ADDRESS || '',
    hours: process.env.SITE_HOURS || '',
    // Titik pool & radius absen driver (tampilan di aplikasi driver; penentu akhirnya tetap di server).
    attendance: getAttendanceConfig(),
  };
}

module.exports = { siteInfo, waNumber, adminContacts };
