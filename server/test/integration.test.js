// Test integrasi logika uang, jadwal, dan stok (pemesanan bersamaan, pembayaran vs kedaluwarsa,
// aturan pembatalan). Berjalan di database TERPISAH yang dikosongkan tiap kali test dijalankan.
//
//   npm test
//
// Database test: TEST_DATABASE_URL (default mysql://root:@127.0.0.1:3306/rental_mobil_iqra_test).
// Demi keamanan, nama database wajib diakhiri "_test".
const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');
const { execSync } = require('node:child_process');
const crypto = require('node:crypto');
const path = require('node:path');
const http = require('node:http');

const TEST_DB = process.env.TEST_DATABASE_URL || 'mysql://root:@127.0.0.1:3306/rental_mobil_iqra_test';
if (!/_test(\?.*)?$/.test(TEST_DB)) throw new Error('TEST_DATABASE_URL harus menunjuk database yang namanya diakhiri "_test".');

Object.assign(process.env, {
  DATABASE_URL: TEST_DB,
  NODE_ENV: 'test',
  JWT_SECRET: 'test-secret-yang-cukup-panjang-untuk-jwt-0123456789abcdef',
  ADMIN_2FA: 'off',
  PAYMENT_MODE: 'simulate',
  OTP_EMAIL_MODE: 'simulate',
  MIDTRANS_SERVER_KEY: 'SB-Mid-server-test',
  SUMOPOD_WEBHOOK_TOKEN: 'whtok_test_1234567890',
  SUMOPOD_WEBHOOK_SECRET: `whsec_${Buffer.from('rahasia-svix-uji-0123456789').toString('base64')}`,
  SUMOPOD_BASE_URL: 'https://api-pay-sandbox.sumopod.com',
  SMTP_HOST: '',
  CLIENT_URL: 'http://localhost:5173',
});

const SERVER_DIR = path.join(__dirname, '..');
// Database test dibuat (bila belum ada) & disamakan dengan migrasi, sama seperti production.
execSync('npx prisma migrate deploy', {
  cwd: SERVER_DIR,
  env: process.env,
  stdio: 'pipe',
});

const bcrypt = require('bcryptjs');
const prisma = require('../src/config/db');
const app = require('../src/app');
const { initSocket } = require('../src/sockets');
const ordersService = require('../src/modules/orders/orders.service');
const paymentsService = require('../src/modules/payments/payments.service');

let base;
let server;
const DAY = 86400000;
let seq = 0;

async function call(p, { method = 'GET', token, body } = {}) {
  const res = await fetch(`${base}/api${p}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

async function customer() {
  seq += 1;
  const r = await call('/auth/register', {
    method: 'POST',
    body: { name: 'Pelanggan Uji', email: `pelanggan${seq}-${Date.now()}@contoh.test`, password: 'Sewa2026aman', phone: '+62 812 2941 9850' },
  });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  return { token: r.json.data.token, id: r.json.data.user.id };
}

async function login(email, password) {
  const r = await call('/auth/login', { method: 'POST', body: { email, password } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  return r.json.data.token;
}

/** Jadwal unik per test supaya stok antar test tidak saling memengaruhi. */
function slot(daysAhead) {
  const start = new Date(Date.now() + daysAhead * DAY);
  start.setUTCHours(1, 0, 0, 0);
  return start;
}

const bookingBody = (carTypeId, start, extra = {}) => ({
  carTypeId,
  serviceType: 'WITH_DRIVER',
  packageType: 'HOURS_12',
  duration: 1,
  pickupCity: 'Palu',
  pickupAddress: 'Jl. Uji No. 1, Palu',
  startTime: start.toISOString(),
  ...extra,
});

let adminToken;
let typeOne; // tipe dengan 1 unit
let typeTwo; // tipe dengan 2 unit
const drivers = [];

/** Kosongkan semua tabel database TEST (bukan database utama: nama wajib diakhiri _test, dicek di atas). */
async function emptyTestDatabase() {
  const [{ db }] = await prisma.$queryRaw`SELECT DATABASE() AS db`;
  if (!String(db).endsWith('_test')) throw new Error(`Menolak mengosongkan database "${db}".`);
  const tables = await prisma.$queryRaw`SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME <> '_prisma_migrations'`;
  await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 0');
    for (const { name } of tables) await tx.$executeRawUnsafe(`TRUNCATE TABLE \`${name}\``);
    await tx.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 1');
    // TRUNCATE ±20 tabel bisa > 5 detik (batas bawaan Prisma) di MySQL Windows.
  }, { timeout: 60_000, maxWait: 10_000 });
}

before(async () => {
  await emptyTestDatabase();
  const hash = await bcrypt.hash('Admin2026aman', 10);
  await prisma.user.create({ data: { name: 'Admin Uji', email: 'admin@contoh.test', password: hash, role: 'ADMIN', isApproved: true } });
  for (const n of [1, 2]) {
    const d = await prisma.user.create({
      data: {
        name: `Driver Uji ${n}`,
        email: `driver${n}@contoh.test`,
        password: hash,
        role: 'DRIVER',
        isApproved: true,
        driverProfile: { create: { licenseNumber: `SIM-UJI-${n}`, approvalStatus: 'APPROVED' } },
      },
    });
    drivers.push(d);
  }
  const prices = { price4HoursDriver: 300000, price12HoursDriver: 500000, priceDailySelfDrive: 400000 };
  typeOne = await prisma.carType.create({ data: { name: 'Mobil Satu Unit', capacity: 6, transmission: 'AUTOMATIC', ...prices } });
  typeTwo = await prisma.carType.create({ data: { name: 'Mobil Dua Unit', capacity: 6, transmission: 'MANUAL', ...prices } });
  await prisma.carUnit.create({ data: { carTypeId: typeOne.id, plateNumber: 'DN 1 AA', year: 2024, color: 'Putih' } });
  await prisma.carUnit.create({ data: { carTypeId: typeTwo.id, plateNumber: 'DN 2 AA', year: 2024, color: 'Hitam' } });
  await prisma.carUnit.create({ data: { carTypeId: typeTwo.id, plateNumber: 'DN 3 AA', year: 2024, color: 'Silver' } });

  server = http.createServer(app);
  initSocket(server);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  adminToken = await login('admin@contoh.test', 'Admin2026aman');
});

after(async () => {
  await new Promise((r) => server.close(r));
  await prisma.$disconnect();
});

describe('Pemesanan bersamaan', () => {
  test('15 pelanggan memesan unit terakhir serentak → hanya 1 berhasil', async () => {
    const custs = await Promise.all(Array.from({ length: 15 }, customer));
    const start = slot(10);
    const results = await Promise.all(custs.map((c) => call('/bookings', { method: 'POST', token: c.token, body: bookingBody(typeOne.id, start) })));
    const ok = results.filter((r) => r.status === 201);
    assert.equal(ok.length, 1, `berhasil ${ok.length}: ${results.map((r) => r.status).join(',')}`);
    assert.ok(results.filter((r) => r.status !== 201).every((r) => r.status === 409));
    assert.equal(await prisma.order.count({ where: { carTypeId: typeOne.id, startTime: start } }), 1);
  });

  test('dua admin menugaskan unit yang sama ke dua pesanan bentrok → hanya 1 berhasil', async () => {
    const [a, b] = [await customer(), await customer()];
    const start = slot(12);
    const o1 = (await call('/bookings', { method: 'POST', token: a.token, body: bookingBody(typeTwo.id, start) })).json.data;
    const o2 = (await call('/bookings', { method: 'POST', token: b.token, body: bookingBody(typeTwo.id, start) })).json.data;
    await paymentsService.markPaid(o1.id);
    await paymentsService.markPaid(o2.id);
    const unit = await prisma.carUnit.findFirst({ where: { carTypeId: typeTwo.id } });
    const r = await Promise.all([
      call(`/orders/${o1.id}/assign`, { method: 'PATCH', token: adminToken, body: { carUnitId: unit.id, driverId: drivers[0].id } }),
      call(`/orders/${o2.id}/assign`, { method: 'PATCH', token: adminToken, body: { carUnitId: unit.id, driverId: drivers[1].id } }),
    ]);
    assert.equal(r.filter((x) => x.status === 200).length, 1, r.map((x) => `${x.status} ${x.json.message}`).join(' | '));
    assert.equal(await prisma.order.count({ where: { id: { in: [o1.id, o2.id] }, carUnitId: unit.id } }), 1);
  });
});

describe('Pembayaran vs kedaluwarsa', () => {
  async function overdueOrder(cust, daysAhead) {
    const start = slot(daysAhead);
    return prisma.order.create({
      data: {
        orderCode: `UJI-${crypto.randomBytes(4).toString('hex')}`,
        customerId: cust.id,
        carTypeId: typeTwo.id,
        serviceType: 'WITH_DRIVER',
        packageType: 'HOURS_12',
        pickupCity: 'Palu',
        pickupAddress: 'Jl. Uji',
        startTime: start,
        endTime: new Date(start.getTime() + 12 * 3600000),
        totalPrice: 500000,
        paymentExpiresAt: new Date(Date.now() - 60000),
      },
    });
  }

  test('pembayaran dan cron kedaluwarsa bersamaan tidak menghasilkan "uang masuk tapi order EXPIRED"', async () => {
    const cust = await customer();
    for (let i = 0; i < 12; i++) {
      const order = await overdueOrder(cust, 20 + i);
      await Promise.allSettled([paymentsService.markPaid(order.id), ordersService.expireOverdueOrders()]);
      const fresh = await prisma.order.findUnique({ where: { id: order.id }, include: { payment: true } });
      const income = await prisma.transaction.count({ where: { orderId: order.id, type: 'INCOME' } });
      assert.ok(income <= 1, 'pemasukan ganda');
      if (income === 1) {
        assert.ok(['PAID', 'CANCELLED'].includes(fresh.status), `uang masuk tapi status ${fresh.status}`);
        if (fresh.status === 'CANCELLED') assert.equal(fresh.cancelReason, paymentsService.LATE_PAYMENT_REASON);
      } else {
        assert.equal(fresh.status, 'EXPIRED');
      }
    }
  });

  test('pembayaran yang datang setelah order EXPIRED dicatat dan ditandai perlu refund', async () => {
    const cust = await customer();
    const order = await overdueOrder(cust, 40);
    await ordersService.expireOverdueOrders();
    assert.equal((await prisma.order.findUnique({ where: { id: order.id } })).status, 'EXPIRED');

    await paymentsService.markPaid(order.id, { paymentType: 'bank_transfer' });
    const fresh = await prisma.order.findUnique({ where: { id: order.id }, include: { payment: true } });
    assert.equal(fresh.status, 'CANCELLED');
    assert.equal(fresh.cancelReason, paymentsService.LATE_PAYMENT_REASON);
    assert.equal(fresh.payment.status, 'PAID');
    assert.equal(await prisma.transaction.count({ where: { orderId: order.id, type: 'INCOME' } }), 1);

    await paymentsService.markPaid(order.id);
    assert.equal(await prisma.transaction.count({ where: { orderId: order.id, type: 'INCOME' } }), 1, 'dipanggil ulang tidak menambah pemasukan');
  });

  test('webhook Midtrans settlement telat (order sudah EXPIRED) tidak diabaikan', async () => {
    const cust = await customer();
    const order = await overdueOrder(cust, 42);
    await ordersService.expireOverdueOrders();
    const n = { order_id: order.orderCode, status_code: '200', gross_amount: '500000.00', transaction_status: 'settlement', payment_type: 'bank_transfer' };
    n.signature_key = crypto.createHash('sha512').update(`${n.order_id}${n.status_code}${n.gross_amount}${process.env.MIDTRANS_SERVER_KEY}`).digest('hex');
    const r = await call('/payments/midtrans/notify', { method: 'POST', body: n });
    assert.equal(r.status, 200);
    const fresh = await prisma.order.findUnique({ where: { id: order.id } });
    assert.equal(fresh.status, 'CANCELLED');
    assert.equal(fresh.cancelReason, paymentsService.LATE_PAYMENT_REASON);
  });

  test('konfirmasi bayar 5x bersamaan → pemasukan tercatat sekali', async () => {
    const cust = await customer();
    const o = (await call('/bookings', { method: 'POST', token: cust.token, body: bookingBody(typeTwo.id, slot(44)) })).json.data;
    await Promise.all(Array.from({ length: 5 }, () => call(`/payments/${o.id}/confirm-manual`, { method: 'POST', token: adminToken, body: { method: 'TRANSFER' } })));
    assert.equal(await prisma.transaction.count({ where: { orderId: o.id, type: 'INCOME' } }), 1);
    assert.equal((await prisma.order.findUnique({ where: { id: o.id } })).status, 'PAID');
  });
});

describe('Status bersyarat & pembatalan', () => {
  test('dua perubahan status bersamaan pada order yang sama → satu berhasil, satu 409', async () => {
    const cust = await customer();
    const o = (await call('/bookings', { method: 'POST', token: cust.token, body: bookingBody(typeTwo.id, slot(46)) })).json.data;
    await paymentsService.markPaid(o.id);
    const results = await Promise.allSettled([
      ordersService.updateOrderStatus(o.id, 'CANCELLED', { cancelReason: 'admin A' }),
      ordersService.updateOrderStatus(o.id, 'REFUNDED', { force: true }),
    ]);
    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    assert.equal(fulfilled.length, 1);
    assert.equal(results.find((r) => r.status === 'rejected').reason.statusCode, 409);
  });

  test('pelanggan tidak bisa membatalkan lewat PATCH /orders/:id/status', async () => {
    const cust = await customer();
    const o = (await call('/bookings', { method: 'POST', token: cust.token, body: bookingBody(typeTwo.id, slot(48)) })).json.data;
    const r = await call(`/orders/${o.id}/status`, { method: 'PATCH', token: cust.token, body: { status: 'CANCELLED', notes: 'timpa' } });
    assert.equal(r.status, 403);
    assert.equal((await prisma.order.findUnique({ where: { id: o.id } })).status, 'WAITING_PAYMENT');
  });

  test('aturan 24 jam: pesanan dibayar yang mulai < 24 jam lagi tidak bisa dibatalkan pelanggan', async () => {
    const cust = await customer();
    const soon = new Date(Date.now() + 10 * 3600000);
    const o = (await call('/bookings', { method: 'POST', token: cust.token, body: bookingBody(typeTwo.id, soon) })).json.data;
    await paymentsService.markPaid(o.id);
    const r = await call(`/bookings/${o.id}/cancel`, { method: 'POST', token: cust.token, body: { reason: 'berubah rencana' } });
    assert.equal(r.status, 400);
    assert.equal((await prisma.order.findUnique({ where: { id: o.id } })).status, 'PAID');
  });

  test('batal sah menyimpan alasan di kolom sendiri dan tidak menghapus titik GPS', async () => {
    const cust = await customer();
    const o = (await call('/bookings', { method: 'POST', token: cust.token, body: bookingBody(typeTwo.id, slot(50), { notes: 'Tunggu di lobi', pickupLat: -0.8917, pickupLng: 119.8707 }) })).json.data;
    assert.equal(o.pickupLat, -0.8917);
    await paymentsService.markPaid(o.id);
    const r = await call(`/bookings/${o.id}/cancel`, { method: 'POST', token: cust.token, body: { reason: 'berubah rencana' } });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const fresh = await prisma.order.findUnique({ where: { id: o.id } });
    assert.equal(fresh.status, 'CANCELLED');
    assert.equal(fresh.cancelReason, 'berubah rencana');
    assert.equal(fresh.notes, 'Tunggu di lobi');
    assert.equal(fresh.pickupLat, -0.8917);
    assert.equal(fresh.pickupLng, 119.8707);
  });

  test('KTP & SIM disetujui sekali tetap berlaku untuk sewa lepas kunci berikutnya', async () => {
    const cust = await customer();
    for (const type of ['KTP', 'SIM']) {
      await prisma.userDocument.create({ data: { userId: cust.id, type, filePath: `uji-${type}.webp`, status: 'APPROVED', verifiedAt: new Date() } });
    }
    const body = (days) => ({ ...bookingBody(typeTwo.id, slot(days)), serviceType: 'SELF_DRIVE', packageType: 'DAILY' });
    const first = await call('/bookings', { method: 'POST', token: cust.token, body: body(52) });
    const second = await call('/bookings', { method: 'POST', token: cust.token, body: body(54) });
    assert.equal(first.status, 201, JSON.stringify(first.json));
    assert.equal(second.status, 201, JSON.stringify(second.json));
  });
});

describe('Lupa & ganti kata sandi (link sementara lewat email kantor)', () => {
  async function freshCustomer() {
    seq += 1;
    const email = `lupa${seq}-${Date.now()}@contoh.test`;
    const r = await call('/auth/register', { method: 'POST', body: { name: 'Pelanggan Lupa', email, password: 'Sewa2026aman', phone: '+62 812 2941 9850' } });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    return { email, token: r.json.data.token, id: r.json.data.user.id };
  }
  const tokenOf = (devLink) => new URL(devLink).hash.replace('#token=', '');

  test('email tidak terdaftar dan terdaftar mendapat jawaban yang sama; link sekali pakai', async () => {
    const cust = await freshCustomer();
    const unknown = await call('/account/forgot-password', { method: 'POST', body: { email: 'tidak-ada@contoh.test' } });
    const known = await call('/account/forgot-password', { method: 'POST', body: { email: cust.email } });
    assert.equal(unknown.status, 200);
    assert.equal(known.status, 200);
    assert.equal(unknown.json.message, known.json.message);
    assert.equal(unknown.json.data.devLink, undefined);
    assert.match(known.json.data.devLink, /^http:\/\/localhost:5173\/atur-ulang-sandi#token=[A-Za-z0-9_-]{43}$/);

    const token = tokenOf(known.json.data.devLink);
    const row = await prisma.passwordResetToken.findFirst({ where: { userId: cust.id } });
    assert.notEqual(row.tokenHash, token, 'token asli tidak boleh tersimpan di database');

    const check = await call('/account/reset-password/check', { method: 'POST', body: { token } });
    assert.equal(check.status, 200, JSON.stringify(check.json));
    assert.ok(!check.json.data.email.includes(cust.email.split('@')[0]), 'email disamarkan');

    const ok = await call('/account/reset-password', { method: 'POST', body: { token, newPassword: 'BaruSekali2026' } });
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    const again = await call('/account/reset-password', { method: 'POST', body: { token, newPassword: 'LainLagi2026x' } });
    assert.equal(again.status, 400);

    await login(cust.email, 'BaruSekali2026');
    const oldSession = await call('/account/delete-check', { token: cust.token });
    assert.equal(oldSession.status, 401, 'sesi lama otomatis keluar');
  });

  test('minta link lagi < 2 menit tidak membuat link baru; link kedaluwarsa ditolak', async () => {
    const cust = await freshCustomer();
    const first = await call('/account/forgot-password', { method: 'POST', body: { email: cust.email } });
    const second = await call('/account/forgot-password', { method: 'POST', body: { email: cust.email } });
    assert.equal(second.status, 200);
    assert.equal(second.json.data.devLink, undefined);
    assert.equal(await prisma.passwordResetToken.count({ where: { userId: cust.id } }), 1);

    await prisma.passwordResetToken.updateMany({ where: { userId: cust.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const expired = await call('/account/reset-password', { method: 'POST', body: { token: tokenOf(first.json.data.devLink), newPassword: 'BaruSekali2026' } });
    assert.equal(expired.status, 400);
    assert.equal(expired.json.details.token, 'invalid');
  });

  test('ganti kata sandi saat masuk memakai kata sandi lama (tanpa kode)', async () => {
    const cust = await freshCustomer();
    const wrong = await call('/account/password', { method: 'POST', token: cust.token, body: { oldPassword: 'Salah2026xx', newPassword: 'BaruSekali2026' } });
    assert.equal(wrong.status, 400);
    assert.ok(wrong.json.details.oldPassword);
    const ok = await call('/account/password', { method: 'POST', token: cust.token, body: { oldPassword: 'Sewa2026aman', newPassword: 'BaruSekali2026' } });
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    assert.ok(ok.json.data.token);
    await login(cust.email, 'BaruSekali2026');
  });
});

describe('Lupa kata sandi: status email & cadangan di panel admin', () => {
  async function freshCustomer() {
    seq += 1;
    const email = `cadangan${seq}-${Date.now()}@contoh.test`;
    const r = await call('/auth/register', { method: 'POST', body: { name: 'Pelanggan Cadangan', email, password: 'Sewa2026aman', phone: '+62 812 2941 9851' } });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    return { email, token: r.json.data.token, id: r.json.data.user.id };
  }
  const tokenOf = (link) => new URL(link).hash.replace('#token=', '');
  /** Pengiriman email berjalan di latar belakang: tunggu sampai statusnya bukan PENDING lagi. */
  async function emailStatusOf(userId) {
    for (let i = 0; i < 100; i++) {
      const row = await prisma.passwordResetToken.findFirst({ where: { userId }, orderBy: { createdAt: 'desc' } });
      if (row && row.emailStatus !== 'PENDING') return row;
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error('status email tidak berubah');
  }

  test('mode simulasi tercatat SIMULATED', async () => {
    const cust = await freshCustomer();
    await call('/account/forgot-password', { method: 'POST', body: { email: cust.email } });
    assert.equal((await emailStatusOf(cust.id)).emailStatus, 'SIMULATED');
  });

  test('email gagal → FAILED di panel & dashboard; admin buat link baru → link lama hangus, link baru bisa dipakai', async () => {
    const cust = await freshCustomer();
    const saved = { OTP_EMAIL_MODE: process.env.OTP_EMAIL_MODE, SMTP_HOST: process.env.SMTP_HOST, SMTP_PORT: process.env.SMTP_PORT, SMTP_USER: process.env.SMTP_USER, SMTP_PASS: process.env.SMTP_PASS };
    // Server SMTP yang tidak ada: koneksi langsung ditolak.
    Object.assign(process.env, { OTP_EMAIL_MODE: 'smtp', SMTP_HOST: '127.0.0.1', SMTP_PORT: '1', SMTP_USER: 'uji@contoh.test', SMTP_PASS: 'x' });
    try {
      const r = await call('/account/forgot-password', { method: 'POST', body: { email: cust.email } });
      assert.equal(r.status, 200, 'peminta tetap mendapat jawaban yang sama');
      assert.equal(r.json.data.devLink, undefined);
      const row = await emailStatusOf(cust.id);
      assert.equal(row.emailStatus, 'FAILED');
      assert.ok(row.emailError);
    } finally {
      for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }

    const list = await call('/account/admin/reset-requests?status=FAILED', { token: adminToken });
    assert.equal(list.status, 200, JSON.stringify(list.json));
    const item = list.json.data.items.find((i) => i.user.id === cust.id);
    assert.equal(item.state, 'ACTIVE');
    assert.equal(item.emailStatus, 'FAILED');
    assert.ok(list.json.data.failed24h >= 1);
    const before = (await call('/dashboard', { token: adminToken })).json.data.todo.failedResetEmails;
    assert.ok(before >= 1);

    const made = await call('/account/admin/reset-link', { method: 'POST', token: adminToken, body: { userId: cust.id } });
    assert.equal(made.status, 200, JSON.stringify(made.json));
    assert.match(made.json.data.link, /^http:\/\/localhost:5173\/atur-ulang-sandi#token=[A-Za-z0-9_-]{43}$/);
    const after = (await call('/dashboard', { token: adminToken })).json.data.todo.failedResetEmails;
    assert.equal(after, before - 1, 'email gagal yang sudah diganti link admin tidak dihitung lagi');

    const rows = await prisma.passwordResetToken.findMany({ where: { userId: cust.id }, orderBy: { createdAt: 'asc' } });
    assert.ok(rows[0].revokedAt, 'link lama hangus');
    assert.equal(rows[1].emailStatus, 'ADMIN');

    const ok = await call('/account/reset-password', { method: 'POST', body: { token: tokenOf(made.json.data.link), newPassword: 'BaruSekali2026' } });
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    const used = (await call('/account/admin/reset-requests', { token: adminToken })).json.data.items.filter((i) => i.user.id === cust.id);
    assert.deepEqual(used.map((i) => i.state).sort(), ['REPLACED', 'USED']);
  });

  test('hanya admin; akun admin tidak bisa diatur ulang dari panel', async () => {
    const cust = await freshCustomer();
    assert.equal((await call('/account/admin/reset-requests', { token: cust.token })).status, 403);
    assert.equal((await call('/account/admin/reset-link', { method: 'POST', token: cust.token, body: { userId: cust.id } })).status, 403);
    const admin = await prisma.user.findUnique({ where: { email: 'admin@contoh.test' } });
    assert.equal((await call('/account/admin/reset-link', { method: 'POST', token: adminToken, body: { userId: admin.id } })).status, 403);
    assert.equal((await call('/account/admin/reset-link', { method: 'POST', token: adminToken, body: { userId: 99999999 } })).status, 404);
  });

  test('ganti kata sandi saat masuk membuat link yang tersisa hangus', async () => {
    const cust = await freshCustomer();
    // Lewat service langsung: endpoint publik dibatasi 10 permintaan/jam per IP, dan semua test memakai IP yang sama.
    const { devLink: link } = await require('../src/modules/account/account.service').requestResetLink(await prisma.user.findUnique({ where: { id: cust.id } }), '127.0.0.1');
    await call('/account/password', { method: 'POST', token: cust.token, body: { oldPassword: 'Sewa2026aman', newPassword: 'BaruSekali2026' } });
    const res = await call('/account/reset-password', { method: 'POST', body: { token: tokenOf(link), newPassword: 'LainLagi2026x' } });
    assert.equal(res.status, 400);
    assert.equal(res.json.details.token, 'invalid');
  });
});

describe('Webhook Sumopod (QRIS)', () => {
  async function sumopodPayment(daysAhead) {
    const cust = await customer();
    const o = (await call('/bookings', { method: 'POST', token: cust.token, body: bookingBody(typeTwo.id, slot(daysAhead)) })).json.data;
    const p = await prisma.payment.create({
      data: { orderId: o.id, midtransOrderId: `${o.orderCode}-T`, provider: 'SUMOPOD', providerPaymentId: crypto.randomUUID(), amount: o.totalPrice, fee: 3450, netAmount: o.totalPrice - 3450, status: 'PENDING', redirectUrl: 'https://contoh/link' },
    });
    return { o, p };
  }
  const hook = (body, headers) => fetch(`${base}/api/payments/sumopod/webhook`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });

  test('token salah ditolak & tetap tercatat; token benar → lunas + bukti + pemasukan', async () => {
    const { o, p } = await sumopodPayment(56);
    const body = { event: 'payment.completed', data: { payment_id: p.providerPaymentId, order_id: p.midtransOrderId, amount: o.totalPrice, fee: 3450, net_amount: o.totalPrice - 3450, status: 'completed', paid_at: new Date().toISOString() } };
    assert.equal((await hook(body, { 'X-Webhook-Token': 'whtok_salah' })).status, 401);
    assert.equal((await prisma.order.findUnique({ where: { id: o.id } })).status, 'WAITING_PAYMENT');
    assert.equal(await prisma.paymentEvent.count({ where: { paymentId: p.id, verified: false } }), 1);

    assert.equal((await hook(body, { 'X-Webhook-Token': process.env.SUMOPOD_WEBHOOK_TOKEN })).status, 200);
    const fresh = await prisma.order.findUnique({ where: { id: o.id }, include: { payment: true } });
    assert.equal(fresh.status, 'PAID');
    assert.equal(fresh.payment.provider, 'SUMOPOD');
    assert.equal(fresh.payment.proof.reference, `IDSMP-${p.providerPaymentId}`);
    assert.equal(await prisma.transaction.count({ where: { orderId: o.id, type: 'INCOME' } }), 1);
  });

  test('tanda tangan Svix sah diterima, tanda tangan palsu ditolak', async () => {
    const { o, p } = await sumopodPayment(58);
    const raw = JSON.stringify({ payment_id: p.providerPaymentId, order_id: p.midtransOrderId, amount: o.totalPrice, status: 'completed' });
    const id = 'msg_uji';
    const ts = String(Math.floor(Date.now() / 1000));
    const key = Buffer.from(process.env.SUMOPOD_WEBHOOK_SECRET.replace(/^whsec_/, ''), 'base64');
    const sig = crypto.createHmac('sha256', key).update(`${id}.${ts}.${raw}`).digest('base64');
    const send = (signature) => fetch(`${base}/api/payments/sumopod/webhook`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'svix-id': id, 'svix-timestamp': ts, 'svix-signature': signature }, body: raw });
    assert.equal((await send('v1,AAAApalsu')).status, 401);
    assert.equal((await send(`v1,${sig}`)).status, 200);
    assert.equal((await prisma.order.findUnique({ where: { id: o.id } })).status, 'PAID');
  });
});

describe('Rating & ulasan', () => {
  /** Pesanan dengan driver yang sudah selesai (dibayar → ditugaskan → berjalan → selesai). */
  async function completedOrder(days) {
    const cust = await customer();
    const o = (await call('/bookings', { method: 'POST', token: cust.token, body: bookingBody(typeTwo.id, slot(days)) })).json.data;
    await paymentsService.markPaid(o.id);
    await prisma.order.update({ where: { id: o.id }, data: { status: 'COMPLETED', driverId: drivers[0].id } });
    return { cust, o };
  }

  test('hanya pesanan selesai milik sendiri; driver wajib dinilai; ulasan bisa diubah tanpa dobel', async () => {
    const { cust, o } = await completedOrder(60);
    const other = await customer();
    // Pesanan orang lain → 404; pesanan belum selesai → 400.
    assert.equal((await call('/reviews', { method: 'POST', token: other.token, body: { orderId: o.id, carRating: 5, driverRating: 5 } })).status, 404);
    const pending = (await call('/bookings', { method: 'POST', token: cust.token, body: bookingBody(typeTwo.id, slot(62)) })).json.data;
    assert.equal((await call('/reviews', { method: 'POST', token: cust.token, body: { orderId: pending.id, carRating: 5 } })).status, 400);
    // Pesanan dengan driver tanpa nilai driver → 400; bintang di luar 1–5 → 400.
    assert.equal((await call('/reviews', { method: 'POST', token: cust.token, body: { orderId: o.id, carRating: 5 } })).status, 400);
    assert.equal((await call('/reviews', { method: 'POST', token: cust.token, body: { orderId: o.id, carRating: 6, driverRating: 5 } })).status, 400);
    // Driver & admin tidak boleh menulis ulasan pelanggan.
    const driverToken = await login('driver1@contoh.test', 'Admin2026aman');
    assert.equal((await call('/reviews', { method: 'POST', token: driverToken, body: { orderId: o.id, carRating: 5, driverRating: 5 } })).status, 403);

    const ok = await call('/reviews', { method: 'POST', token: cust.token, body: { orderId: o.id, carRating: 4, driverRating: 5, comment: 'Mobil bersih' } });
    assert.equal(ok.status, 201, JSON.stringify(ok.json));
    const edit = await call('/reviews', { method: 'POST', token: cust.token, body: { orderId: o.id, carRating: 5, driverRating: 4, comment: 'Mantap' } });
    assert.equal(edit.status, 201);
    assert.equal(await prisma.review.count({ where: { orderId: o.id } }), 1);

    const pub = await call(`/reviews/car-types/${typeTwo.id}`);
    assert.equal(pub.status, 200);
    assert.equal(pub.json.data.count, 1);
    assert.equal(pub.json.data.average, 5);
    assert.equal(pub.json.data.reviews[0].customerName, 'Pelanggan U.'); // nama disamarkan
    assert.equal(pub.json.data.reviews[0].customer, undefined); // email tidak bocor
    const summary = await call('/reviews/summary');
    assert.equal(summary.json.data[typeTwo.id].count, 1);

    const mine = await call('/reviews/driver/me', { token: driverToken });
    assert.equal(mine.json.data.average, 4);
  });

  test('admin menyembunyikan ulasan → hilang dari publik & rata-rata; pelanggan tidak bisa', async () => {
    const { cust, o } = await completedOrder(64);
    const r = await call('/reviews', { method: 'POST', token: cust.token, body: { orderId: o.id, carRating: 1, driverRating: 1, comment: 'spam spam' } });
    const before = (await call(`/reviews/car-types/${typeTwo.id}`)).json.data.count;
    assert.equal((await call(`/reviews/${r.json.data.id}/visibility`, { method: 'PATCH', token: cust.token, body: { isHidden: true } })).status, 403);
    assert.equal((await call(`/reviews/${r.json.data.id}/visibility`, { method: 'PATCH', token: adminToken, body: { isHidden: true } })).status, 200);
    const after = (await call(`/reviews/car-types/${typeTwo.id}`)).json.data;
    assert.equal(after.count, before - 1);
    assert.ok(after.reviews.every((x) => x.comment !== 'spam spam'));
    const admin = await call('/reviews/admin?hidden=true', { token: adminToken });
    assert.ok(admin.json.data.reviews.some((x) => x.id === r.json.data.id));
  });
});

describe('Invoice PDF', () => {
  test('pemilik & admin mengunduh PDF; pelanggan lain 404; tanpa login 401', async () => {
    const cust = await customer();
    const o = (await call('/bookings', { method: 'POST', token: cust.token, body: bookingBody(typeTwo.id, slot(66)) })).json.data;
    await paymentsService.markPaid(o.id);
    const get = (token) => fetch(`${base}/api/invoices/${o.id}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });

    const res = await get(cust.token);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'application/pdf');
    assert.match(res.headers.get('content-disposition'), new RegExp(`Invoice-${o.orderCode}\.pdf`));
    const buf = Buffer.from(await res.arrayBuffer());
    assert.equal(buf.subarray(0, 5).toString(), '%PDF-');
    // Sudah dibayar → invoice + perjanjian sewa (≥ 2 halaman).
    assert.ok((buf.toString('latin1').match(/\/Type \/Page\b/g) || []).length >= 2);

    assert.equal((await get(adminToken)).status, 200);
    const other = await customer();
    assert.equal((await get(other.token)).status, 404);
    assert.equal((await get(null)).status, 401);
    const driverToken = await login('driver2@contoh.test', 'Admin2026aman');
    assert.equal((await get(driverToken)).status, 403);
  });
});
