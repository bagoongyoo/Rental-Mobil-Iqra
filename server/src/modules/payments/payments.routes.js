// Pembayaran (Dev 2): mulai bayar, simulasi lunas, webhook Midtrans & Sumopod, pemantauan admin.
const express = require('express');
const { requireAuth, requireRole } = require('../../middleware/auth.middleware');
const paymentsService = require('./payments.service');
const sumopod = require('./sumopod');

const router = express.Router();

// GET /api/payments/config — client perlu tahu mode bayar dan client key Midtrans
router.get('/config', (req, res) => {
  const { mode, clientKey, isProduction } = paymentsService.config();
  const manual = mode === 'manual' ? paymentsService.manualInfo() : undefined;
  const sandbox = mode === 'sumopod' ? sumopod.config().sandbox : undefined;
  res.json({ success: true, data: { mode, clientKey, isProduction, manual, sandbox } });
});

// ---------- Admin: pemantauan pembayaran ----------
// GET /api/payments/admin?status=PENDING|PAID|EXPIRED|FAILED|REFUNDED&provider=&q=
router.get('/admin', requireAuth, requireRole('ADMIN'), async (req, res) => {
  const { status, provider, q } = req.query;
  const okStatus = ['PENDING', 'PAID', 'EXPIRED', 'FAILED', 'REFUNDED'].includes(status) ? status : undefined;
  res.json({ success: true, data: await paymentsService.adminListPayments({ status: okStatus, provider: provider ? String(provider).slice(0, 20) : undefined, q: q ? String(q).trim().slice(0, 60) : undefined }) });
});

// GET /api/payments/admin/:paymentId — detail + bukti + riwayat event
router.get('/admin/:paymentId', requireAuth, requireRole('ADMIN'), async (req, res) => {
  res.json({ success: true, data: await paymentsService.adminPaymentDetail(req.params.paymentId) });
});

// POST /api/payments/sumopod/webhook — atur di Sumopod → Managed Payment → Settings → Webhook
router.post('/sumopod/webhook', async (req, res) => {
  const check = sumopod.verifyWebhook(req.headers, req.rawBody);
  const result = await paymentsService.handleSumopodWebhook(req.body || {}, check);
  res.json({ success: true, data: result });
});

// POST /api/payments/:orderId/sumopod/simulate-paid  (ADMIN, KHUSUS SANDBOX)
router.post('/:orderId/sumopod/simulate-paid', requireAuth, requireRole('ADMIN'), async (req, res) => {
  res.json({ success: true, data: await paymentsService.simulateSumopodPaid(req.user, req.params.orderId) });
});

// POST /api/payments/:orderId/confirm-manual  (ADMIN) { method: TRANSFER|CASH|QRIS|OTHER, reference? }
router.post('/:orderId/confirm-manual', requireAuth, requireRole('ADMIN'), async (req, res) => {
  res.json({ success: true, data: await paymentsService.confirmManual(req.user, req.params.orderId, req.body || {}) });
});

// POST /api/payments/:orderId/pay
router.post('/:orderId/pay', requireAuth, requireRole('CUSTOMER'), async (req, res) => {
  res.json({ success: true, data: await paymentsService.startPayment(req.user.id, req.params.orderId) });
});

// POST /api/payments/:orderId/simulate-success (hanya PAYMENT_MODE=simulate)
router.post('/:orderId/simulate-success', requireAuth, requireRole('CUSTOMER'), async (req, res) => {
  res.json({ success: true, data: await paymentsService.simulateSuccess(req.user.id, req.params.orderId) });
});

// POST /api/payments/midtrans/notify
// Atur di dashboard Midtrans: Settings → Payment → Notification URL
router.post('/midtrans/notify', async (req, res) => {
  await paymentsService.handleMidtransNotification(req.body);
  res.json({ success: true });
});

module.exports = router;
