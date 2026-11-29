# Keamanan Rental Mobil Iqra

Ringkasan perlindungan yang sudah aktif di aplikasi, dan hal yang harus dijaga tim saat mengoperasikannya.
Semua butir di bagian 1–6 sudah diuji otomatis (RBAC 61 cek, keamanan 21 cek, ditambah QA browser).

## 1. Akun dan login

| Perlindungan | Keterangan |
|---|---|
| Kata sandi di-hash (bcrypt) | Kata sandi tidak pernah disimpan dalam bentuk asli. Admin pun tidak bisa melihatnya. |
| Aturan kata sandi | Minimal 8 karakter, berisi huruf dan angka. Kata sandi umum ditolak (mis. `password123`, `admin12345`, `bismillah123`), begitu juga yang memuat email pemiliknya. Berlaku untuk daftar pelanggan, daftar driver, admin menambah driver, ganti kata sandi, dan lupa kata sandi (`server/src/utils/password.js`). |
| Batas tebak kata sandi | 10 kali gagal per 15 menit per IP + email. Ditambah 30 kali gagal per jam per akun dari IP mana pun, untuk menahan penyerang yang berganti-ganti IP. |
| Email terdaftar tidak bisa ditebak | Pesan dan waktu jawab login sama, baik email terdaftar maupun tidak. Lupa kata sandi juga selalu memberi jawaban yang sama. |
| Sesi otomatis berakhir | Token login berlaku 7 hari. Ganti kata sandi atau hapus akun langsung mengeluarkan semua perangkat lain, termasuk koneksi realtime. |
| Token tidak bisa dipalsukan | Ditandatangani `JWT_SECRET` (min. 32 karakter acak, wajib di production) dan hanya algoritma HS256 yang diterima. Token yang isinya diubah atau tanpa tanda tangan ditolak. |
| Driver perlu persetujuan | Akun driver baru tidak bisa masuk sampai disetujui admin. Akun yang diblokir langsung tertolak di semua perangkat. |
| Akun admin | Tidak bisa dibuat lewat pendaftaran publik, hanya lewat `npm run seed`. Di production password admin wajib diisi sendiri (min. 10 karakter). |

## 2. Hak akses per peran (RBAC)

- Setiap endpoint API memeriksa peran di server:
  - pelanggan tidak bisa membuka data admin atau driver;
  - driver tidak bisa membuka data admin atau pelanggan;
  - endpoint driver dan pelanggan juga menolak admin.
- Setiap pengguna hanya bisa membuka datanya sendiri:
  - pelanggan hanya pesanannya sendiri;
  - driver hanya tugas yang ditugaskan kepadanya;
  - foto KTP/SIM hanya bisa dibuka pemiliknya dan admin.
- Halaman website ikut mengecek peran ke server, jadi peran yang diubah manual di browser tidak membuka panel admin.
- Realtime (Socket.IO):
  - room pesanan hanya untuk pemilik, driver yang ditugaskan, dan admin;
  - lokasi driver hanya disiarkan ke pesanan yang memang tugasnya;
  - pelanggan tidak bisa mengirim lokasi palsu.
- Pembayaran tidak bisa dipalsukan:
  - pelanggan dan driver tidak bisa mengubah status menjadi lunas;
  - tombol bayar simulasi mati di production;
  - webhook Midtrans dicek tanda tangannya dan jumlahnya.

## 3. Data pribadi

- Semua lalu lintas melalui HTTPS (Caddy). HSTS memaksa browser selalu memakai HTTPS.
- Foto yang diunggah diproses ulang menjadi WebP. File yang bukan gambar ditolak, dan metadata foto (termasuk lokasi GPS di EXIF) ikut terbuang.
- Batas ukuran file foto 5 MB (foto kondisi 1 MB), dan data formulir 200 KB.
- Log server menyamarkan email (`bu***@gmail.com`) dan tidak mencatat kata sandi atau token.
- Database tidak dibuka ke internet, hanya bisa diakses aplikasi di jaringan Docker internal.

## 4. Serangan web umum

| Serangan | Perlindungan |
|---|---|
| SQL injection | Semua query lewat Prisma (parameterized), tanpa SQL mentah dari input pengguna. |
| XSS (menyisipkan skrip) | React meng-escape semua teks. Content-Security-Policy hanya mengizinkan skrip dari website sendiri, Midtrans, dan unpkg (Leaflet). Data pengguna di email juga di-escape. |
| Clickjacking | `X-Frame-Options: SAMEORIGIN` dan `frame-ancestors 'self'`. |
| CSRF | Login memakai token di header, bukan cookie, jadi situs lain tidak bisa mengirim permintaan atas nama pengguna. |
| Path traversal | Nama file foto divalidasi ketat sebelum dibaca dari disk. |
| Banjir permintaan | Batas 1000 request per 15 menit per IP untuk seluruh API. Lokasi driver lewat socket paling cepat tiap 2 detik, dan pesan socket maks. 64 KB. |
| Bocor detail teknis | Error server di production hanya menampilkan pesan umum. Header `X-Powered-By` disembunyikan. |
| Izin browser | `Permissions-Policy`: lokasi dan kamera hanya untuk website ini, sedangkan mikrofon, USB, dll. dimatikan. |

## 5. Konfigurasi dan dependensi

- Server **menolak menyala** di production bila `JWT_SECRET` lemah, masih contoh, atau `DATABASE_URL` dan `CLIENT_URL` kosong.
- `.env` tidak pernah di-commit, dan riwayat git sudah dicek bersih dari rahasia.
- `npm audit`:
  - client: 0 celah;
  - server production: 0 celah "high". Celah di Prisma CLI ditutup dengan `overrides` di `server/package.json`.
  - Sisa 2 "moderate" ada di `nodemon`, alat development yang tidak dijalankan di server.

## 6. Log keamanan

Cari di `docker compose logs app | grep "\[security\]"`:

- `login-gagal ... ip=... email=bu***@...` muncul tiap kali login gagal;
- `rate-limit ...` muncul saat batas percobaan tercapai. Kalau sering muncul dari satu IP, itu tanda serangan tebak kata sandi.

## 7. Yang harus dijaga tim (operasional)

1. **Jangan pernah membagikan isi `.env`** (JWT_SECRET, password database, kunci Midtrans, SMTP). Bila bocor, ganti `JWT_SECRET`: semua pengguna otomatis keluar dan perlu masuk lagi.
2. **Ganti password admin bawaan** dan pakai kata sandi unik yang panjang. Jangan memakai akun admin bersama-sama; buat satu akun admin per orang bila perlu.
3. **Update rutin:** `git pull && docker compose up -d --build` minimal sebulan sekali, dan jalankan `npm audit` sebelum rilis.
4. **Backup harian aktif** (`scripts/backup.sh`) dan salin ke luar server. Uji pemulihan sesekali.
5. **Server:** login SSH dengan kunci (bukan password), firewall hanya membuka port 22, 80, dan 443, dan aktifkan update keamanan otomatis Ubuntu (`unattended-upgrades`).
6. **Bila curiga dibobol:**
   1. ganti `JWT_SECRET` dan password admin;
   2. periksa log `[security]`;
   3. pulihkan dari backup bila data berubah.

## 8. Batasan yang diketahui

- Token login disimpan di browser (localStorage). Bila ada celah XSS, token bisa dicuri. Risikonya ditekan oleh Content-Security-Policy ketat dan React yang meng-escape semua teks. Pindah ke cookie httpOnly bisa dipertimbangkan nanti, tetapi butuh perubahan di seluruh client.
- Belum ada verifikasi dua langkah (2FA) untuk admin. Disarankan sebagai pengembangan berikutnya.
- Batas percobaan disimpan di memori server, jadi ter-reset saat server restart. Cukup untuk satu server. Bila nanti memakai banyak server, pindahkan ke Redis.
