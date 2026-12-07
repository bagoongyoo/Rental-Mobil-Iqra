// Invoice & perjanjian sewa PDF (Dev 2).
//   GET /api/invoices/:orderId   pemilik pesanan (CUSTOMER) atau ADMIN → application/pdf
const express = require('express');
const prisma = require('../../config/db');
const { requireAuth, requireRole } = require('../../middleware/auth.middleware');
const { httpError } = require('../../utils/httpError');
const { renderInvoicePdf } = require('./invoice.pdf');

const router = express.Router();

router.get('/:orderId', requireAuth, requireRole('CUSTOMER', 'ADMIN'), async (req, res) => {
  const id = Number(req.params.orderId);
  if (!Number.isInteger(id) || id <= 0) throw httpError(400, 'ID pesanan tidak valid.');
  const order = await prisma.order.findUnique({
    where: { id },
    include: {
      customer: { select: { id: true, name: true, email: true, phone: true, address: true } },
      carType: true,
      carUnit: true,
      driver: { select: { id: true, name: true, phone: true } },
      payment: true,
    },
  });
  // Pelanggan lain mendapat 404 (bukan 403) supaya keberadaan pesanan tidak bocor.
  if (!order || (req.user.role === 'CUSTOMER' && order.customerId !== req.user.id)) {
    throw httpError(404, 'Pesanan tidak ditemukan.');
  }
  if (order.status === 'EXPIRED') throw httpError(400, 'Pesanan kedaluwarsa tidak memiliki invoice.');

  const disposition = req.query.inline === '1' ? 'inline' : 'attachment';
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `${disposition}; filename="Invoice-${order.orderCode}.pdf"`);
  res.setHeader('Cache-Control', 'private, no-store');
  renderInvoicePdf(order, res);
});

module.exports = router;
