// Aturan kata sandi untuk semua peran (pelanggan, driver, admin), dipakai saat daftar,
// admin menambah driver, ganti kata sandi, dan lupa kata sandi. Login tidak memakai
// aturan ini, jadi akun lama dengan kata sandi lebih lemah tetap bisa masuk lalu menggantinya.
const { z } = require('zod');
const bcrypt = require('bcryptjs');

// Kata sandi yang paling sering ditebak (daftar kebocoran publik + variasi lokal).
const COMMON = new Set([
  'password', 'password1', 'password12', 'password123', 'passw0rd', 'qwerty123', 'qwertyuiop', 'asdfghjkl',
  '12345678', '123456789', '1234567890', '87654321', '11111111', '00000000', '12341234', '11223344',
  'abc12345', 'abcd1234', 'a1b2c3d4', '1q2w3e4r', '1qaz2wsx', 'zaq12wsx', 'iloveyou1', 'welcome1',
  'admin123', 'admin1234', 'admin12345', 'administrator', 'rahasia1', 'rahasia12', 'rahasia123',
  'bismillah', 'bismillah1', 'bismillah123', 'indonesia', 'indonesia1', 'indonesia123', 'sayang123',
  'katasandi', 'katasandi1', 'katasandi123', 'driver123', 'driver12345', 'rental123', 'iqra1234',
  'iqra12345', 'palu1234', 'palu12345', 'merdeka45', 'qwerty12', 'superman1', 'sukses123',
]);

const MIN = 8;
const MAX = 100;

/**
 * @returns {string|null} pesan kesalahan, atau null bila kata sandi boleh dipakai
 */
function passwordProblem(password, { email } = {}) {
  const pw = String(password || '');
  if (pw.length < MIN) return `Kata sandi minimal ${MIN} karakter.`;
  if (pw.length > MAX) return `Kata sandi maksimal ${MAX} karakter.`;
  if (!/\p{L}/u.test(pw) || !/\d/.test(pw)) return 'Kata sandi harus berisi huruf dan angka.';
  if (COMMON.has(pw.toLowerCase())) return 'Kata sandi ini terlalu umum dan mudah ditebak. Pilih yang lain.';
  if (/^(.)\1+$/.test(pw)) return 'Kata sandi terlalu mudah ditebak. Pilih yang lain.';
  const local = String(email || '').split('@')[0].toLowerCase();
  if (local.length >= 4 && pw.toLowerCase().includes(local)) return 'Kata sandi jangan memuat alamat email Anda.';
  return null;
}

/** Skema zod untuk kolom kata sandi baru (cek email dilakukan terpisah bila perlu). */
const zPassword = z.string().superRefine((pw, ctx) => {
  const problem = passwordProblem(pw);
  if (problem) ctx.addIssue({ code: 'custom', message: problem });
});

// Hash palsu untuk menyamakan waktu respons login saat email tidak terdaftar,
// supaya penyerang tidak bisa menebak email terdaftar dari lamanya jawaban server.
const DUMMY_HASH = bcrypt.hashSync('dummy-password-untuk-penyamaan-waktu', 10);
async function compareWithTiming(password, hash) {
  if (!hash) {
    await bcrypt.compare(String(password || ''), DUMMY_HASH);
    return false;
  }
  return bcrypt.compare(String(password || ''), hash);
}

module.exports = { passwordProblem, zPassword, compareWithTiming };
