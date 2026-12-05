# Panduan publish Rental Mobil Iqra

Panduan ini untuk tim yang memasang website di server sungguhan (production).
Semua perintah dijalankan di server Linux lewat SSH, kecuali disebut lain.

## Gambaran singkat

```
Pengunjung ──HTTPS──> Caddy (sertifikat otomatis) ──> app :5000 (website + API + Socket.IO) ──> MySQL
                                                       └─ volume storage/ (foto KTP/SIM, foto mobil, foto kondisi)
```

- Satu container `app` melayani website (hasil build React) dan API di domain yang sama, jadi tidak perlu atur CORS.
- **HTTPS wajib.** Browser hanya mengizinkan GPS di situs HTTPS. Tanpa HTTPS, pin lokasi jemput dan pelacakan driver tidak jalan di HP.
- Database dan foto disimpan di volume Docker, jadi tidak hilang saat container dibuat ulang.

## 1. Yang perlu disiapkan

| Kebutuhan | Keterangan |
|---|---|
| Server (VPS) | Ubuntu 22.04/24.04, minimal 1 vCPU, 2 GB RAM, 25 GB disk. Penyedia lokal (mis. IDCloudHost, Biznet Gio, Niagahoster VPS) memberi latensi lebih rendah untuk pengguna di Palu. |
| Domain | Mis. `rentalmobiliqra.com`. Buat DNS **A record** untuk `@` dan `www`, arahkan ke IP server. |
| Email pengirim | Gmail + App Password untuk awal; layanan email transaksional (Brevo, Mailgun, Amazon SES) bila volume besar. Dipakai untuk email status pesanan, kode 2FA admin, dan link lupa kata sandi (dikirim ke email kantor `RESET_LINK_RECIPIENT`). |
| Data bisnis | Nomor WhatsApp admin, email, alamat kantor, rekening untuk pembayaran manual. |
| Port | 80 dan 443 terbuka di firewall server. |

## 2. Pasang pertama kali

```bash
# 2.1 Pasang Docker
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker $USER   # keluar SSH lalu masuk lagi

# 2.2 Ambil kode
sudo mkdir -p /opt/rental-mobil-iqra && sudo chown $USER /opt/rental-mobil-iqra
git clone https://github.com/bagoongyoo/Rental-Mobil-Iqra.git /opt/rental-mobil-iqra
cd /opt/rental-mobil-iqra

# 2.3 Isi konfigurasi
cp .env.production.example .env
openssl rand -hex 24   # jalankan 2x: untuk MYSQL_PASSWORD dan MYSQL_ROOT_PASSWORD
openssl rand -hex 48   # untuk JWT_SECRET
nano .env              # isi semua bagian WAJIB + info website + rekening + SMTP

# 2.4 Nyalakan (build pertama ±3–5 menit)
docker compose up -d --build
docker compose logs -f app   # tunggu "Server Rental Mobil Iqra berjalan", Ctrl+C untuk keluar

# 2.5 Buat akun admin pertama (memakai SEED_ADMIN_* di .env)
docker compose exec app npm run seed
```

Buka `https://DOMAIN-ANDA`. Sertifikat HTTPS dibuat otomatis oleh Caddy dalam satu-dua menit setelah DNS mengarah ke server.

Server **menolak menyala** bila konfigurasi tidak aman, mis. `JWT_SECRET` kosong, terlalu pendek, atau masih nilai contoh. Pesan penyebabnya ada di `docker compose logs app`. Peringatan lain (SMTP belum diisi, rekening kosong) juga muncul di log saat start.

## 3. Cek setelah online

- [ ] Masuk sebagai admin di `/masuk`. Kode verifikasi (2FA) dikirim ke `SEED_ADMIN_EMAIL`, jadi pastikan email itu masuk ke kotak Gmail admin. Setelah berhasil, hapus `SEED_ADMIN_PASSWORD` dari `.env`.
- [ ] Panel admin: tambah tipe mobil (foto, harga) dan unit (plat nomor).
- [ ] Log server saat start menampilkan `📧 Email keamanan : SMTP terhubung`. Bila muncul `[email] SMTP GAGAL login`, ikuti saran di baris berikutnya (biasanya Sandi aplikasi Gmail salah).
- [ ] Daftar akun pelanggan baru, buka `/lupa-sandi`, lalu pastikan email berisi link atur ulang masuk ke kotak `RESET_LINK_RECIPIENT` (iqrarentcarr@gmail.com) dan linknya bisa dipakai.
- [ ] Panel admin → Pengguna → **Lupa kata sandi**: status email kantor tampil hijau, dan permintaan tadi berstatus *Email terkirim*. Bila email gagal, permintaan ditandai merah (juga di daftar tugas dashboard) dan admin bisa menekan **Buat link baru** lalu meneruskannya lewat WhatsApp.
- [ ] Buat pesanan percobaan dan pastikan halaman pesanan menampilkan rekening dan tombol WhatsApp. Di panel admin, buka pesanan itu, tekan **Konfirmasi pembayaran**, lalu tugaskan unit dan driver.
- [ ] Daftar sebagai driver di `/driver/daftar` dari HP, setujui di panel admin, lalu pastikan GPS menyala.
- [ ] Footer menampilkan Syarat & Ketentuan dan Kebijakan Privasi. **Klien perlu membaca dan menyesuaikan isinya** (`client/src/locales/*/translation.json`, bagian `legal`), terutama ketentuan pembatalan dan tanggung jawab penyewa.

## 4. Update ke versi baru

```bash
cd /opt/rental-mobil-iqra
bash scripts/backup.sh          # backup dulu
git pull
docker compose up -d --build    # migrasi database berjalan otomatis saat container menyala
docker compose logs --tail=50 app
```

Pengunjung yang sedang membuka website otomatis mendapat versi baru saat pindah halaman.

## 5. Backup

`scripts/backup.sh` menyimpan dump database dan arsip folder foto ke `backups/`, dan menghapus backup lebih dari 14 hari.

```bash
bash scripts/backup.sh                 # manual
crontab -e                             # otomatis tiap 02.30:
30 2 * * * cd /opt/rental-mobil-iqra && bash scripts/backup.sh >> backups/backup.log 2>&1
```

Salin isi `backups/` ke luar server secara berkala (mis. `rclone` ke Google Drive), karena backup di server yang sama ikut hilang bila servernya rusak.

**Mengembalikan backup:**

```bash
gunzip -c backups/db-YYYYMMDD-HHMMSS.sql.gz | docker compose exec -T db sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" rental_mobil_iqra'
docker compose exec -T app sh -c 'rm -rf /app/server/storage/* && tar -xzf - -C /app/server' < backups/storage-YYYYMMDD-HHMMSS.tar.gz
docker compose restart app
```

## 6. Pemantauan

- **Uptime:** daftarkan `https://DOMAIN-ANDA/api/health` di UptimeRobot atau Better Stack (gratis). Endpoint ini menjawab 200 bila server dan database sehat, 503 bila database putus.
- **Log:** `docker compose logs -f app` (satu baris per request, error ditandai `[Server Error]`). Log dibatasi 5 × 10 MB per container supaya disk tidak penuh.
- **Status container:** `docker compose ps` (kolom STATUS menampilkan `healthy`).

## 7. Pembayaran

Selama payment gateway belum aktif, pakai `PAYMENT_MODE=manual`:

1. Pelanggan memesan, lalu halaman pesanan menampilkan rekening (`MANUAL_BANK_*`) dan tombol kirim bukti ke WhatsApp admin (`SITE_WHATSAPP`).
2. Admin memeriksa uang masuk, lalu menekan **Konfirmasi pembayaran** di detail pesanan (metode: transfer, tunai, QRIS, atau lainnya).
3. Pesanan menjadi *Dibayar*, pemasukan tercatat di Keuangan, lalu admin menugaskan unit dan driver seperti biasa.

Batas waktu bayar mode manual default 3 jam (`PAYMENT_TIMEOUT_MINUTES`). Pesanan yang lewat batas otomatis batal.

Mode `simulate` (tombol bayar palsu) **tidak pernah aktif di production**, meskipun tertulis di `.env`.

**Beralih ke Midtrans** setelah akun production disetujui:

1. Di dashboard Midtrans, buka Settings → Payment → Notification URL dan isi `https://DOMAIN-ANDA/api/payments/midtrans/notify`.
2. Isi `.env`:
   - `PAYMENT_MODE=midtrans`;
   - `MIDTRANS_SERVER_KEY` dan `MIDTRANS_CLIENT_KEY` (production diawali `Mid-`);
   - `MIDTRANS_IS_PRODUCTION=true`.
3. Jalankan `docker compose up -d`.
4. Uji satu transaksi kecil. Admin tetap bisa memakai **Konfirmasi pembayaran** untuk pelanggan yang membayar tunai.

### Sumopod (QRIS)

Sudah terpasang dan diuji dengan sandbox Sumopod. Alurnya:
1. Pelanggan menekan **Bayar dengan QRIS** di halaman pesanan. Server membuat tagihan di Sumopod dan membuka halaman QRIS di tab baru. Tagihan yang masih berlaku dipakai ulang, bukan dibuat ganda.
2. Pelanggan scan QR. Sumopod mengirim **webhook** ke server, dan pesanan otomatis menjadi *Dibayar*. Pemasukan tercatat di Keuangan, dan halaman pelanggan serta admin ikut berubah secara realtime.
3. Admin memantau di **Admin → Pembayaran**: ringkasan, status, biaya gateway, dana bersih, bukti pembayaran (referensi `IDSMP-…`), dan riwayat webhook, termasuk webhook palsu yang ditolak.

Cara mengaktifkan:
1. Isi `.env`:
   - `PAYMENT_MODE=sumopod`;
   - `SUMOPOD_API_KEY` (dari Managed Payment → Quick Start);
   - `SUMOPOD_BASE_URL`.
2. Di Sumopod, buka Managed Payment → Settings → Webhook dan isi URL `https://DOMAIN-ANDA/api/payments/sumopod/webhook`. Salin **Webhook Token** ke `SUMOPOD_WEBHOOK_TOKEN`, atau **Signing Secret** ke `SUMOPOD_WEBHOOK_SECRET`.
3. Masih di Settings, buka **Redirect URLs** dan isi `https://DOMAIN-ANDA/pesanan`. Server juga mengirim URL kembali per pesanan bila situs memakai https.
4. Jalankan `docker compose up -d`, lalu tekan **Save & Test** di pengaturan webhook. Event uji akan muncul di log server, dan event untuk pembayaran yang dikenal muncul di riwayat pembayaran admin.

Catatan sandbox:
- QR sandbox tidak bisa dibayar dengan aplikasi sungguhan.
- Selama memakai URL sandbox, admin bisa menekan **Simulasikan QRIS dibayar** di detail pembayaran. Tombol ini mengirim konfirmasi lewat jalur webhook yang sama. Saat memakai kunci Live, tombol itu hilang dan endpoint-nya ditolak.

Beralih ke Live:
1. Ajukan *Register for Live Access* di Sumopod.
2. Ganti `SUMOPOD_API_KEY` dan token webhook dengan versi Live, dan `SUMOPOD_BASE_URL` dengan URL Live dari Sumopod.
3. Uji satu transaksi kecil.

## 8. Keamanan

Rincian lengkap perlindungan yang aktif dan hal yang harus dijaga tim ada di [SECURITY.md](SECURITY.md).
Ringkasnya:
- HTTPS + header keamanan;
- batas tebak kata sandi per IP dan per akun;
- aturan kata sandi kuat;
- hak akses per peran dicek di server (termasuk realtime);
- error disamarkan;
- server menolak menyala bila konfigurasi tidak aman.

## 9. Tanpa Docker (opsional)

Bila memakai hosting Node.js biasa:

1. Pasang Node.js 22+, MySQL 8, dan Caddy atau Nginx.
2. `cd client && npm ci && npm run build`.
3. `cd server && npm ci && npx prisma migrate deploy`.
4. Isi `server/.env` (lihat `server/.env.example`, `NODE_ENV=production`).
5. Jalankan `node src/index.js` dengan pm2 (`pm2 start src/index.js --name iqra`).

Server otomatis melayani `client/dist`. Reverse proxy cukup meneruskan semua request ke `localhost:5000`, termasuk websocket untuk `/socket.io/`.

## 10. Masalah umum

| Gejala | Penyebab & solusi |
|---|---|
| Container `app` terus restart | Lihat `docker compose logs app`. Biasanya `JWT_SECRET` lemah atau password database salah. |
| HTTPS tidak jalan | DNS belum mengarah ke IP server (cek `dig +short DOMAIN`), atau port 80/443 tertutup. Lihat `docker compose logs caddy`. |
| GPS tidak muncul di HP | Situs harus dibuka lewat `https://`. Izin lokasi di browser HP harus diizinkan. |
| Email tidak terkirim | Cek SMTP di `.env`. Untuk Gmail wajib App Password dan verifikasi 2 langkah aktif. Peringatan muncul di log saat start. |
| Admin tidak menerima kode masuk | Cek folder spam Gmail dan SMTP di `.env` (`docker compose logs app | grep OTP`). Darurat: `ADMIN_2FA=off`, lalu `docker compose up -d`. Nyalakan lagi setelah SMTP beres. |
| "Terlalu banyak permintaan" | Batas percobaan tercapai. Tunggu 15 menit. Bila banyak pengguna berbagi satu IP kantor, naikkan `API_RATE_LIMIT`. |
