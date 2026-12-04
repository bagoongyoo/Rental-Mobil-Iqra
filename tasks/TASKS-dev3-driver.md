# Tugas Dev 3 — Ketersediaan, status order, driver, lokasi live

Branch: `dev3-driver`
Folder utama: `client/src/features/driver/`, `server/src/modules/{availability,orders,drivers,tracking}/`, `server/src/sockets/`

Centang `[x]` saat selesai dan ikutkan perubahan file ini di commit kamu.

## Sprint 0 (setelah PR Dev 1 dan Dev 2 masuk `main`)
- [x] Socket.IO di server (autentikasi pakai JWT) dan client
- [x] Model `Booking`/`Order` dan enum status di `schema.prisma`

## Ketersediaan & order
- [x] Engine ketersediaan: stok = jumlah unit tipe X yang bebas di rentang tanggal (tidak disewa, tidak perawatan)
- [x] API cari ketersediaan untuk halaman pelanggan (dipakai Dev 2)
- [x] Status order: Menunggu bayar → Dibayar → Dikonfirmasi → Berjalan → Selesai; cabang Kedaluwarsa, Dibatalkan → Refund
- [x] Admin menugaskan unit (plat) dan driver ke order yang sudah dibayar (halaman di panel admin, koordinasi Dev 1)
- [x] Notifikasi email perubahan status (Nodemailer)
- [x] Update status realtime ke pelanggan via Socket.IO

## Driver
- [x] Pendaftaran driver: data diri, SIM, foto; akun aktif hanya setelah disetujui admin
- [x] Login driver ditolak jika belum disetujui
- [x] Panel driver (mobile-first): daftar tugas hari ini, detail tugas, tombol Mulai / Selesai
- [x] Cek koneksi internet sebelum mulai tugas, tampilkan peringatan jika offline

## Lokasi live
- [x] Driver wajib izinkan lokasi (Geolocation API) sebelum status "siap jalan"; jika ditolak, tidak bisa mulai tugas
- [x] Kirim lokasi berkala (mis. tiap 10 detik) via Socket.IO selama tugas berjalan
- [x] Simpan lokasi terakhir per driver (dan riwayat ringkas per order)
- [x] Komponen peta Leaflet + OpenStreetMap untuk admin: semua driver aktif, update realtime
- [x] (Opsional) Pelanggan bisa melihat posisi driver untuk ordernya

## Absen driver (masukan mentor)
- [x] Model `DriverAttendance` + migrasi `driver_attendance` (absen masuk pool, jemput di lokasi, pulang pool)
- [x] Foto absen & foto kondisi mobil diunggah ke server (WebP privat), tidak lagi hanya di browser
- [x] Radius pool & titik jemput dihitung server (`POOL_*`, `PICKUP_RADIUS_METERS`), di luar radius ditolak
- [x] Mulai/selesai tugas oleh driver wajib absen lengkap (termasuk lewat `PATCH /orders/:id/status`)
- [x] Label jujur: "wajah terdeteksi, menunggu verifikasi admin" (bukan "terverifikasi")
- [x] Tahap absen jemput di lokasi; setelah jemput lokasi terkirim otomatis (status kecil, tanpa tombol kirim manual)
- [x] API admin: antrian verifikasi, setujui/tolak, foto profil pembanding
- [x] Halaman admin "Verifikasi Absen" (`/admin/absen`, sudah dikoordinasikan dengan Dev 1): foto profil vs foto absen, jarak, setujui/tolak, badge di menu & dashboard
- [x] Leaflet peta admin & pelanggan pakai paket npm, `unpkg.com` dihapus dari CSP (sekaligus memperbaiki peta pelanggan yang bergantung pada `window.L`)
- [ ] Model deteksi wajah (MediaPipe) di-host sendiri, bukan dari jsdelivr/googleapis

## Bergantung pada tim lain
- Model `CarUnit` dan status perawatan dari Dev 1
- Checkout dan pembayaran dari Dev 2 (order masuk status Dibayar)
