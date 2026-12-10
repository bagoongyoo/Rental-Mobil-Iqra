# Panduan publish Rental Mobil Iqra (Coolify)

Panduan ini untuk tim yang memasang website di server sungguhan (production) memakai [Coolify](https://coolify.io)
di VPS. Coolify membangun image dari repo ini, menjalankan `docker-compose.yml`, dan lewat Traefik-nya mengurus
domain, HTTPS, dan redirect www.

## Gambaran singkat

```
Pengunjung ──HTTPS──> Traefik (Coolify) ──> app :5000 (website + API + Socket.IO) ──> db (MySQL 8.4)
                                             └─ volume storage (foto KTP/SIM, foto mobil, foto kondisi)
```

- Satu container `app` melayani website (hasil build React) dan API di domain yang sama, jadi tidak perlu atur CORS.
- **HTTPS wajib.** Browser hanya mengizinkan GPS di situs HTTPS. Tanpa HTTPS, pin lokasi jemput dan pelacakan driver tidak jalan di HP.
- Tidak ada port yang dibuka ke host. Traefik menjangkau `app:5000` lewat jaringan Docker milik Coolify, dan database hanya bisa diakses `app`.
- Database (`db-data`) dan foto (`storage`) disimpan di volume Docker, jadi tidak hilang saat redeploy.
- Migrasi database berjalan otomatis setiap container `app` menyala (`prisma migrate deploy`).

## 1. Yang perlu disiapkan

| Kebutuhan | Keterangan |
|---|---|
| Server (VPS) | Coolify sudah terpasang (kebutuhan Coolify sendiri min. 2 vCPU, 2 GB RAM, 30 GB disk). 4 GB RAM lebih aman karena image dibangun di VPS itu sendiri. Penyedia lokal (mis. IDCloudHost, Biznet Gio) memberi latensi lebih rendah untuk pengguna di Palu. |
| Domain | Mis. `rentalmobiliqra.com`. Buat DNS **A record** untuk `@` dan `www`, arahkan ke IP VPS. Bila memakai Cloudflare, pilih **DNS only** (awan abu-abu): aplikasi menganggap hanya ada satu proxy (`TRUST_PROXY=1`). |
| Email pengirim | Gmail + App Password untuk awal; layanan email transaksional (Brevo, Mailgun, Amazon SES) bila volume besar. Dipakai untuk email status pesanan, kode 2FA admin, dan link lupa kata sandi (dikirim ke email kantor `RESET_LINK_RECIPIENT`). |
| Data bisnis | Nomor WhatsApp admin, email, alamat kantor, rekening untuk pembayaran manual. |
| Port | 80 dan 443 terbuka di firewall (dipakai Traefik). |

## 2. Pasang pertama kali (di dashboard Coolify)

1. **Buat resource:** Project → **+ New** → **Resource** → repository Git (public, atau private lewat GitHub App / deploy key). Pilih repo ini dan branch `main`.
2. **Build pack:** pilih **Docker Compose**, lokasi file `/docker-compose.yml`.
3. **Environment Variables:** buka **Developer view**, tempel isi [`.env.production.example`](../.env.production.example), lalu isi nilainya. Penjelasan setiap variabel ada di [`server/.env.example`](../server/.env.example).
   - Wajib: `DOMAIN`, `MYSQL_PASSWORD`, `MYSQL_ROOT_PASSWORD`, `JWT_SECRET`. Coolify menolak deploy selama masih kosong.
   - Buat nilai acak di terminal mana pun: `openssl rand -hex 24` (dua kali, untuk kedua password MySQL) dan `openssl rand -hex 48` (untuk `JWT_SECRET`).
   - Hanya variabel yang tercantum di `docker-compose.yml` (service `app` → `environment`) yang diteruskan ke container. `DATABASE_URL`, `CLIENT_URL`, `NODE_ENV`, `PORT`, dan `TRUST_PROXY` sudah diatur di sana.
4. **Domain:** di daftar service, buka service **app** → **Domains**, isi `https://rentalmobiliqra.com:5000`. Angka `5000` adalah port di dalam container (bukan port publik). Bila versi Coolify memakai kolom **Port** terpisah, isi domain tanpa `:5000` dan port `5000`. Domain harus sama dengan `DOMAIN`. Service **db** tidak diberi domain.
   - **www:** tambahkan juga `https://www.rentalmobiliqra.com:5000`, lalu pilih **Redirect to non-www** di pengaturan redirect www (nama di versi lama: *Direction*).
5. **Persistent storage:** volume `db-data` dan `storage` dari `docker-compose.yml` otomatis muncul di **Persistent Storage**, tidak perlu ditambah. Saat menghapus resource, jangan centang penghapusan volume kecuali datanya memang mau dibuang.
6. **Deploy.** Build pertama ±3–5 menit. Buka **Logs** service `app` dan tunggu `Server Rental Mobil Iqra berjalan`. Sertifikat HTTPS dibuat otomatis oleh Coolify setelah DNS mengarah ke VPS.
7. **Akun admin pertama (sekali saja):** buka tab **Terminal**, pilih container `app`, lalu jalankan:

   ```bash
   npm run seed
   ```

   Seed memakai `SEED_ADMIN_NAME`, `SEED_ADMIN_EMAIL`, dan `SEED_ADMIN_PASSWORD` (min. 10 karakter) dari langkah 3; bila baru diisi sekarang, **Redeploy** dulu. Seed juga membuat data armada awal (tipe & unit mobil); isi `SEED_FLEET=false` untuk melewatinya. Seed tidak pernah berjalan otomatis dan aman diulang (data yang sudah ada tidak ditimpa). Setelah berhasil, kosongkan `SEED_ADMIN_PASSWORD` lalu **Redeploy**.

Server **menolak menyala** bila konfigurasi tidak aman, mis. `JWT_SECRET` kosong, terlalu pendek, atau masih nilai contoh. Pesan penyebabnya ada di **Logs** service `app`. Peringatan lain (SMTP belum diisi, rekening kosong) juga muncul di log saat start.

**Batas ukuran upload & kompresi.** Traefik di Coolify tidak membatasi ukuran request; batasnya ada di aplikasi: JSON/formulir 200 KB, foto 5 MB per file (foto kondisi & absen 1 MB), dan jumlah file per formulir dibatasi. Aplikasi tidak mengompres respons sendiri; aktifkan kompresi gzip di Coolify (opsi *Gzip compression* di pengaturan Advanced, bila tersedia untuk resource ini).

## 3. Cek setelah online

- [ ] Masuk sebagai admin di `/masuk`. Kode verifikasi (2FA) dikirim ke `SEED_ADMIN_EMAIL`, jadi pastikan email itu masuk ke kotak Gmail admin. Setelah berhasil, kosongkan `SEED_ADMIN_PASSWORD` di Coolify.
- [ ] `https://www.DOMAIN-ANDA` berpindah ke `https://DOMAIN-ANDA`.
- [ ] Panel admin: tambah tipe mobil (foto, harga) dan unit (plat nomor).
- [ ] Log server saat start menampilkan `📧 Email keamanan : SMTP terhubung`. Bila muncul `[email] SMTP GAGAL login`, ikuti saran di baris berikutnya (biasanya Sandi aplikasi Gmail salah).
- [ ] Daftar akun pelanggan baru, buka `/lupa-sandi`, lalu pastikan email berisi link atur ulang masuk ke kotak `RESET_LINK_RECIPIENT` (iqrarentcarr@gmail.com) dan linknya bisa dipakai.
- [ ] Panel admin → Pengguna → **Lupa kata sandi**: status email kantor tampil hijau, dan permintaan tadi berstatus *Email terkirim*. Bila email gagal, permintaan ditandai merah (juga di daftar tugas dashboard) dan admin bisa menekan **Buat link baru** lalu meneruskannya lewat WhatsApp.
- [ ] Buat pesanan percobaan dan pastikan halaman pesanan menampilkan rekening dan tombol WhatsApp. Di panel admin, buka pesanan itu, tekan **Konfirmasi pembayaran**, lalu tugaskan unit dan driver.
- [ ] Daftar sebagai driver di `/driver/daftar` dari HP, setujui di panel admin, lalu pastikan GPS menyala.
- [ ] Footer menampilkan Syarat & Ketentuan dan Kebijakan Privasi. **Klien perlu membaca dan menyesuaikan isinya** (`client/src/locales/*/translation.json`, bagian `legal`), terutama ketentuan pembatalan dan tanggung jawab penyewa.

## 4. Update ke versi baru

1. Backup dulu (bagian 5).
2. Di Coolify tekan **Redeploy**, atau aktifkan **Auto Deploy** supaya setiap push ke `main` langsung dipasang. Migrasi database berjalan otomatis saat container menyala.
3. Periksa **Logs** service `app`.

Perubahan Environment Variables juga baru berlaku setelah **Redeploy**. Pengunjung yang sedang membuka website otomatis mendapat versi baru saat pindah halaman.

VPS kecil cepat penuh oleh image lama dan cache build: aktifkan pembersihan Docker otomatis di pengaturan server Coolify.

## 5. Backup

`scripts/backup.sh` menyimpan dump database dan arsip folder foto ke folder `backups/`, dan menghapus backup lebih dari 14 hari. Jalankan di VPS lewat SSH:

```bash
sudo mkdir -p /opt/iqra/scripts /opt/iqra/backups
# salin scripts/backup.sh dari repo ke /opt/iqra/scripts/backup.sh (scp atau tempel lewat nano)
docker ps --format '{{.Names}}' | grep -E '^(db|app)-'    # nama container, mis. db-abc123 & app-abc123

DB_CONTAINER=db-abc123 APP_CONTAINER=app-abc123 bash /opt/iqra/scripts/backup.sh   # manual
crontab -e                                                                          # otomatis tiap 02.30:
30 2 * * * DB_CONTAINER=db-abc123 APP_CONTAINER=app-abc123 bash /opt/iqra/scripts/backup.sh >> /opt/iqra/backups/backup.log 2>&1
```

Salin isi `/opt/iqra/backups` ke luar server secara berkala (mis. `rclone` ke Google Drive), karena backup di server yang sama ikut hilang bila servernya rusak. Bila backup gagal setelah resource dibuat ulang, cek lagi nama container.

**Mengembalikan backup:**

```bash
gunzip -c /opt/iqra/backups/db-YYYYMMDD-HHMMSS.sql.gz | docker exec -i db-abc123 sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" rental_mobil_iqra'
docker exec -i app-abc123 sh -c 'rm -rf /app/server/storage/* && tar -xzf - -C /app/server' < /opt/iqra/backups/storage-YYYYMMDD-HHMMSS.tar.gz
docker restart app-abc123   # atau Restart di Coolify
```

## 6. Pemantauan

- **Uptime:** daftarkan `https://DOMAIN-ANDA/api/health` di UptimeRobot atau Better Stack (gratis). Endpoint ini menjawab 200 bila server dan database sehat, 503 bila database putus.
- **Log:** Coolify → **Logs** service `app` (satu baris per request, error ditandai `[Server Error]`). Log dibatasi 5 × 10 MB per container supaya disk tidak penuh.
- **Status container:** `docker ps` di VPS (kolom STATUS menampilkan `healthy`). Healthcheck memakai `/api/health`.

## 7. Pembayaran

Selama payment gateway belum aktif, pakai `PAYMENT_MODE=manual`:

1. Pelanggan memesan, lalu halaman pesanan menampilkan rekening (`MANUAL_BANK_*`) dan tombol kirim bukti ke WhatsApp admin (`SITE_WHATSAPP`).
2. Admin memeriksa uang masuk, lalu menekan **Konfirmasi pembayaran** di detail pesanan (metode: transfer, tunai, QRIS, atau lainnya).
3. Pesanan menjadi *Dibayar*, pemasukan tercatat di Keuangan, lalu admin menugaskan unit dan driver seperti biasa.

Batas waktu bayar mode manual default 3 jam (`PAYMENT_TIMEOUT_MINUTES`). Pesanan yang lewat batas otomatis batal.

Mode `simulate` (tombol bayar palsu) **tidak pernah aktif di production**, meskipun diisi di Environment Variables.

**Beralih ke Midtrans** setelah akun production disetujui:

1. Di dashboard Midtrans, buka Settings → Payment → Notification URL dan isi `https://DOMAIN-ANDA/api/payments/midtrans/notify`.
2. Isi di Coolify → Environment Variables:
   - `PAYMENT_MODE=midtrans`;
   - `MIDTRANS_SERVER_KEY` dan `MIDTRANS_CLIENT_KEY` (production diawali `Mid-`);
   - `MIDTRANS_IS_PRODUCTION=true`.
3. Tekan **Redeploy**.
4. Uji satu transaksi kecil. Admin tetap bisa memakai **Konfirmasi pembayaran** untuk pelanggan yang membayar tunai.

### Sumopod (QRIS)

Sudah terpasang dan diuji dengan sandbox Sumopod. Alurnya:
1. Pelanggan menekan **Bayar dengan QRIS** di halaman pesanan. Server membuat tagihan di Sumopod dan membuka halaman QRIS di tab baru. Tagihan yang masih berlaku dipakai ulang, bukan dibuat ganda.
2. Pelanggan scan QR. Sumopod mengirim **webhook** ke server, dan pesanan otomatis menjadi *Dibayar*. Pemasukan tercatat di Keuangan, dan halaman pelanggan serta admin ikut berubah secara realtime.
3. Admin memantau di **Admin → Pembayaran**: ringkasan, status, biaya gateway, dana bersih, bukti pembayaran (referensi `IDSMP-…`), dan riwayat webhook, termasuk webhook palsu yang ditolak.

Cara mengaktifkan:
1. Isi di Coolify → Environment Variables:
   - `PAYMENT_MODE=sumopod`;
   - `SUMOPOD_API_KEY` (dari Managed Payment → Quick Start);
   - `SUMOPOD_BASE_URL`.
2. Di Sumopod, buka Managed Payment → Settings → Webhook dan isi URL `https://DOMAIN-ANDA/api/payments/sumopod/webhook`. Salin **Webhook Token** ke `SUMOPOD_WEBHOOK_TOKEN`, atau **Signing Secret** ke `SUMOPOD_WEBHOOK_SECRET`.
3. Masih di Settings, buka **Redirect URLs** dan isi `https://DOMAIN-ANDA/pesanan`. Server juga mengirim URL kembali per pesanan bila situs memakai https.
4. Tekan **Redeploy** di Coolify, lalu tekan **Save & Test** di pengaturan webhook. Event uji akan muncul di log server, dan event untuk pembayaran yang dikenal muncul di riwayat pembayaran admin.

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

## 9. Tanpa Coolify (opsional)

**Docker Compose saja:** salin `.env.production.example` menjadi `.env` dan isi. Karena `docker-compose.yml` tidak membuka port ke host, buat `docker-compose.override.yml` berisi `services: { app: { ports: ["127.0.0.1:5000:5000"] } }`, lalu `docker compose up -d --build`. Siapkan reverse proxy ber-HTTPS (mis. Nginx) yang meneruskan ke `localhost:5000` termasuk websocket `/socket.io/`. Seed: `docker compose exec app npm run seed`.

**Tanpa Docker** (hosting Node.js biasa):

1. Pasang Node.js 22+, MySQL 8, dan reverse proxy ber-HTTPS (mis. Nginx).
2. `cd client && npm ci && npm run build`.
3. `cd server && npm ci && npx prisma migrate deploy`.
4. Isi `server/.env` (lihat `server/.env.example`, `NODE_ENV=production`).
5. Jalankan `node src/index.js` dengan pm2 (`pm2 start src/index.js --name iqra`).

Server otomatis melayani `client/dist`. Reverse proxy cukup meneruskan semua request ke `localhost:5000`, termasuk websocket untuk `/socket.io/`.

## 10. Masalah umum

| Gejala | Penyebab & solusi |
|---|---|
| Deploy ditolak Coolify | Variabel wajib (`DOMAIN`, `MYSQL_PASSWORD`, `MYSQL_ROOT_PASSWORD`, `JWT_SECRET`) masih kosong. |
| Container `app` terus restart | Lihat **Logs** service `app`. Biasanya `JWT_SECRET` lemah atau password database salah. Password MySQL hanya berlaku saat volume `db-data` pertama dibuat; mengganti `MYSQL_PASSWORD` sesudahnya membuat aplikasi tidak bisa masuk ke database. |
| "No Available Server" / 404 dari Traefik | Domain service `app` tidak memakai port `5000`, domain dipasang di service yang salah, atau container `app` belum `healthy` (lihat log). |
| HTTPS tidak jalan | DNS belum mengarah ke IP VPS (cek `dig +short DOMAIN`), port 80/443 tertutup, atau proxy Cloudflare masih aktif (pakai DNS only). |
| Website terbuka tapi login/realtime gagal | `DOMAIN` tidak sama dengan domain di Coolify (CORS & Socket.IO memakai `https://DOMAIN`). |
| GPS tidak muncul di HP | Situs harus dibuka lewat `https://`. Izin lokasi di browser HP harus diizinkan. |
| Email tidak terkirim | Cek `SMTP_*` di Environment Variables. Untuk Gmail wajib App Password dan verifikasi 2 langkah aktif. Peringatan muncul di log saat start. |
| Admin tidak menerima kode masuk | Cek folder spam Gmail dan `SMTP_*` (cari `OTP` di Logs). Darurat: `ADMIN_2FA=off`, lalu **Redeploy**. Nyalakan lagi setelah SMTP beres. |
| "Terlalu banyak permintaan" | Batas percobaan tercapai. Tunggu 15 menit. Bila banyak pengguna berbagi satu IP kantor, naikkan `API_RATE_LIMIT`. |
