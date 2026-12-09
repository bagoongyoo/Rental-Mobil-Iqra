// Invoice + perjanjian sewa kendaraan dalam PDF (Dev 2), dibuat di server supaya isinya resmi
// (harga, status bayar, unit) dan sama untuk pelanggan maupun admin.
// Halaman 1: invoice. Halaman 2–3: perjanjian sewa (hanya bila pesanan sudah dibayar).
// CATATAN: teks perjanjian adalah draf standar, minta klien/ahli hukum meninjau sebelum dipakai resmi.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const PDFDocument = require('pdfkit');
const { siteInfo } = require('../site/site.service');

const LOGO_PATH = path.join(__dirname, '../../../assets/logo-wordmark-light.png');
const HAS_LOGO = fs.existsSync(LOGO_PATH);

const BRAND = '#0b6b55';
const INK = '#0f172a';
const MUTED = '#64748b';
const LINE = '#e2e8f0';
const TZ = 'Asia/Makassar';

const PACKAGE = {
  HOURS_4: { label: '4 jam / hari', unit: 'hari' },
  HOURS_12: { label: '12 jam / hari', unit: 'hari' },
  HOURS_24: { label: '24 jam / hari', unit: 'hari' },
  DAILY: { label: 'Harian', unit: 'hari' },
  MONTHLY: { label: 'Bulanan', unit: 'bulan' },
  YEARLY: { label: 'Tahunan', unit: 'tahun' },
};
const SERVICE = { WITH_DRIVER: 'Dengan driver', SELF_DRIVE: 'Lepas kunci' };
const PAID_STATUSES = ['PAID', 'CONFIRMED', 'ONGOING', 'COMPLETED'];

const STAMP = {
  WAITING_PAYMENT: { text: 'BELUM DIBAYAR', color: '#b45309' },
  PAID: { text: 'LUNAS', color: '#15803d' },
  CONFIRMED: { text: 'LUNAS', color: '#15803d' },
  ONGOING: { text: 'LUNAS', color: '#15803d' },
  COMPLETED: { text: 'LUNAS', color: '#15803d' },
  CANCELLED: { text: 'DIBATALKAN', color: '#b91c1c' },
  EXPIRED: { text: 'KEDALUWARSA', color: '#b91c1c' },
  REFUNDED: { text: 'DIKEMBALIKAN', color: '#475569' },
};

const PAYMENT_METHOD = {
  sumopod_qris: 'QRIS (Sumopod)',
  simulate: 'Simulasi (uji coba)',
  manual_transfer: 'Transfer bank (dikonfirmasi admin)',
  manual_cash: 'Tunai (dikonfirmasi admin)',
  qris: 'QRIS',
  bank_transfer: 'Transfer bank (virtual account)',
  gopay: 'GoPay',
  shopeepay: 'ShopeePay',
  credit_card: 'Kartu kredit',
};

const rupiah = (n) => `Rp${new Intl.NumberFormat('id-ID').format(Math.round(Number(n) || 0))}`;
const dateTime = (d) =>
  d
    ? `${new Intl.DateTimeFormat('id-ID', { timeZone: TZ, day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(d)).replace(/\./g, ':')} WITA`
    : '-';
const dateOnly = (d) => (d ? new Intl.DateTimeFormat('id-ID', { timeZone: TZ, day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(d)) : '-');

/** Kode verifikasi dokumen: berubah bila kode pesanan, total, atau waktu bayar diubah. */
function verificationCode(order) {
  const secret = process.env.JWT_SECRET || 'iqra';
  const base = `${order.orderCode}|${order.totalPrice}|${order.payment?.paidAt ? new Date(order.payment.paidAt).toISOString() : ''}`;
  return crypto.createHmac('sha256', secret).update(base).digest('hex').slice(0, 12).toUpperCase().replace(/(.{4})(?=.)/g, '$1-');
}

function paymentMethod(p) {
  if (!p?.paymentType) return p?.provider ? p.provider : '-';
  return PAYMENT_METHOD[p.paymentType] || p.paymentType.replace(/_/g, ' ');
}

function paymentReference(p) {
  if (!p) return '-';
  if (p.provider === 'SUMOPOD' && p.providerPaymentId) return `IDSMP-${p.providerPaymentId}`;
  return p.providerPaymentId || p.midtransOrderId || '-';
}

/** Menulis PDF ke `stream` (mis. res Express). */
function renderInvoicePdf(order, stream) {
  const site = siteInfo();
  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: 48, bottom: 56, left: 50, right: 50 },
    info: {
      Title: `Invoice ${order.orderCode} - ${site.name}`,
      Author: site.name,
      Subject: 'Invoice & perjanjian sewa kendaraan',
    },
  });
  doc.pipe(stream);

  const left = doc.page.margins.left;
  const right = doc.page.width - doc.page.margins.right;
  const width = right - left;
  // Pesanan aktif/selesai = lunas. Batal/refund tetap mencatat waktu bayar, tetapi tanpa perjanjian sewa.
  const paid = PAID_STATUSES.includes(order.status);
  const paidThenCancelled = !paid && Boolean(order.payment?.paidAt);
  const pkg = PACKAGE[order.packageType] || { label: order.packageType, unit: 'x' };
  const code = verificationCode(order);

  const header = (title, subtitle) => {
    doc.rect(0, 0, doc.page.width, 6).fill(BRAND);
    const contact = [site.address, site.whatsapp ? `WhatsApp +${site.whatsapp}` : '', site.email].filter(Boolean);
    const contactText = contact.length ? contact.join('\n') : 'Rental mobil dengan & tanpa driver';
    if (HAS_LOGO) {
      doc.image(LOGO_PATH, left, 26, { height: 28 });
      doc.fillColor(MUTED).font('Helvetica').fontSize(8.5).text(contactText, left, 60, { width: width / 2 });
    } else {
      doc.fillColor(BRAND).font('Helvetica-Bold').fontSize(18).text(site.name, left, 34, { width: width / 2 });
      doc.fillColor(MUTED).font('Helvetica').fontSize(8.5).text(contactText, left, doc.y + 2, { width: width / 2 });
    }
    const yAfterBrand = doc.y;
    doc.fillColor(INK).font('Helvetica-Bold').fontSize(20).text(title, left + width / 2, 30, { width: width / 2, align: 'right' });
    doc.fillColor(MUTED).font('Helvetica').fontSize(9).text(subtitle, left + width / 2, doc.y + 2, { width: width / 2, align: 'right' });
    const y = Math.max(yAfterBrand, doc.y) + 14;
    doc.moveTo(left, y).lineTo(right, y).strokeColor(LINE).lineWidth(1).stroke();
    doc.y = y + 14;
  };

  const footer = () => {
    const y = doc.page.height - 40;
    // Teks di bawah batas margin akan memicu halaman baru, jadi margin bawah dinolkan sementara.
    const bottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.fillColor(MUTED).font('Helvetica').fontSize(7.5)
      .text(`${site.name} · ${order.orderCode} · Kode verifikasi ${code} · Dibuat ${dateTime(new Date())}`, left, y, { width, align: 'center', lineBreak: false });
    doc.page.margins.bottom = bottom;
  };

  const label = (text, x, y, w) => doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(7.5).text(text.toUpperCase(), x, y, { width: w, characterSpacing: 0.6 });
  const value = (text, x, w, opts = {}) => doc.fillColor(INK).font(opts.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(opts.size || 10).text(text || '-', x, doc.y + 2, { width: w });

  // ================= HALAMAN 1: INVOICE =================
  header('INVOICE', `No. INV-${order.orderCode}\nTanggal ${dateOnly(order.createdAt)}`);

  // Cap status
  const stamp = STAMP[order.status] || { text: order.status, color: MUTED };
  doc.font('Helvetica-Bold').fontSize(11);
  const stampW = doc.widthOfString(stamp.text) + 24;
  const stampY = doc.y;
  doc.roundedRect(right - stampW, stampY, stampW, 22, 11).lineWidth(1.5).strokeColor(stamp.color).stroke();
  doc.fillColor(stamp.color).text(stamp.text, right - stampW, stampY + 6, { width: stampW, align: 'center' });

  // Ditagihkan kepada & detail pesanan
  const colW = (width - 20) / 2;
  const top = stampY;
  label('Ditagihkan kepada', left, top, colW);
  value(order.customer?.name, left, colW, { bold: true, size: 11 });
  doc.fillColor(MUTED).font('Helvetica').fontSize(9)
    .text([order.customer?.email, order.customer?.phone, order.customer?.address].filter(Boolean).join('\n') || '-', left, doc.y + 2, { width: colW });
  const yLeft = doc.y;

  label('Kode pesanan', left + colW + 20, top + 32, colW - 10);
  value(order.orderCode, left + colW + 20, colW - 10, { bold: true });
  doc.y += 4;
  label('Status pembayaran', left + colW + 20, doc.y, colW - 10);
  value(
    paid
      ? `Lunas · ${dateTime(order.payment?.paidAt)}`
      : paidThenCancelled
        ? `Dibayar ${dateTime(order.payment?.paidAt)} · ${order.status === 'REFUNDED' ? 'sudah dikembalikan' : 'menunggu refund'}`
        : stamp.text.charAt(0) + stamp.text.slice(1).toLowerCase(),
    left + colW + 20,
    colW - 10
  );
  doc.y = Math.max(yLeft, doc.y) + 22;

  // Tabel rincian
  const cols = [
    { title: 'Deskripsi', w: width * 0.52, align: 'left' },
    { title: 'Jumlah', w: width * 0.14, align: 'center' },
    { title: 'Harga', w: width * 0.17, align: 'right' },
    { title: 'Subtotal', w: width * 0.17, align: 'right' },
  ];
  let y = doc.y;
  doc.rect(left, y, width, 24).fill('#f1f5f9');
  let x = left;
  for (const c of cols) {
    doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(8).text(c.title.toUpperCase(), x + 8, y + 8, { width: c.w - 16, align: c.align, characterSpacing: 0.5 });
    x += c.w;
  }
  y += 32;

  const unitPrice = order.duration ? Math.round(order.totalPrice / order.duration) : order.totalPrice;
  const carName = order.carType?.name || 'Mobil';
  const details = [
    `${SERVICE[order.serviceType] || order.serviceType} · Paket ${pkg.label}`,
    `${dateTime(order.startTime)} s.d. ${dateTime(order.endTime)}`,
    order.carUnit ? `Unit: ${order.carUnit.plateNumber}${order.carUnit.color ? ` (${order.carUnit.color})` : ''}` : 'Unit: ditetapkan admin setelah pembayaran',
    order.serviceType === 'WITH_DRIVER' ? `Driver: ${order.driver?.name || 'ditetapkan admin setelah pembayaran'}` : null,
    `${order.serviceType === 'WITH_DRIVER' ? 'Jemput' : 'Antar'}: ${order.pickupAddress}, ${order.pickupCity}`,
  ].filter(Boolean);

  doc.fillColor(INK).font('Helvetica-Bold').fontSize(11).text(`Sewa ${carName}`, left + 8, y, { width: cols[0].w - 16 });
  doc.fillColor(MUTED).font('Helvetica').fontSize(8.5).text(details.join('\n'), left + 8, doc.y + 3, { width: cols[0].w - 16, lineGap: 1.5 });
  const rowBottom = doc.y;
  x = left + cols[0].w;
  const cells = [`${order.duration} ${pkg.unit}`, rupiah(unitPrice), rupiah(order.totalPrice)];
  cells.forEach((text, i) => {
    const c = cols[i + 1];
    doc.fillColor(INK).font(i === 2 ? 'Helvetica-Bold' : 'Helvetica').fontSize(10).text(text, x + 8, y, { width: c.w - 16, align: c.align });
    x += c.w;
  });
  y = Math.max(rowBottom, y + 14) + 12;
  doc.moveTo(left, y).lineTo(right, y).strokeColor(LINE).stroke();

  // Total
  y += 12;
  const totalX = left + width * 0.5;
  const totalW = width * 0.5;
  const totalRow = (k, v, bold) => {
    doc.fillColor(bold ? INK : MUTED).font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(bold ? 13 : 10);
    doc.text(k, totalX, y, { width: totalW / 2 });
    doc.text(v, totalX + totalW / 2, y, { width: totalW / 2 - 8, align: 'right' });
    y = doc.y + 6;
  };
  totalRow('Subtotal', rupiah(order.totalPrice));
  totalRow('Biaya layanan', rupiah(0));
  doc.moveTo(totalX, y).lineTo(right, y).strokeColor(LINE).stroke();
  y += 8;
  totalRow('Total', rupiah(order.totalPrice), true);
  if (paid) totalRow('Dibayar', rupiah(order.payment?.amount ?? order.totalPrice));

  // Info pembayaran
  y += 12;
  const boxH = paid || paidThenCancelled ? 74 : 58;
  doc.roundedRect(left, y, width, boxH, 10).fill('#f8fafc');
  doc.y = y + 12;
  label('Pembayaran', left + 14, doc.y, width - 28);
  const payLines = paid
    ? [`Metode: ${paymentMethod(order.payment)}`, `Referensi: ${paymentReference(order.payment)}`, `Waktu bayar: ${dateTime(order.payment?.paidAt)}`]
    : order.status === 'WAITING_PAYMENT'
      ? [`Belum dibayar. Bayar sebelum ${dateTime(order.paymentExpiresAt)} melalui halaman pesanan.`, 'Pesanan otomatis batal bila melewati batas waktu.']
      : [
          order.cancelReason ? `Alasan batal: ${order.cancelReason}` : 'Pesanan tidak aktif.',
          paidThenCancelled ? `Dibayar ${rupiah(order.payment?.amount ?? order.totalPrice)} melalui ${paymentMethod(order.payment)} (${paymentReference(order.payment)}).` : '',
          paidThenCancelled ? (order.status === 'REFUNDED' ? 'Dana sudah dikembalikan.' : 'Dana diproses refund oleh admin.') : '',
        ].filter(Boolean);
  doc.fillColor(INK).font('Helvetica').fontSize(9.5).text(payLines.join('\n'), left + 14, doc.y + 3, { width: width - 28, lineGap: 2 });

  doc.y = y + boxH + 22;
  doc.fillColor(MUTED).font('Helvetica').fontSize(8.5).text(
    paid
      ? 'Invoice ini sah tanpa tanda tangan basah. Perjanjian sewa kendaraan terlampir di halaman berikutnya.'
      : order.status === 'WAITING_PAYMENT'
        ? 'Perjanjian sewa kendaraan diterbitkan setelah pembayaran diterima.'
        : 'Pesanan ini tidak aktif sehingga tidak disertai perjanjian sewa.',
    left,
    doc.y,
    { width }
  );
  footer();

  // ================= HALAMAN 2+: PERJANJIAN SEWA =================
  if (paid) {
    doc.addPage();
    header('PERJANJIAN SEWA', `No. PSK-${order.orderCode}\nTanggal ${dateOnly(order.payment?.paidAt || order.createdAt)}`);

    const para = (text, opts = {}) => {
      if (doc.y > doc.page.height - 110) {
        footer();
        doc.addPage();
        doc.y = doc.page.margins.top;
      }
      doc.fillColor(INK).font(opts.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(opts.size || 9.5)
        .text(text, opts.indent ? left + 14 : left, doc.y, { width: opts.indent ? width - 14 : width, align: 'justify', lineGap: 2 });
      doc.y += opts.gap ?? 6;
    };

    para('Perjanjian ini dibuat secara elektronik antara:', { gap: 4 });
    para(`1. ${site.name}, selanjutnya disebut PEMILIK.`, { indent: true, gap: 2 });
    para(`2. ${order.customer?.name || '-'} (${order.customer?.email || '-'}${order.customer?.phone ? `, ${order.customer.phone}` : ''}), selanjutnya disebut PENYEWA.`, { indent: true, gap: 10 });

    para('Pasal 1 — Objek dan Masa Sewa', { bold: true, size: 10.5, gap: 4 });
    para(`Kendaraan ${carName}${order.carUnit ? ` dengan nomor polisi ${order.carUnit.plateNumber}` : ' (nomor polisi ditetapkan saat penyerahan)'}, layanan ${(SERVICE[order.serviceType] || '').toLowerCase()} paket ${pkg.label.toLowerCase()}, untuk ${order.duration} ${pkg.unit} mulai ${dateTime(order.startTime)} sampai ${dateTime(order.endTime)}. Lokasi ${order.serviceType === 'WITH_DRIVER' ? 'penjemputan' : 'serah terima'}: ${order.pickupAddress}, ${order.pickupCity}.`, { gap: 10 });

    para('Pasal 2 — Harga dan Pembayaran', { bold: true, size: 10.5, gap: 4 });
    para(`Harga sewa ${rupiah(order.totalPrice)} telah dibayar lunas pada ${dateTime(order.payment?.paidAt)} melalui ${paymentMethod(order.payment)} (referensi ${paymentReference(order.payment)}). Harga sudah termasuk ${order.serviceType === 'WITH_DRIVER' ? 'jasa driver dan ' : ''}asuransi dasar kendaraan, belum termasuk bahan bakar, tol, parkir, dan biaya lain di luar paket kecuali disepakati tertulis.`, { gap: 10 });

    para('Pasal 3 — Kewajiban Penyewa', { bold: true, size: 10.5, gap: 4 });
    const duties = order.serviceType === 'SELF_DRIVE'
      ? [
          'Memiliki SIM A yang masih berlaku dan KTP yang telah diverifikasi PEMILIK; kendaraan hanya dikemudikan oleh PENYEWA.',
          'Menggunakan kendaraan secara wajar sesuai peraturan lalu lintas, tidak untuk balapan, mengangkut barang terlarang, atau disewakan kembali.',
          'Tidak membawa kendaraan keluar wilayah yang disepakati tanpa izin tertulis PEMILIK.',
          'Mengembalikan kendaraan tepat waktu dalam kondisi dan jumlah bahan bakar seperti saat diserahkan.',
          'Menanggung denda tilang, kehilangan, dan kerusakan akibat kelalaian selama masa sewa sesuai penilaian bengkel resmi, dikurangi pertanggungan asuransi bila ada.',
        ]
      : [
          'Mematuhi arahan keselamatan driver dan tidak meminta driver melanggar peraturan lalu lintas.',
          'Tidak merokok, membawa barang terlarang, atau hewan di dalam kendaraan tanpa persetujuan PEMILIK.',
          'Menanggung kerusakan interior yang timbul karena kelalaian PENYEWA atau penumpangnya.',
          'Pemakaian melebihi jam paket dikenakan biaya tambahan sesuai tarif yang berlaku.',
        ];
    duties.forEach((d, i) => para(`${i + 1}. ${d}`, { indent: true, gap: 3 }));
    doc.y += 7;

    para('Pasal 4 — Kewajiban Pemilik', { bold: true, size: 10.5, gap: 4 });
    [
      'Menyerahkan kendaraan dalam keadaan layak jalan, bersih, dan dilengkapi STNK yang berlaku.',
      order.serviceType === 'WITH_DRIVER' ? 'Menyediakan driver berpengalaman yang memegang SIM yang sesuai dan tepat waktu.' : 'Memberikan bantuan darurat bila kendaraan mogok bukan karena kelalaian PENYEWA.',
      'Mengganti kendaraan setara atau mengembalikan dana sesuai sisa masa sewa bila kendaraan tidak dapat dipakai karena kerusakan teknis.',
    ].forEach((d, i) => para(`${i + 1}. ${d}`, { indent: true, gap: 3 }));
    doc.y += 7;

    para('Pasal 5 — Pembatalan dan Pengembalian Dana', { bold: true, size: 10.5, gap: 4 });
    para('Pembatalan oleh PENYEWA paling lambat 24 jam sebelum waktu mulai sewa melalui halaman pesanan. Dana dikembalikan setelah dipotong biaya administrasi yang berlaku. Pembatalan kurang dari 24 jam dilakukan dengan menghubungi PEMILIK.', { gap: 10 });

    para('Pasal 6 — Lain-lain', { bold: true, size: 10.5, gap: 4 });
    para(`Hal yang belum diatur mengikuti Syarat & Ketentuan ${site.name} dan diselesaikan secara musyawarah. Perselisihan yang tidak selesai secara musyawarah diselesaikan menurut hukum Republik Indonesia.`, { gap: 16 });

    // Persetujuan elektronik
    if (doc.y > doc.page.height - 180) {
      footer();
      doc.addPage();
      doc.y = doc.page.margins.top;
    }
    const boxY = doc.y;
    const half = (width - 16) / 2;
    [
      ['PEMILIK', site.name, 'Diterbitkan otomatis oleh sistem'],
      ['PENYEWA', order.customer?.name || '-', `Disetujui secara elektronik saat pembayaran\n${dateTime(order.payment?.paidAt)}`],
    ].forEach(([role, name, note], i) => {
      const bx = left + i * (half + 16);
      doc.roundedRect(bx, boxY, half, 92, 10).lineWidth(1).strokeColor(LINE).stroke();
      doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(7.5).text(role, bx + 14, boxY + 12, { width: half - 28, characterSpacing: 0.6 });
      doc.fillColor(INK).font('Helvetica-Bold').fontSize(11).text(name, bx + 14, boxY + 30, { width: half - 28 });
      doc.fillColor(MUTED).font('Helvetica').fontSize(8).text(note, bx + 14, boxY + 52, { width: half - 28, lineGap: 1.5 });
    });
    doc.y = boxY + 106;
    doc.fillColor(MUTED).font('Helvetica').fontSize(8).text(
      `Dokumen ini dibuat secara elektronik dan sah tanpa tanda tangan basah. Kode verifikasi ${code} dapat dicocokkan oleh admin ${site.name}.`,
      left,
      doc.y,
      { width, align: 'center' }
    );
    footer();
  }

  doc.end();
  return doc;
}

module.exports = { renderInvoicePdf, verificationCode, PAID_STATUSES };
