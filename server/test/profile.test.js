// Test ubah profil sendiri (PATCH /api/profile). Database test terpisah, sama seperti integration.test.js.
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

let base;
let server;

async function call(p, { method = 'GET', token, body } = {}) {
  const res = await fetch(`${base}/api${p}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

async function register() {
  const r = await call('/auth/register', {
    method: 'POST',
    body: { name: 'Profil Uji', email: `profil-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@contoh.test`, password: 'Sewa2026aman', phone: '+62 812 2941 9850' },
  });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  return r.json.data;
}

before(async () => {
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await prisma.user.deleteMany({ where: { email: { startsWith: 'profil-' } } });
  await new Promise((resolve) => server.close(resolve));
  await prisma.$disconnect();
});

describe('Ubah profil (PATCH /api/profile)', () => {
  test('menyimpan nama, telepon (dirapikan), dan alamat; email tidak berubah', async () => {
    const { token, user } = await register();
    const r = await call('/profile', { method: 'PATCH', token, body: { name: '  Budi   Santoso ', phone: '081229419850', address: ' Jl. Sam Ratulangi  No. 5, Palu ', email: 'lain@contoh.test' } });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(r.json.data.user.name, 'Budi Santoso');
    assert.equal(r.json.data.user.phone, '+62 812 2941 9850');
    assert.equal(r.json.data.user.address, 'Jl. Sam Ratulangi No. 5, Palu');
    assert.equal(r.json.data.user.email, user.email);
    assert.equal(r.json.data.user.password, undefined);

    const me = await call('/auth/me', { token });
    assert.equal(me.json.data.user?.name ?? me.json.data.name, 'Budi Santoso');
  });

  test('alamat kosong dihapus (null)', async () => {
    const { token } = await register();
    await call('/profile', { method: 'PATCH', token, body: { name: 'Sari', phone: '+62 812 2941 9850', address: 'Palu' } });
    const r = await call('/profile', { method: 'PATCH', token, body: { name: 'Sari', phone: '+62 812 2941 9850', address: '' } });
    assert.equal(r.status, 200);
    assert.equal(r.json.data.user.address, null);
  });

  test('menolak nama berangka dan telepon tidak sah, dengan pesan per kolom', async () => {
    const { token } = await register();
    const r = await call('/profile', { method: 'PATCH', token, body: { name: 'B4di', phone: '123' } });
    assert.equal(r.status, 400);
    assert.ok(r.json.details?.name, JSON.stringify(r.json));
    assert.ok(r.json.details?.phone, JSON.stringify(r.json));
  });

  test('wajib login', async () => {
    const r = await call('/profile', { method: 'PATCH', body: { name: 'Tanpa Login', phone: '+62 812 2941 9850' } });
    assert.equal(r.status, 401);
  });
});
