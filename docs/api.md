# Daftar endpoint API

Base URL: `/api`. Auth memakai header `Authorization: Bearer <token>` (dari `/auth/login`).
Error selalu berbentuk `{ "message": "...", "details": { "field": "pesan" } }`.
Di production, error 5xx hanya berisi pesan umum (detail dicatat di log server).

Batas percobaan: login gagal 10× per 15 menit per IP+email, pendaftaran 10/jam per IP, seluruh API 1000 per 15 menit per IP (`429`).

| Method | Path | Peran | Keterangan |
|---|---|---|---|
| GET | `/health` | publik | cek server + database (200 sehat, 503 database putus); dipakai panel driver & pemantau uptime |
| GET | `/site` | publik | info website dari `.env`: `{ name, whatsapp, email, address, hours }` |
| POST | `/auth/register` | publik | daftar pelanggan |
| POST | `/auth/register-driver` | publik | daftar driver (status PENDING) |
| POST | `/auth/login` | publik | `{ email, password }` → `{ token, user }`. **Admin (2FA):** → `{ twoFactor: true, challenge, sentTo, resendInSec }`, kode 6 angka dikirim ke email admin |
| POST | `/auth/login/verify` | publik | `{ challenge, code }` → `{ token, user }` (langkah kedua login admin) |
| POST | `/auth/login/resend` | publik | `{ challenge }` kirim ulang kode 2FA (jeda 60 detik, maks. 5/jam) |
| GET/PATCH | `/auth/me` | login | profil sendiri |
| GET | `/cars/cities` | publik | kota yang punya unit aktif |
| GET | `/cars/types`, `/cars/types/:id` | publik | tipe mobil aktif + harga |
| GET | `/cars/fees` | publik | biaya tambahan `{ serviceFee, deliveryFee }` (antar unit hanya lepas kunci) |
| GET | `/availability/search?service&package&city&startAt&quantity` | publik | stok per tipe di jadwal itu |
| POST | `/bookings` | pelanggan | buat pesanan (cek stok, cek KTP/SIM untuk lepas kunci). Opsional `pickupLat`/`pickupLng` (titik akurat, maks. 150 km dari Palu) |
| GET | `/bookings`, `/bookings/:id` | pelanggan | pesanan sendiri |
| GET | `/bookings/dashboard` | pelanggan | ringkasan dashboard: sewa berjalan, jadwal terdekat, tagihan, dokumen, statistik |
| POST | `/bookings/:id/cancel` | pelanggan | batalkan `{ reason? }`; yang sudah dibayar paling lambat 24 jam sebelum mulai. Alasan disimpan di `cancelReason` |
| GET | `/payments/config` | publik | `{ mode: simulate|manual|midtrans, clientKey, isProduction, manual? }`; `manual` berisi rekening & WhatsApp untuk mode manual |
| POST | `/payments/:bookingId/pay` | pelanggan | simulasi, info bayar manual, token Midtrans Snap, atau `{ mode: 'sumopod', paymentUrl }` (link QRIS, dipakai ulang selama berlaku) |
| POST | `/payments/sumopod/webhook` | Sumopod | webhook QRIS (`X-Webhook-Token` atau tanda tangan Svix); semua kiriman dicatat di `payment_events` |
| POST | `/payments/:bookingId/sumopod/simulate-paid` | admin | KHUSUS sandbox: simulasikan QRIS dibayar lewat jalur webhook yang sama |
| GET | `/payments/admin?status=&q=` | admin | pemantauan pembayaran: daftar, ringkasan (lunas hari ini, menunggu, gagal) |
| GET | `/payments/admin/:paymentId` | admin | detail pembayaran + bukti dari gateway + riwayat event |
| POST | `/payments/:bookingId/confirm-manual` | admin | `{ method: TRANSFER|CASH|QRIS|OTHER, reference? }` tandai lunas pembayaran di luar gateway, catat pemasukan |
| POST | `/payments/:bookingId/simulate-success` | pelanggan | hanya `PAYMENT_MODE=simulate` (tidak pernah aktif di production) |
| POST | `/payments/midtrans/notify` | Midtrans | webhook (cek signature SHA512) |
| GET | `/documents/mine` | login | status KTP/SIM sendiri |
| POST | `/documents` | login | multipart `type`, `file` → WebP privat |
| GET | `/documents/:id/file` | pemilik/admin | gambar dokumen |
| GET | `/documents?status=PENDING` | admin | antrian verifikasi |
| PATCH | `/documents/:id/review` | admin | `{ status: APPROVED/REJECTED, rejectReason }` |
| GET | `/dashboard` | admin | ringkasan: `todo` (perlu ditugaskan, dokumen, driver), `stats`, `month` (pemasukan/pengeluaran/laba), `latestOrders`, `serviceReminders` |
| GET | `/users?role=CUSTOMER\|DRIVER&q` | admin | daftar pengguna (tanpa akun terhapus) + status dokumen + jumlah pesanan + `previouslyDeleted` |
| GET | `/users?deleted=1&role&q` | admin | daftar akun terhapus (pelanggan + driver jika `role` kosong): `deletedEmail`, `deletedAt`, `deletedBy` (`SELF`/`ADMIN`), `deleteReason` |
| PATCH | `/users/:id/status` | admin | `{ isActive }` blokir/aktifkan (admin & akun terhapus ditolak) |
| DELETE | `/users/:id` | admin | `{ reason? }` hapus akun pelanggan/driver (soft delete). 409 + `details.blocking` jika ada pesanan aktif |
| POST/PUT/DELETE | `/cars/types[/:id]` | admin | CRUD tipe + harga per paket (hapus ditolak jika masih punya unit/riwayat pesanan) |
| POST/DELETE | `/cars/types/:id/photo` | admin | multipart `photo` → WebP, menggantikan foto lama / hapus foto |
| GET/POST/PUT/DELETE | `/cars/units[/:id]` | admin | CRUD unit (plat `DN 1234 AB`, `color` nama warna, `colorHex` opsional `#rrggbb`), `?carTypeId&status&q` |
| POST/DELETE | `/cars/units/:id/photo` | admin | foto unit: multipart `photo` → WebP, menggantikan foto lama / hapus foto (tanpa foto, panel admin memakai foto tipe) |
| PATCH | `/cars/units/:id/status` | admin | `{ status: AVAILABLE\|RENTED\|MAINTENANCE }` |
| GET | `/orders?status&q`, `/orders/:id` | admin | daftar & detail + opsi unit/driver yang bebas |
| POST | `/orders/:id/assign` | admin | `{ unitId, driverId }` → Dikonfirmasi |
| POST | `/orders/:id/start` / `complete` / `cancel` / `refund` | admin | ubah status |
| GET | `/finance/summary?period=day\|week\|month\|year&date=YYYY-MM-DD&type` | admin | total, data grafik (per 3 jam / hari / bulan), per kategori, transaksi. Batas hari memakai WITA |
| GET | `/finance/export?period&date&type` | admin | file CSV (UTF-8 + BOM, ada baris total) |
| GET | `/finance/categories` | admin | `{ INCOME: [...], EXPENSE: [...] }` |
| POST | `/finance/transactions` | admin | `{ type, category, amount, description?, transactionDate? }` transaksi manual |
| DELETE | `/finance/transactions/:id` | admin | hanya transaksi manual (otomatis dari pesanan/perawatan ditolak) |
| GET | `/maintenance?status&carUnitId`, `/maintenance/upcoming?days=7`, `/maintenance/:id` | admin | jadwal servis (+ `isOverdue`) |
| POST | `/maintenance` | admin | `{ carUnitId, serviceType, scheduledDate: YYYY-MM-DD, cost?, notes? }` (ditolak jika unit sudah ditugaskan ke pesanan di tanggal itu) |
| PATCH | `/maintenance/:id` | admin | ubah jadwal yang masih terbuka |
| POST | `/maintenance/:id/start` | admin | mulai servis → unit `MAINTENANCE` |
| POST | `/maintenance/:id/complete` | admin | `{ cost, completedDate?, notes?, nextInMonths? }` → biaya dicatat pengeluaran "Perawatan", unit kembali `AVAILABLE`, opsional buat jadwal berkala berikutnya |
| POST | `/maintenance/:id/cancel` | admin | batal |
| GET | `/drivers` | admin | semua driver |
| POST | `/drivers/:id/approve` / `reject` | admin | persetujuan driver |
| GET | `/drivers/me` | driver | profil, tugas aktif, riwayat |
| POST | `/drivers/me/ready` | driver | `{ ready, lat, lng }` (lat/lng wajib saat ready) |
| POST | `/drivers/me/tasks/:id/start` / `finish` | driver | mulai / selesai tugas |
| GET | `/tracking/drivers` | admin | posisi terakhir semua driver |
| GET | `/tracking/bookings/:id` | admin/pemilik | posisi driver + jejak order |

## Absen driver (Dev 3)

Urutan per tugas: **absen masuk di pool** (CONFIRMED) → foto kondisi mobil → mulai → **absen jemput di lokasi pelanggan** (ONGOING) → **absen pulang di pool** (ONGOING) → selesai.
Server menghitung jarak dari koordinat yang dikirim dan menolak di luar radius (`422`). Pool & radius diatur di `server/.env`: `POOL_NAME`, `POOL_LAT`, `POOL_LNG`, `POOL_RADIUS_METERS` (default 150), `PICKUP_RADIUS_METERS` (default 200). Absen jemput tanpa pin pelanggan diterima dengan `withinRadius: null` (dicek admin).
Mulai tugas oleh driver ditolak (`409`) tanpa absen masuk + foto kondisi; selesai ditolak tanpa absen jemput + pulang. Berlaku juga untuk `PATCH /orders/:id/status` oleh driver. Admin tidak terkena aturan ini.
Wajah **tidak** dicocokkan otomatis: setiap absen `PENDING` sampai admin menyetujui/menolak.

| Method | Path | Peran | Keterangan |
|---|---|---|---|
| GET | `/drivers/me/tasks/:orderId/attendance` | driver (tugasnya) / admin | `{ config: { pool, pickup }, records: { CHECK_IN, PICKUP, CHECK_OUT } }` |
| POST | `/drivers/me/tasks/:orderId/attendance` | driver | multipart `type` (CHECK_IN\|PICKUP\|CHECK_OUT), `photo` (≤ 1 MB), `lat`, `lng`, `accuracy?`, `notes?`. Ganti foto boleh selama belum disetujui |
| POST | `/drivers/me/tasks/:orderId/attendance/condition` | driver | multipart `photo`, `odometerKm?`, `notes?` → ditempel ke absen masuk |
| GET | `/drivers/attendance/:id/photo?kind=face\|condition` | pemilik / admin | foto WebP privat |
| GET | `/drivers/attendance?status=PENDING\|APPROVED\|REJECTED\|ALL&type=` | admin | antrian verifikasi + data driver & pesanan |
| PATCH | `/drivers/attendance/:id/review` | admin | `{ status: APPROVED\|REJECTED, reviewNote }` (tolak wajib alasan) |
| GET | `/drivers/:id/photo` | admin | foto profil driver (pembanding wajah) |

Socket: `attendance:new` (server → admin) saat absen masuk; `attendance:reviewed` (server → driver) setelah admin memutuskan.

## Catatan order

- Kolom order: `pickupLat`, `pickupLng` (titik jemput akurat), `cancelReason` (alasan batal), selain `notes` dari pelanggan.
- `PATCH /orders/:id/status`: hanya admin dan driver (driver: ONGOING/COMPLETED untuk tugasnya). Pelanggan ditolak 403 dan wajib memakai `POST /bookings/:id/cancel`. Perubahan status bersyarat (409 bila status baru saja berubah).
- Pembayaran yang masuk setelah order EXPIRED/CANCELLED tetap dicatat; order menjadi CANCELLED dengan `cancelReason` "perlu refund".

## Socket.IO

Koneksi: `io(URL, { auth: { token } })`. Token yang dibuat sebelum kata sandi diganti, atau milik akun terhapus, ditolak.

`order:join` (dengan ack `{ success }`) hanya diterima untuk pemilik pesanan, driver yang ditugaskan, atau admin.
Lokasi driver hanya disiarkan ke room pesanan yang memang ditugaskan kepadanya.

| Event | Arah | Isi |
|---|---|---|
| `driver:location` | driver → server | `{ lat, lng, accuracy }` (tiap 10 detik) |
| `driver:location` | server → admin, pelanggan order itu | `{ driverId, name, lat, lng, at, booking }` |
| `driver:status` | server → admin | driver mengubah status siap jalan |
| `driver:offline` | server → admin | koneksi driver putus |
| `booking:updated` | server → pelanggan, driver, admin | `{ id, code, status }` |

## Alur status order

```
PENDING_PAYMENT -> PAID -> CONFIRMED -> ONGOING -> COMPLETED
      |              |          |
      v              v          v
   EXPIRED       CANCELLED -> REFUNDED
   CANCELLED
```
Semua perubahan status lewat `server/src/modules/orders/orders.service.js`.

Keuangan otomatis: pembayaran lunas → pemasukan "Sewa Mobil"; status `REFUNDED` → pengeluaran "Refund" (sekali per pesanan); perawatan selesai → pengeluaran "Perawatan".

## Keamanan akun (`/api/account`, semua peran; rancangan Dev 2, dipasang ulang Dev 1)

| Metode | Path | Akses | Keterangan |
|---|---|---|---|
| POST | `/account/forgot-password` | publik | `{ email }`. Link sementara dikirim ke **email kantor** (`RESET_LINK_RECIPIENT`), bukan ke pemilik akun. Jawaban selalu sama agar email tidak bisa ditebak |
| POST | `/account/reset-password/check` | publik | `{ token }` → `{ name, email (disamarkan), expiresAt }` |
| POST | `/account/reset-password` | publik | `{ token, newPassword }`, link sekali pakai, perangkat lain otomatis keluar |
| POST | `/account/password` | login | `{ oldPassword, newPassword }`, balas token baru (token lama di perangkat lain tidak berlaku) |
| GET | `/account/delete-check` | pelanggan | `{ canDelete, blocking[], pendingPayment }` |
| DELETE | `/account` | pelanggan | `{ password, confirm: "HAPUS", reason? }`, soft delete |
| GET | `/account/admin/reset-requests?status=FAILED` | admin | Riwayat lupa kata sandi 30 hari: `{ email: { mode, recipient, ok, error?, hint? }, failed24h, items[] }`. Tiap item: `state` (ACTIVE/USED/REPLACED/EXPIRED), `emailStatus` (SENT/FAILED/SIMULATED/ADMIN/PENDING), `emailError`, `user` |
| POST | `/account/admin/reset-link` | admin | `{ userId }` (pelanggan/driver, bukan admin). Link baru **ditampilkan sekali ke admin**, tidak dikirim email; link lama akun itu hangus. Cadangan bila email ke kantor gagal |

Kata sandi baru minimal 8 karakter (sama dengan pendaftaran).

Admin menghapus akun pelanggan/driver lewat `DELETE /api/users/:id`; daftar akun terhapus di `GET /api/users?deleted=1`.
Token JWT membawa klaim `pwd` (versi kata sandi). Setiap request dicek ulang ke database: akun terhapus, diblokir, atau token sebelum ganti kata sandi langsung ditolak.
Lupa kata sandi tidak memakai kode OTP. Alurnya:
1. Pengguna mengisi email di `/lupa-sandi`.
2. Server membuat token acak (yang disimpan hanya hash SHA-256-nya), berlaku `RESET_LINK_TTL_MIN` menit (bawaan 30), sekali pakai. Link lama otomatis hangus.
3. Link `CLIENT_URL/atur-ulang-sandi#token=...` dikirim ke email kantor `RESET_LINK_RECIPIENT` (bawaan `iqrarentcarr@gmail.com`) bersama nama, peran, email, dan no. HP akun.
4. Admin memastikan orangnya (hubungi nomor/email akun), lalu meneruskan link ke pemilik akun.
Batas: 1 link per 2 menit dan maks. 3 link per jam per akun. Email dikirim lewat SMTP bila `OTP_EMAIL_MODE=smtp`. Mode simulasi mencetak link di terminal server, dan di luar production respons berisi `devLink`.
Kode OTP 6 angka sekarang hanya dipakai untuk 2FA login admin.

## Rating & ulasan (`/api/reviews`)

| Metode | Path | Akses | Keterangan |
|---|---|---|---|
| GET | `/reviews/summary` | publik | `{ [carTypeId]: { average, count } }` untuk lencana rating di kartu mobil |
| GET | `/reviews/car-types/:id` | publik | `{ average, count, distribution, reviews[] }`, nama pelanggan disamarkan ("Budi S."), tanpa email |
| POST | `/reviews` | pelanggan | `{ orderId, carRating 1–5, driverRating?, comment? }`. Hanya pesanan COMPLETED miliknya; pesanan dengan driver wajib `driverRating`. Kirim ulang = ubah (maks. 30 hari setelah selesai), 1 ulasan per pesanan |
| GET | `/reviews/driver/me` | driver | nilai rata-rata & 5 ulasan terbaru untuk driver itu |
| GET | `/reviews/admin` | admin | `?rating=&hidden=true\|false&q=`: daftar + ringkasan per driver |
| PATCH | `/reviews/:id/visibility` | admin | `{ isHidden }`: ulasan tersembunyi tidak tampil publik & tidak dihitung rata-rata |

Detail pesanan (`GET /bookings/:id`, `GET /orders/:id`) menyertakan `review`.

## Invoice & perjanjian sewa PDF (`/api/invoices`)

| Metode | Path | Akses | Keterangan |
|---|---|---|---|
| GET | `/invoices/:orderId` | pemilik pesanan / admin | `application/pdf`. Halaman 1 invoice (cap LUNAS / BELUM DIBAYAR / DIBATALKAN / DIKEMBALIKAN); bila sudah dibayar ditambah perjanjian sewa kendaraan + kode verifikasi. `?inline=1` untuk dibuka di browser. Pelanggan lain → 404, pesanan kedaluwarsa → 400 |

Teks perjanjian sewa adalah draf standar: minta klien meninjau sebelum dipakai resmi (`server/src/modules/invoices/invoice.pdf.js`).
