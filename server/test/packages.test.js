// Test paket dengan driver 12 & 24 jam (paket 4 jam tidak dijual lagi). Database test terpisah.
//   npm test
const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');
const { execSync } = require('node:child_process');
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
  SMTP_HOST: '',
  CLIENT_URL: 'http://localhost:5173',
});

execSync('npx prisma migrate deploy', { cwd: path.join(__dirname, '..'), env: process.env, stdio: 'pipe' });

const prisma = require('../src/config/db');
const app = require('../src/app');

const TAG = `PAKET-${Date.now()}`;
let base;
let server;
let token;
let carType;

async function call(p, { method = 'GET', body } = {}) {
  const res = await fetch(`${base}/api${p}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

const startIn = (days) => {
  const d = new Date(Date.now() + days * 86400000);
  d.setUTCHours(1, 0, 0, 0);
  return d;
};
const booking = (packageType, start, duration = 1) => ({
  carTypeId: carType.id,
  serviceType: 'WITH_DRIVER',
  packageType,
  duration,
  pickupCity: 'Palu',
  pickupAddress: 'Jl. Uji Paket No. 1, Palu',
  startTime: start.toISOString(),
});

before(async () => {
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  carType = await prisma.carType.create({
    data: { name: TAG, capacity: 7, transmission: 'AUTOMATIC', price4HoursDriver: 300000, price12HoursDriver: 500000, price24HoursDriver: 750000 },
  });
  await prisma.carUnit.create({ data: { carTypeId: carType.id, plateNumber: `DN ${String(Date.now()).slice(-4)} PK`, year: 2024, color: 'Putih' } });
  const r = await call('/auth/register', {
    method: 'POST',
    body: { name: 'Uji Paket', email: `paket-${Date.now()}@contoh.test`, password: 'Sewa2026aman', phone: '+62 812 2941 9850' },
  });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  token = r.json.data.token;
});

after(async () => {
  await prisma.order.deleteMany({ where: { carTypeId: carType.id } });
  await prisma.carType.delete({ where: { id: carType.id } });
  await prisma.user.deleteMany({ where: { email: { startsWith: 'paket-' } } });
  await new Promise((resolve) => server.close(resolve));
  await prisma.$disconnect();
});

describe('Paket dengan driver 12 & 24 jam', () => {
  test('24 jam: harga dari price24HoursDriver, selesai 24 jam per hari', async () => {
    const start = startIn(5);
    const r = await call('/bookings', { method: 'POST', body: booking('HOURS_24', start, 2) });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    assert.equal(r.json.data.packageType, 'HOURS_24');
    assert.equal(r.json.data.totalPrice, 750000 * 2);
    assert.equal(new Date(r.json.data.endTime).getTime() - start.getTime(), 2 * 24 * 3600000);
  });

  test('12 jam tetap bisa dipesan', async () => {
    const start = startIn(9);
    const r = await call('/bookings', { method: 'POST', body: booking('HOURS_12', start) });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    assert.equal(r.json.data.totalPrice, 500000);
    assert.equal(new Date(r.json.data.endTime).getTime() - start.getTime(), 12 * 3600000);
  });

  test('4 jam sudah tidak dijual', async () => {
    const r = await call('/bookings', { method: 'POST', body: booking('HOURS_4', startIn(12)) });
    assert.equal(r.status, 400);
  });

  test('ketersediaan mengirim harga 24 jam', async () => {
    const start = startIn(20);
    const end = new Date(start.getTime() + 24 * 3600000);
    const r = await call(`/availability?startTime=${encodeURIComponent(start.toISOString())}&endTime=${encodeURIComponent(end.toISOString())}&carTypeId=${carType.id}`);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const ct = r.json.data.find((x) => x.id === carType.id);
    assert.equal(ct.prices.price24HoursDriver, 750000);
  });
});
