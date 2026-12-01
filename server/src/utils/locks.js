// Penguncian baris database untuk mencegah pemesanan ganda (race condition).
//
// Masalah: "cek stok → simpan pesanan" adalah dua langkah. Bila dua pelanggan menekan "Pesan"
// hampir bersamaan, keduanya bisa melihat stok masih ada dan sama-sama tersimpan (overbooking).
//
// Solusi: kedua langkah dijalankan di dalam SATU transaksi yang lebih dulu mengunci baris terkait
// dengan SELECT ... FOR UPDATE (mis. baris tipe mobil). Permintaan kedua menunggu sampai transaksi
// pertama selesai, lalu menghitung stok dari data terbaru. Kunci ada di MySQL (bukan memori Node),
// jadi tetap berlaku walau server dijalankan lebih dari satu. Kunci lepas otomatis saat transaksi
// selesai atau gagal, tidak bisa "nyangkut".
const { Prisma } = require('@prisma/client');
const prisma = require('../config/db');

// Hanya tabel ini yang boleh dikunci (nama tabel tidak pernah berasal dari input pengguna).
const TABLES = new Set(['car_types', 'car_units', 'users', 'orders']);

function busyError() {
  const err = new Error('Sedang banyak pemesanan untuk jadwal ini. Silakan coba lagi sebentar.');
  err.statusCode = 503;
  return err;
}

/**
 * Jalankan `fn(tx)` di dalam transaksi setelah mengunci baris-baris `locks`.
 * @param {{ table: string, id: number }[]} locks  baris yang dikunci (urutan dibuat tetap supaya tidak deadlock)
 * @param {(tx) => Promise<any>} fn  semua baca & tulis yang harus konsisten memakai `tx`
 */
async function withRowLocks(locks, fn) {
  const list = locks
    .filter((l) => l && l.id != null)
    .map((l) => {
      if (!TABLES.has(l.table)) throw new Error(`Tabel tidak boleh dikunci: ${l.table}`);
      return { table: l.table, id: Number(l.id) };
    })
    // Urutan tetap (tabel lalu id) untuk semua pemanggil → dua transaksi tidak saling menunggu (deadlock).
    .sort((a, b) => a.table.localeCompare(b.table) || a.id - b.id);

  try {
    return await prisma.$transaction(
      async (tx) => {
        for (const { table, id } of list) {
          await tx.$queryRaw`SELECT id FROM ${Prisma.raw(`\`${table}\``)} WHERE id = ${id} FOR UPDATE`;
        }
        return fn(tx);
      },
      // READ COMMITTED: setelah kunci didapat, baca data terbaru yang sudah disimpan transaksi lain.
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, maxWait: 10_000, timeout: 20_000 }
    );
  } catch (err) {
    // P2028: transaksi kehabisan waktu menunggu; P2034: konflik/deadlock yang dibatalkan MySQL.
    if (err?.code === 'P2028' || err?.code === 'P2034') throw busyError();
    throw err;
  }
}

module.exports = { withRowLocks };
