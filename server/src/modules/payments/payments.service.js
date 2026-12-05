// Pembayaran (Dev 2).
// PAYMENT_MODE=simulate : tombol "bayar" palsu untuk development & demo (tanpa uang sungguhan).
//                         Tidak pernah aktif di production (otomatis menjadi "manual").
// PAYMENT_MODE=manual   : pelanggan transfer / bayar tunai, admin menekan "Konfirmasi pembayaran".
//                         Dipakai selama payment gateway belum aktif.
// PAYMENT_MODE=midtrans : Midtrans Snap (sandbox/production) + webhook notifikasi.
// PAYMENT_MODE=sumopod  : Sumopod Managed Payment (QRIS) + webhook (lihat ./sumopod.js).
const crypto = require('crypto');
const cron = require('node-cron');
const prisma = require('../../config/db');
const { withRowLocks } = require('../../utils/locks');
const ordersService = require('../orders/orders.service');
const { paymentMode } = require('../../config/env');
const { waNumber } = require('../site/site.service');
const { httpError } = require('../../utils/httpError');
const sumopod = require('./sumopod');

/** Catat kejadian pembayaran (audit & bukti untuk admin). Tidak pernah menggagalkan proses utama. */
async function logEvent(db, { paymentId = null, provider, event, status = null, verified = false, payload = null }) {
  try {
    await db.paymentEvent.create({ data: { paymentId, provider, event: String(event).slice(0, 60), status: status ? String(status).slice(0, 40) : null, verified, payload } });
  } catch (err) {
    console.error('[payment] gagal mencatat event:', err.message);
  }
}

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
  if (mode === 'sumopod') return startSumopodPayment(order);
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

/**
 * Sumopod: pakai ulang link QRIS yang masih berlaku, atau buat yang baru.
 * order_id ke Sumopod diberi akhiran unik supaya pelanggan bisa membuat link baru bila yang lama kedaluwarsa.
 */
async function startSumopodPayment(order) {
  const p = order.payment;
  if (p && p.provider === 'SUMOPOD' && p.status === 'PENDING' && p.redirectUrl && (!p.expiresAt || p.expiresAt > new Date())) {
    return { mode: 'sumopod', paymentUrl: p.redirectUrl, expiresAt: p.expiresAt, sandbox: sumopod.config().sandbox };
  }

  const minutesLeft = Math.max(1, Math.round((order.paymentExpiresAt - Date.now()) / 60000));
  const providerOrderId = `${order.orderCode}-${Date.now().toString(36).toUpperCase()}`;
  const site = String(process.env.CLIENT_URL || '').split(',')[0].trim().replace(/\/$/, '');
  const res = await sumopod.createPayment({
    orderId: providerOrderId,
    amount: order.totalPrice,
    expiresInHours: Math.max(1, Math.ceil(minutesLeft / 60)),
    successUrl: site && `${site}/pesanan/${order.id}?bayar=selesai`,
    cancelUrl: site && `${site}/pesanan/${order.id}?bayar=batal`,
  });

  // Link berlaku sampai yang lebih dulu: batas bayar pesanan atau batas link Sumopod.
  const linkExpiry = res.expires_at ? new Date(res.expires_at) : null;
  const expiresAt = linkExpiry && order.paymentExpiresAt ? new Date(Math.min(linkExpiry, order.paymentExpiresAt)) : linkExpiry || order.paymentExpiresAt;
  const data = {
    midtransOrderId: providerOrderId, // kolom referensi gateway (nama lama dari Midtrans)
    provider: 'SUMOPOD',
    providerPaymentId: res.payment_id,
    providerStatus: res.status || 'pending',
    redirectUrl: res.payment_link_url,
    snapToken: null,
    amount: order.totalPrice,
    fee: res.fee ?? null,
    netAmount: res.net_amount ?? null,
    paymentType: 'sumopod_qris',
    status: 'PENDING',
    paidAt: null,
    expiresAt,
  };
  const payment = await prisma.payment.upsert({ where: { orderId: order.id }, create: { orderId: order.id, ...data }, update: data });
  await logEvent(prisma, { paymentId: payment.id, provider: 'SUMOPOD', event: 'payment.created', status: res.status, verified: true, payload: res });
  return { mode: 'sumopod', paymentUrl: res.payment_link_url, expiresAt, sandbox: sumopod.config().sandbox };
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
async function markPaid(orderId, { paymentType = null, reference = null, note = null, provider = null, proof = null } = {}) {
  const order = await prisma.order.findUnique({ where: { id: orderId } });
  if (!order) throw httpError(404, 'Pesanan tidak ditemukan.');

  const paidAt = new Date();
  const outcome = await withRowLocks([{ table: 'orders', id: order.id }], async (tx) => {
    const fresh = await tx.order.findUnique({ where: { id: order.id }, include: { payment: true } });
    if (fresh.payment?.status === 'PAID') return { result: 'already' };
    if (!['WAITING_PAYMENT', 'EXPIRED', 'CANCELLED'].includes(fresh.status)) return { result: 'already' };

    const payment = await tx.payment.upsert({
      where: { orderId: order.id },
      create: {
        orderId: order.id,
        midtransOrderId: reference || order.orderCode,
        amount: order.totalPrice,
        paymentType,
        provider,
        status: 'PAID',
        paidAt,
        expiresAt: order.paymentExpiresAt,
        ...(proof ? { proof } : {}),
      },
      update: { status: 'PAID', paidAt, paymentType, ...(provider ? { provider } : {}), ...(proof ? { proof } : {}) },
    });
    await logEvent(tx, { paymentId: payment.id, provider: provider || 'SYSTEM', event: 'payment.paid', status: 'PAID', verified: true, payload: { paymentType, note } });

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
  return markPaid(order.id, { paymentType: 'simulate', reference: `SIM-${order.orderCode}`, provider: 'SIMULATE' });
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
    provider: 'MANUAL',
    proof: { method, reference: ref || null, confirmedBy: admin.name, confirmedAt: new Date().toISOString() },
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
    await markPaid(order.id, { paymentType: n.payment_type || null, provider: 'MIDTRANS', proof: n });
  } else if (['expire', 'cancel', 'deny'].includes(status) && order.status === 'WAITING_PAYMENT') {
    await markExpired(order.id);
  }
}

/**
 * Webhook Sumopod (payment.completed / payment.failed / payment.expired).
 * Semua kiriman dicatat sebagai PaymentEvent; hanya yang terverifikasi (token / tanda tangan) yang diproses.
 * @param body     isi webhook (JSON)
 * @param meta     { verified, method, simulated }
 */
async function handleSumopodWebhook(body, { verified = false, method = 'none', simulated = false } = {}) {
  const n = sumopod.parseWebhook(body);
  const payment = await prisma.payment.findFirst({
    where: { OR: [n.paymentId ? { providerPaymentId: String(n.paymentId) } : undefined, n.orderId ? { midtransOrderId: String(n.orderId) } : undefined].filter(Boolean) },
    include: { order: true },
  });
  await logEvent(prisma, {
    paymentId: payment?.id ?? null,
    provider: 'SUMOPOD',
    event: simulated ? `${n.event} (simulasi sandbox)` : n.event,
    status: n.status || n.outcome,
    verified,
    payload: { ...body, _verification: simulated ? 'simulasi-admin' : method },
  });

  if (!verified) throw httpError(401, 'Webhook tidak terverifikasi.');
  if (!payment) {
    console.warn(`[sumopod] webhook untuk pembayaran tidak dikenal: payment_id=${n.paymentId} order_id=${n.orderId}`);
    return { ignored: true };
  }

  // Data dari gateway disimpan sebagai bukti pembayaran.
  const proof = {
    provider: 'SUMOPOD',
    event: n.event,
    status: n.status,
    payment_id: n.paymentId,
    order_id: n.orderId,
    amount: n.amount,
    fee: n.fee,
    net_amount: n.netAmount,
    paid_at: n.paidAt ? n.paidAt.toISOString() : null,
    reference: n.paymentId ? `IDSMP-${n.paymentId}` : null,
    simulated,
    received_at: new Date().toISOString(),
  };
  await prisma.payment.update({
    where: { id: payment.id },
    data: {
      providerStatus: n.status || n.outcome,
      ...(n.fee != null ? { fee: n.fee } : {}),
      ...(n.netAmount != null ? { netAmount: n.netAmount } : {}),
      proof,
    },
  });

  if (n.outcome === 'paid') {
    // Jumlah harus sesuai tagihan (atau tagihan + biaya bila "Charge fee to customer" aktif).
    const total = payment.order.totalPrice;
    if (n.amount != null && n.amount !== total && n.amount - (n.fee || 0) !== total) {
      console.error(`[sumopod] jumlah tidak cocok untuk ${payment.order.orderCode}: ${n.amount} vs ${total}`);
      throw httpError(400, 'Jumlah pembayaran tidak sesuai tagihan.');
    }
    await markPaid(payment.orderId, {
      paymentType: 'sumopod_qris',
      provider: 'SUMOPOD',
      proof,
      note: `QRIS Sumopod ${n.paymentId || ''}${simulated ? ', simulasi sandbox' : ''}`.trim(),
    });
    if (n.paidAt) await prisma.payment.update({ where: { id: payment.id }, data: { paidAt: n.paidAt } });
    return { processed: 'paid' };
  }

  if ((n.outcome === 'expired' || n.outcome === 'failed') && payment.status === 'PENDING') {
    // Link QRIS tidak berlaku lagi; pelanggan bisa membuat link baru selama pesanan masih menunggu bayar.
    await prisma.payment.update({ where: { id: payment.id }, data: { status: n.outcome === 'expired' ? 'EXPIRED' : 'FAILED' } });
    ordersService.announceOrder(await ordersService.getOrderById(payment.orderId));
    return { processed: n.outcome };
  }
  return { processed: 'none' };
}

/**
 * KHUSUS SANDBOX: admin menyimulasikan "QRIS dibayar". QR di sandbox Sumopod tidak bisa dibayar
 * dengan aplikasi sungguhan, jadi ini mengirim data berbentuk webhook payment.completed ke
 * pemroses webhook yang SAMA dengan webhook asli. Ditolak bila memakai kunci Live.
 */
async function simulateSumopodPaid(admin, orderId) {
  if (!sumopod.config().sandbox) throw httpError(403, 'Simulasi hanya tersedia di mode sandbox Sumopod.');
  const payment = await prisma.payment.findFirst({ where: { orderId: Number(orderId), provider: 'SUMOPOD' }, include: { order: true } });
  if (!payment?.providerPaymentId) throw httpError(400, 'Pesanan ini belum punya link pembayaran QRIS Sumopod.');
  if (payment.status !== 'PENDING') throw httpError(400, 'Pembayaran ini tidak sedang menunggu.');
  const body = {
    event: 'payment.completed',
    data: {
      payment_id: payment.providerPaymentId,
      order_id: payment.midtransOrderId,
      amount: payment.amount,
      fee: payment.fee,
      net_amount: payment.netAmount,
      status: 'completed',
      paid_at: new Date().toISOString(),
      settled_at: null,
      simulated_by: admin.name,
    },
  };
  await handleSumopodWebhook(body, { verified: true, simulated: true });
  return ordersService.getOrderById(payment.orderId);
}

// ---------- Pemantauan pembayaran (admin) ----------

const ADMIN_PAYMENT_INCLUDE = {
  order: {
    select: {
      id: true,
      orderCode: true,
      status: true,
      totalPrice: true,
      startTime: true,
      cancelReason: true,
      customer: { select: { id: true, name: true, email: true, phone: true } },
      carType: { select: { name: true } },
    },
  },
};

async function adminListPayments({ status, provider, q } = {}) {
  const where = {
    ...(status ? { status } : {}),
    ...(provider ? { provider } : {}),
    ...(q
      ? {
          OR: [
            { midtransOrderId: { contains: q } },
            { providerPaymentId: { contains: q } },
            { order: { orderCode: { contains: q } } },
            { order: { customer: { name: { contains: q } } } },
          ],
        }
      : {}),
  };
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const [payments, grouped, paidToday] = await Promise.all([
    prisma.payment.findMany({ where, include: ADMIN_PAYMENT_INCLUDE, orderBy: { updatedAt: 'desc' }, take: 200 }),
    prisma.payment.groupBy({ by: ['status'], _count: { _all: true }, _sum: { amount: true } }),
    prisma.payment.aggregate({ where: { status: 'PAID', paidAt: { gte: startOfDay } }, _sum: { amount: true, netAmount: true }, _count: { _all: true } }),
  ]);
  const summary = Object.fromEntries(grouped.map((g) => [g.status, { count: g._count._all, amount: g._sum.amount || 0 }]));
  return {
    payments,
    summary,
    paidToday: { count: paidToday._count._all, amount: paidToday._sum.amount || 0, net: paidToday._sum.netAmount || 0 },
    gateway: { mode: paymentMode(), sumopodSandbox: paymentMode() === 'sumopod' && sumopod.config().sandbox },
  };
}

async function adminPaymentDetail(paymentId) {
  const payment = await prisma.payment.findUnique({
    where: { id: Number(paymentId) },
    include: { ...ADMIN_PAYMENT_INCLUDE, events: { orderBy: { createdAt: 'desc' }, take: 50 } },
  });
  if (!payment) throw httpError(404, 'Pembayaran tidak ditemukan.');
  return payment;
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
  handleSumopodWebhook,
  simulateSumopodPaid,
  adminListPayments,
  adminPaymentDetail,
  startExpiryJob,
};
