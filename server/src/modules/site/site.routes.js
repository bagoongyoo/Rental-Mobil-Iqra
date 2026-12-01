// Info publik website, diatur lewat .env tanpa build ulang:
//   SITE_NAME, SITE_WHATSAPP (62...), SITE_EMAIL, SITE_ADDRESS, SITE_HOURS
// GET /api/site  publik
const { Router } = require('express');

const { siteInfo } = require('./site.service');

const router = Router();

router.get('/', (req, res) => {
  res.set('Cache-Control', 'public, max-age=300');
  res.json({ success: true, data: siteInfo() });
});

module.exports = router;
