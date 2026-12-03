// Pengirim email keamanan akun: kode 2FA login admin dan link atur ulang kata sandi.
// Mode diatur lewat .env tanpa mengubah kode:
//   OTP_EMAIL_MODE = simulate | smtp   (smtp: Gmail atau SMTP lain, memakai SMTP_* yang sama dengan email status pesanan)
// Mode simulate tidak mengirim apa-apa: kode / link dicetak di log server (dan ditampilkan di layar saat development).
const nodemailer = require('nodemailer');

const isProd = () => process.env.NODE_ENV === 'production';

const emailMode = () => process.env.OTP_EMAIL_MODE || 'simulate';

/** true jika kode / link boleh ikut dikirim ke browser (hanya mode simulasi di luar production). */
const exposeDevCode = () => !isProd() && emailMode() === 'simulate';

/** Kotak masuk kantor yang menerima semua link lupa kata sandi. Admin yang meneruskannya ke pemilik akun. */
const resetLinkRecipient = () => process.env.RESET_LINK_RECIPIENT || 'iqrarentcarr@gmail.com';

let transporter;
function smtp() {
  if (!transporter) {
    const port = Number(process.env.SMTP_PORT || 587);
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST || 'smtp.gmail.com',
      port,
      secure: port === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    });
  }
  return transporter;
}

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const sendMail = (msg) => smtp().sendMail({ from: process.env.SMTP_FROM || process.env.SMTP_USER, ...msg });

/** Kode 6 angka untuk 2FA login admin (dikirim ke email admin itu sendiri). */
async function sendOtp({ to, code, name, ttlMin }) {
  const warn = 'Jika Anda tidak sedang masuk, kata sandi admin Anda mungkin diketahui orang lain: segera ganti kata sandi.';
  const text = `Halo ${name || ''}, kode masuk panel admin Rental Mobil Iqra: ${code}. Berlaku ${ttlMin} menit. Jangan berikan kode ini kepada siapa pun. ${warn}`;

  if (emailMode() === 'simulate') {
    console.log(`[OTP simulasi] EMAIL ke ${to}: ${code} (ADMIN_LOGIN)`);
    return;
  }
  if (emailMode() !== 'smtp') throw new Error(`OTP_EMAIL_MODE tidak dikenal: ${emailMode()}`);
  await sendMail({
    to,
    subject: `Kode masuk admin ${code} - Rental Mobil Iqra`,
    text,
    html: `<p>Halo ${escapeHtml(name || '')},</p><p>Kode masuk panel admin:</p><p style="font-size:28px;font-weight:bold;letter-spacing:6px">${code}</p><p>Berlaku ${ttlMin} menit. Jangan berikan kode ini kepada siapa pun.</p><p style="color:#b91c1c"><strong>${warn}</strong></p><p>Rental Mobil Iqra, Palu</p>`,
  });
}

const ROLE_LABEL = { ADMIN: 'Admin', CUSTOMER: 'Pelanggan', DRIVER: 'Driver' };

/**
 * Link atur ulang kata sandi → email kantor (bukan ke pemilik akun).
 * Isinya data akun yang meminta supaya admin bisa memastikan orangnya dulu sebelum meneruskan link.
 */
async function sendResetLinkToOffice({ user, link, ttlMin, ip }) {
  const to = resetLinkRecipient();
  const when = new Date().toLocaleString('id-ID', { timeZone: 'Asia/Makassar', dateStyle: 'medium', timeStyle: 'short' });
  const rows = [
    ['Nama', user.name],
    ['Peran', ROLE_LABEL[user.role] || user.role],
    ['Email akun', user.email],
    ['No. HP', user.phone || '-'],
    ['Waktu', `${when} WITA`],
    ['IP peminta', ip || '-'],
  ];
  const steps = [
    'Pastikan yang meminta benar pemilik akun: hubungi nomor HP / email akun di atas, jangan nomor lain.',
    `Teruskan link di bawah HANYA ke pemilik akun (WhatsApp atau email). Link berlaku ${ttlMin} menit dan hanya bisa dipakai sekali.`,
    'Jika pemilik akun tidak merasa meminta, abaikan email ini. Kata sandinya tidak berubah.',
  ];
  const text = [
    'Permintaan atur ulang kata sandi - Rental Mobil Iqra',
    '',
    ...rows.map(([k, v]) => `${k}: ${v}`),
    '',
    ...steps.map((s, i) => `${i + 1}. ${s}`),
    '',
    `Link: ${link}`,
  ].join('\n');

  if (emailMode() === 'simulate') {
    console.log(`[Link reset simulasi] ke ${to} untuk ${user.email} (${user.role}): ${link}`);
    return;
  }
  if (emailMode() !== 'smtp') throw new Error(`OTP_EMAIL_MODE tidak dikenal: ${emailMode()}`);
  await sendMail({
    to,
    subject: `Lupa kata sandi: ${user.name} (${ROLE_LABEL[user.role] || user.role}) - Rental Mobil Iqra`,
    text,
    html: `<p><strong>Permintaan atur ulang kata sandi</strong></p>
<table style="border-collapse:collapse">${rows.map(([k, v]) => `<tr><td style="padding:2px 12px 2px 0;color:#64748b">${k}</td><td style="padding:2px 0"><strong>${escapeHtml(v)}</strong></td></tr>`).join('')}</table>
<ol>${steps.map((s) => `<li>${escapeHtml(s)}</li>`).join('')}</ol>
<p><a href="${escapeHtml(link)}" style="display:inline-block;background:#1d4ed8;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none;font-weight:bold">Link atur ulang kata sandi</a></p>
<p style="font-size:12px;color:#64748b;word-break:break-all">${escapeHtml(link)}</p>
<p>Rental Mobil Iqra, Palu</p>`,
  });
}

module.exports = { emailMode, exposeDevCode, resetLinkRecipient, sendOtp, sendResetLinkToOffice };
