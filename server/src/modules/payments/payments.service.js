// Pembayaran (Dev 2).
// PAYMENT_MODE=simulate : tombol "bayar" palsu untuk development & demo (tanpa uang sungguhan).
//                         Tidak pernah aktif di production (otomatis menjadi "manual").
// PAYMENT_MODE=manual   : pelanggan transfer / bayar tunai, admin menekan "Konfirmasi pembayaran".
//                         Dipakai selama payment gateway belum aktif.
// PAYMENT_MODE=midtrans : Midtrans Snap (sandbox/production) + webhook notifikasi.
const crypto = require('crypto');
const cron = require('node-cron');
const prisma = require('../../config/db');
const { withRowLocks } = require('../../utils/locks');
const ordersService = require('../orders/orders.service');
const { paymentMode } = require('../../config/env');
const { waNumber } = require('../site/site.routes');

/** Rekening / cara bayar untuk mode manual (ditampilkan ke pelanggan). */
const manualInfo = () => ({
  bankName: process.env.MANUAL_BANK_NAME || '',
  accountNumber: process.env.MANUAL_BANK_ACCOUNT || '',
  accountHolder: process.env.MANUAL_BANK_HOLDER || '',
  note: process.env.MANUAL_PAYMENT_NOTE || '',
  whatsapp: waNumber(process.env.SITE_WHATSAPP),
});

const config = () => ({
  mode: paymentMode(),
  serverKey: process.env.MIDTRANS_SERVER_KEY || '',
  clientKey: process.env.MIDTRANS_CLIENT_KEY || '',
  isProduction: process.env.MIDTRANS_IS_PRODUCTION === 'true',
});

const snapBase = () => (config().isProduction ? 'https://app.midtrans.com' : 'https://app.sandbox.midtrans.com');

function httpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

/** Order milik pelanggan yang masih menunggu pembayaran dan belum lewat batas waktu. */
async function getPayableOrder(customerId, orderId) {
  const order = await prisma.order.findFirst({
    where: { id: Number(orderId), customerId },
    include: { customer: true, carType: true, payment: true },
  });
  if (!order) throw httpError(404, 'Pesanan tidak ditemukan.');
  if (order.status !== 'WAITING_PAYMENT') throw httpError(400, 'Pesanan ini tidak menunggu pembayaran.');
  if (order.paymentExpiresAt && order.paymentExpiresAt < new Date()) throw httpError(400, 'Batas waktu pembayaran sudah lewat.');
  return order;
}

/** Mulai bayar: mode simulasi cukup memberi tahu client, mode midtrans membuat transaksi Snap. */
async function startPayment(customerId, orderId) {
  const order = await getPayableOrder(customerId, orderId);
  const { mode, serverKey, clientKey, isProduction } = config();
  if (mode === 'manual') return { mode, manual: manualInfo(), expiresAt: order.paymentExpiresAt };
  if (mode !== 'midtrans') return { mode: 'simulate' };
  if (!serverKey) throw httpError(500, 'MIDTRANS_SERVER_KEY belum diisi.');

  if (order.payment?.snapToken && order.payment.status === 'PENDING') {
    return { mode, token: order.payment.snapToken, redirectUrl: order.payment.redirectUrl, clientKey, isProduction };
  }

  const minutesLeft = Math.max(1, Math.round((order.paymentExpiresAt - Date.now()) / 60000));
  const response = await fetch(`${snapBase()}/snap/v1/transactions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Basic ${Buffer.from(`${serverKey}:`).toString('base64')}`,
    },
    body: JSON.stringify({
      transaction_details: { order_id: order.orderCode, gross_amount: order.totalPrice },
      // Satu baris berisi total (sewa + biaya layanan/antar), supaya jumlah item selalu sama
      // dengan gross_amount. Midtrans menolak transaksi bila keduanya berbeda.
      item_details: [
        {
          id: String(order.carTypeId),
          name: `${order.carType.name} ${order.packageType} x${order.duration}`.slice(0, 50),
          price: order.totalPrice,
          quantity: 1,
        },
      ],
      customer_details: { first_name: order.customer.name, email: order.customer.email, phone: order.customer.phone || undefined },
      expiry: { unit: 'minutes', duration: minutesLeft },
    }),
  });
  const body = await response.json();
  if (!response.ok) throw httpError(502, body?.error_messages?.join(', ') || 'Gagal membuat transaksi Midtrans.');

  await prisma.payment.upsert({
    where: { orderId: order.id },
    create: {
      orderId: order.id,
      midtransOrderId: order.orderCode,
      snapToken: body.token,
      redirectUrl: body.redirect_url,
      amount: order.totalPrice,
      expiresAt: order.paymentExpiresAt,
    },
    update: { snapToken: body.token, redirectUrl: body.redirect_url, status: 'PENDING' },
  });

  return { mode, token: body.token, redirectUrl: body.redirect_url, clientKey, isProduction };
}

/** Alasan yang tampil ke admin & pelanggan saat uang masuk setelah pesanan tidak berlaku lagi. */
const LATE_PAYMENT_REASON = 'Pembayaran diterima setelah pesanan kedaluwarsa/dibatalkan. Dana perlu dikembalikan (refund) oleh admin.';

/**
 * Tandai order lunas: Payment = PAID, pemasukan tercatat di keuangan (Dev 1), dan status order
 * berubah — semuanya di dalam SATU transaksi yang mengunci baris order (utils/locks.js), sehingga:
 * - cron kedaluwarsa tidak bisa menyelip di antara pencatatan uang dan perubahan status;
 * - webhook Midtrans + konfirmasi admin bersamaan hanya mencatat pemasukan sekali.
 *
 * Uang yang masuk setelah order EXPIRED/CANCELLED (mis. transfer VA telat) TIDAK diabaikan:
 * pembayaran & pemasukan tetap dicatat, order menjadi CANCELLED dengan alasan "perlu refund",
 * dan muncul tombol "Tandai refund" di panel admin.
 * Aman dipanggil berulang.
 */
async function markPaid(orderId, { paymentType = null, reference = null, note = null } = {}) {
  const order = await prisma.order.findUnique({ where: { id: orderId } });
  if (!order) throw httpError(404, 'Pesanan tidak ditemukan.');

  const paidAt = new Date();
  const outcome = await withRowLocks([{ table: 'orders', id: order.id }], async (tx) => {
    const fresh = await tx.order.findUnique({ where: { id: order.id }, include: { payment: true } });
    if (fresh.payment?.status === 'PAID') return { result: 'already' };
    if (!['WAITING_PAYMENT', 'EXPIRED', 'CANCELLED'].includes(fresh.status)) return { result: 'already' };

    await tx.payment.upsert({
      where: { orderId: order.id },
      create: {
        orderId: order.id,
        midtransOrderId: reference || order.orderCode,
        amount: order.totalPrice,
        paymentType,
        status: 'PAID',
        paidAt,
        expiresAt: order.paymentExpiresAt,
      },
      update: { status: 'PAID', paidAt, paymentType },
    });

    const recorded = await tx.transaction.count({ where: { orderId: order.id, type: 'INCOME' } });
    if (!recorded) {
      await tx.transaction.create({
        data: {
          type: 'INCOME',
          category: 'Sewa Mobil',
          amount: order.totalPrice,
          description: `Pembayaran pesanan ${order.orderCode}${note ? ` (${note})` : ''}`.slice(0, 255),
          transactionDate: paidAt,
          orderId: order.id,
        },
      });
    }

    if (fresh.status === 'WAITING_PAYMENT') {
      await tx.order.update({ where: { id: order.id }, data: { status: 'PAID' } });
      return { result: 'paid' };
    }
    await tx.order.update({ where: { id: order.id }, data: { status: 'CANCELLED', cancelReason: LATE_PAYMENT_REASON } });
    return { result: 'late', previous: fresh.status };
  });

  const updated = await ordersService.getOrderById(order.id);
  if (outcome.result !== 'already') ordersService.announceOrder(updated);
  if (outcome.result === 'late') {
    console.warn(`[payment] ${order.orderCode} dibayar setelah ${outcome.previous}: dicatat, order dibatalkan, perlu refund`);
  }
  return updated;
}

async function markExpired(orderId) {
  await prisma.payment.updateMany({ where: { orderId, status: 'PENDING' }, data: { status: 'EXPIRED' } });
  return ordersService.updateOrderStatus(orderId, 'EXPIRED');
}

/** Hanya untuk mode simulasi. */
async function simulateSuccess(customerId, orderId) {
  if (config().mode !== 'simulate') throw httpError(403, 'Mode simulasi tidak aktif.');
  const order = await getPayableOrder(customerId, orderId);
  return markPaid(order.id, { paymentType: 'simulate', reference: `SIM-${order.orderCode}` });
}

const MANUAL_METHODS = { TRANSFER: 'transfer bank', CASH: 'tunai', QRIS: 'QRIS', OTHER: 'lainnya' };

/**
 * Admin mengonfirmasi pembayaran yang diterima di luar payment gateway (transfer, tunai, QRIS).
 * Bisa dipakai di semua mode, misalnya pelanggan membayar tunai di kantor.
 */
async function confirmManual(admin, orderId, { method, reference } = {}) {
  if (!MANUAL_METHODS[method]) throw httpError(400, 'Pilih metode pembayaran.');
  const order = await prisma.order.findUnique({ where: { id: Number(orderId) } });
  if (!order) throw httpError(404, 'Pesanan tidak ditemukan.');
  if (order.status !== 'WAITING_PAYMENT') throw httpError(400, 'Pesanan ini tidak menunggu pembayaran.');
  const ref = String(reference || '').trim().slice(0, 60);
  const note = [MANUAL_METHODS[method], ref && `ref ${ref}`, `dikonfirmasi ${admin.name}`].filter(Boolean).join(', ');
  return markPaid(order.id, {
    paymentType: `manual_${method.toLowerCase()}`,
    reference: `MANUAL-${order.orderCode}`,
    note,
  });
}

/** Webhook Midtrans. Signature dicek sebelum data dipercaya. */
async function handleMidtransNotification(n = {}) {
  const { serverKey } = config();
  const expected = crypto
    .createHash('sha512')
    .update(`${n.order_id}${n.status_code}${n.gross_amount}${serverKey}`)
    .digest('hex');
  if (!serverKey || n.signature_key !== expected) throw httpError(403, 'Signature tidak valid.');

  const order = await prisma.order.findUnique({ where: { orderCode: String(n.order_id) } });
  if (!order) throw httpError(404, 'Pesanan tidak ditemukan.');

  const status = n.transaction_status;
  const paid = status === 'settlement' || (status === 'capture' && n.fraud_status === 'accept');
  if (paid && Number(n.gross_amount) === order.totalPrice) {
    await markPaid(order.id, { paymentType: n.payment_type || null });
  } else if (['expire', 'cancel', 'deny'].includes(status) && order.status === 'WAITING_PAYMENT') {
    await markExpired(order.id);
  }
}

/** Order yang lewat batas bayar otomatis jadi EXPIRED (cek tiap menit). */
let expiryJob = null;
function startExpiryJob() {
  if (expiryJob || process.env.NODE_ENV === 'test') return;
  expiryJob = cron.schedule('* * * * *', async () => {
    try {
      const expired = await ordersService.expireOverdueOrders();
      if (expired.length) {
        await prisma.payment.updateMany({
          where: { orderId: { in: expired.map((o) => o.id) }, status: 'PENDING' },
          data: { status: 'EXPIRED' },
        });
      }
    } catch (error) {
      console.error('[Payment Expiry Job]:', error.message);
    }
  });
}

module.exports = {
  LATE_PAYMENT_REASON,
  config,
  manualInfo,
  startPayment,
  markPaid,
  markExpired,
  simulateSuccess,
  confirmManual,
  handleMidtransNotification,
  startExpiryJob,
};
