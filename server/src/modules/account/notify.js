// Pengirim kode verifikasi (dipindahkan dari versi Dev 2). Saluran diatur lewat .env tanpa mengubah kode:
//   OTP_EMAIL_MODE    = simulate | smtp     (smtp: Gmail atau SMTP lain, memakai SMTP_* yang sama dengan email status pesanan)
//   OTP_WHATSAPP_MODE = simulate | fonnte   (fonnte.com: gateway WhatsApp Indonesia, isi FONNTE_TOKEN)
// Mode simulate tidak mengirim apa-apa: kode dicetak di log server (dan ditampilkan di layar saat development).
const nodemailer = require('nodemailer');

const isProd = () => process.env.NODE_ENV === 'production';

const otpModes = () => ({
  EMAIL: process.env.OTP_EMAIL_MODE || 'simulate',
  WHATSAPP: process.env.OTP_WHATSAPP_MODE || 'simulate',
});

/** true jika kode boleh ikut dikirim ke browser (hanya mode simulasi di luar production). */
const exposeDevCode = (channel) => !isProd() && otpModes()[channel] === 'simulate';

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

/** Nomor HP Indonesia ke format 62xxxxxxxxxx. */
function normalizePhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.startsWith('62')) return digits;
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  if (digits.startsWith('8')) return `62${digits}`;
  return digits;
}

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

async function sendOtp({ channel, to, code, purpose, name, ttlMin }) {
  const what = purpose === 'RESET_PASSWORD' ? 'atur ulang kata sandi' : purpose === 'ADMIN_LOGIN' ? 'masuk ke panel admin' : 'ganti kata sandi';
  // Untuk login admin: peringatan bila bukan pemilik akun yang mencoba masuk.
  const warn = purpose === 'ADMIN_LOGIN' ? ' Jika Anda tidak sedang masuk, kata sandi admin Anda mungkin diketahui orang lain: segera ganti kata sandi.' : '';
  const text = `Halo ${name || ''}, kode verifikasi Rental Mobil Iqra untuk ${what}: ${code}. Berlaku ${ttlMin} menit. Jangan berikan kode ini kepada siapa pun, termasuk yang mengaku admin.${warn}`;
  const mode = otpModes()[channel];

  if (mode === 'simulate') {
    console.log(`[OTP simulasi] ${channel} ke ${to}: ${code} (${purpose})`);
    return;
  }
  if (channel === 'EMAIL' && mode === 'smtp') {
    await smtp().sendMail({
      from: process.env.SMTP_FROM || process.env.SMTP_USER,
      to,
      subject: purpose === 'ADMIN_LOGIN' ? `Kode masuk admin ${code} - Rental Mobil Iqra` : `Kode verifikasi ${code} - Rental Mobil Iqra`,
      text,
      html: `<p>Halo ${escapeHtml(name || '')},</p><p>Kode verifikasi untuk ${what}:</p><p style="font-size:28px;font-weight:bold;letter-spacing:6px">${code}</p><p>Berlaku ${ttlMin} menit. Jangan berikan kode ini kepada siapa pun, termasuk yang mengaku admin.</p>${warn ? `<p style="color:#b91c1c"><strong>${escapeHtml(warn.trim())}</strong></p>` : ''}<p>Rental Mobil Iqra, Palu</p>`,
    });
    return;
  }
  if (channel === 'WHATSAPP' && mode === 'fonnte') {
    const res = await fetch('https://api.fonnte.com/send', {
      method: 'POST',
      headers: { Authorization: process.env.FONNTE_TOKEN || '' },
      body: new URLSearchParams({ target: normalizePhone(to), message: text }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.status === false) throw new Error(`Fonnte gagal: ${data.reason || res.status}`);
    return;
  }
  throw new Error(`Mode OTP tidak dikenal: ${channel}=${mode}`);
}

module.exports = { otpModes, exposeDevCode, sendOtp, normalizePhone };
