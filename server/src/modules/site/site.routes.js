// Info publik website, diatur lewat .env tanpa build ulang:
//   SITE_NAME, SITE_WHATSAPP (62...), SITE_EMAIL, SITE_ADDRESS, SITE_HOURS
// GET /api/site  publik
const { Router } = require('express');

const router = Router();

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

router.get('/', (req, res) => {
  res.set('Cache-Control', 'public, max-age=300');
  res.json({ success: true, data: siteInfo() });
});

module.exports = router;
module.exports.siteInfo = siteInfo;
module.exports.waNumber = waNumber;
