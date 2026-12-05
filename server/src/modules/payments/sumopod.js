// Klien Sumopod Managed Payment (QRIS). Dokumentasi: https://docs.sumopod.com/guides/managed-payment
//
// .env:
//   SUMOPOD_API_KEY         API key proyek (Dashboard → Managed Payment → Quick Start). Sandbox & Live berbeda.
//   SUMOPOD_BASE_URL        default https://api-pay-sandbox.sumopod.com (sandbox)
//   SUMOPOD_WEBHOOK_TOKEN   "Webhook Token" (whtok_...) — dicocokkan dengan header X-Webhook-Token, atau
//   SUMOPOD_WEBHOOK_SECRET  "Signing Secret" (whsec_...) — tanda tangan Svix (svix-id/svix-timestamp/svix-signature)
//
// Catatan dari pengujian sandbox (Desember 2026):
// - POST /api/v1/payments → 201 { payment_id, order_id, amount, fee, net_amount, currency,
//   payment_link_url, status: "pending", expires_at }.
// - success_return_url / cancel_return_url wajib https (localhost ditolak); bila dikosongkan, Sumopod
//   memakai URL bawaan proyek di dashboard.
// - Tidak ada endpoint publik untuk membaca status pembayaran: status final datang lewat webhook
//   (payment.completed / payment.failed / payment.expired).
const crypto = require('crypto');
const { httpError } = require('../../utils/httpError');

const DEFAULT_BASE = 'https://api-pay-sandbox.sumopod.com';

function config() {
  const baseUrl = String(process.env.SUMOPOD_BASE_URL || DEFAULT_BASE).replace(/\/$/, '');
  return {
    apiKey: process.env.SUMOPOD_API_KEY || '',
    baseUrl,
    webhookToken: process.env.SUMOPOD_WEBHOOK_TOKEN || '',
    webhookSecret: process.env.SUMOPOD_WEBHOOK_SECRET || '',
    sandbox: /sandbox/i.test(baseUrl),
  };
}

/** Buat pembayaran QRIS. Mengembalikan jawaban Sumopod apa adanya. */
async function createPayment({ orderId, amount, expiresInHours, successUrl, cancelUrl }) {
  const { apiKey, baseUrl } = config();
  if (!apiKey) throw httpError(500, 'SUMOPOD_API_KEY belum diisi.');
  const body = {
    order_id: orderId,
    amount,
    currency: 'IDR',
    expires_in_hours: expiresInHours,
    payment_method_type_code: 'QRIS',
    // Hanya URL https yang diterima Sumopod; selain itu biarkan memakai URL bawaan proyek.
    ...(successUrl && /^https:\/\//.test(successUrl) ? { success_return_url: successUrl } : {}),
    ...(cancelUrl && /^https:\/\//.test(cancelUrl) ? { cancel_return_url: cancelUrl } : {}),
  };

  let res;
  try {
    res = await fetch(`${baseUrl}/api/v1/payments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-Api-Key': apiKey },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
  } catch (err) {
    console.error('[sumopod] gagal terhubung:', err.message);
    throw httpError(502, 'Layanan pembayaran sedang tidak dapat dihubungi. Coba lagi sebentar.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.payment_link_url) {
    console.error('[sumopod] buat pembayaran gagal:', res.status, data.code || '', data.error || '', data.details || '');
    throw httpError(502, `Gagal membuat pembayaran QRIS${data.error ? `: ${data.error}` : ''}.`);
  }
  return data;
}

/** Verifikasi tanda tangan Svix: HMAC-SHA256(base64-decode(secret tanpa "whsec_"), `${id}.${timestamp}.${body}`). */
function verifySvix(headers, rawBody, secret) {
  const id = headers['svix-id'];
  const timestamp = headers['svix-timestamp'];
  const signatures = String(headers['svix-signature'] || '');
  if (!id || !timestamp || !signatures || !rawBody) return false;
  // Tolak kiriman lama/ulang (> 5 menit) untuk mencegah replay.
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;
  const key = Buffer.from(String(secret).replace(/^whsec_/, ''), 'base64');
  const expected = crypto.createHmac('sha256', key).update(`${id}.${timestamp}.${rawBody}`).digest('base64');
  return signatures.split(' ').some((part) => {
    const sig = part.split(',')[1] || '';
    return sig.length === expected.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
  });
}

/**
 * Apakah webhook benar dari Sumopod. Memakai Signing Secret (Svix) bila diisi, kalau tidak Webhook Token.
 * @returns {{ verified: boolean, method: string }}
 */
function verifyWebhook(headers, rawBody) {
  const { webhookToken, webhookSecret } = config();
  if (webhookSecret && headers['svix-signature']) {
    return { verified: verifySvix(headers, rawBody, webhookSecret), method: 'svix' };
  }
  if (webhookToken) {
    const got = String(headers['x-webhook-token'] || '');
    const ok = got.length === webhookToken.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(webhookToken));
    return { verified: ok, method: 'token' };
  }
  return { verified: false, method: 'none' };
}

/**
 * Baca isi webhook ke bentuk seragam. Dibuat toleran: isi bisa datar ({ payment_id, status, ... })
 * atau terbungkus ({ type|event, data: { ... } }), karena format pastinya belum dipublikasikan.
 */
function parseWebhook(body = {}) {
  const data = body.data && typeof body.data === 'object' ? body.data : body.payment && typeof body.payment === 'object' ? body.payment : body;
  const event = String(body.type || body.event || body.event_type || data.event || '').toLowerCase();
  const status = String(data.status || body.status || '').toLowerCase();
  const text = `${event} ${status}`;
  const outcome = /expire/.test(text)
    ? 'expired'
    : /fail|cancel|reject|void/.test(text)
      ? 'failed'
      : /complete|paid|success|settle/.test(text)
        ? 'paid'
        : 'other';
  const num = (v) => (v === undefined || v === null || v === '' || Number.isNaN(Number(v)) ? null : Math.round(Number(v)));
  return {
    event: event || (outcome !== 'other' ? `payment.${outcome === 'paid' ? 'completed' : outcome}` : 'unknown'),
    status,
    outcome,
    paymentId: data.payment_id || data.id || null,
    orderId: data.order_id || null,
    amount: num(data.amount),
    fee: num(data.fee),
    netAmount: num(data.net_amount),
    paidAt: data.paid_at ? new Date(data.paid_at) : null,
  };
}

module.exports = { config, createPayment, verifyWebhook, parseWebhook };
