// Seeder Rental Mobil Iqra: satu akun untuk tiap role + data armada (tipe mobil & unit) sesuai data saat ini.
// Jalankan: npm run seed (atau npx prisma db seed). Aman dijalankan berulang (tidak membuat data ganda
// dan tidak menimpa password atau data armada yang sudah diubah admin).
//
// Akun pengembangan (password semua: admin123):
//   ADMIN     admin@example.com
//   DRIVER    driver@example.com   (sudah disetujui, siap menerima tugas)
//   CUSTOMER  user@example.com
//
// Bisa diganti lewat .env:
//   SEED_ADMIN_NAME, SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD
//   SEED_DRIVER_NAME, SEED_DRIVER_EMAIL, SEED_DRIVER_PASSWORD, SEED_DRIVER_PHONE, SEED_DRIVER_LICENSE
//   SEED_USER_NAME, SEED_USER_EMAIL, SEED_USER_PASSWORD, SEED_USER_PHONE
//
// Production (NODE_ENV=production): SEED_ADMIN_EMAIL dan SEED_ADMIN_PASSWORD (min. 10 karakter, bukan password
// contoh) wajib diisi. Akun driver & pelanggan contoh TIDAK dibuat kecuali SEED_DEMO_ACCOUNTS=true
// (SEED_DEMO_DRIVER=true lama tetap didukung). Data armada tetap dibuat bila belum ada (SEED_FLEET=false untuk melewati).
require('dotenv').config();
const bcrypt = require('bcryptjs');
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();
const isProd = process.env.NODE_ENV === 'production';
const DEFAULT_PASSWORD = 'admin123';

// ---------- Akun ----------

/**
 * Buat akun bila belum ada. Akun yang sudah ada hanya diaktifkan & dipastikan role-nya,
 * password lamanya tidak ditimpa.
 */
async function upsertAccount({ label, role, name, email, password, phone, extraCreate = {}, extraUpdate = {} }) {
  email = email.toLowerCase();
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing && existing.role !== role) {
    console.log(`! Email ${email} sudah dipakai akun ${existing.role}, seed ${label} dilewati.`);
    return null;
  }
  const user = await prisma.user.upsert({
    where: { email },
    update: { isActive: true, isApproved: true, ...extraUpdate },
    create: {
      name,
      email,
      phone: phone || null,
      password: await bcrypt.hash(password, 10),
      role,
      isActive: true,
      isApproved: true,
      ...extraCreate,
    },
  });
  console.log(`✔ Akun ${label} siap: ${user.email}${existing ? ' (sudah ada, password tidak diubah)' : ''}`);
  return user;
}

async function seedAdmin() {
  const password = process.env.SEED_ADMIN_PASSWORD || DEFAULT_PASSWORD;
  if (isProd) {
    if (!process.env.SEED_ADMIN_EMAIL || password.length < 10 || ['admin123', 'admin12345'].includes(password)) {
      throw new Error('Production: isi SEED_ADMIN_EMAIL dan SEED_ADMIN_PASSWORD (min. 10 karakter, bukan password contoh) di .env.');
    }
  }
  await upsertAccount({
    label: 'admin',
    role: 'ADMIN',
    name: process.env.SEED_ADMIN_NAME || 'Admin Iqra',
    email: process.env.SEED_ADMIN_EMAIL || 'admin@example.com',
    password,
  });
}

async function seedDriver() {
  const licenseNumber = process.env.SEED_DRIVER_LICENSE || 'SIM-A-0000000001';
  await upsertAccount({
    label: 'driver',
    role: 'DRIVER',
    name: process.env.SEED_DRIVER_NAME || 'Driver Iqra',
    email: process.env.SEED_DRIVER_EMAIL || 'driver@example.com',
    password: process.env.SEED_DRIVER_PASSWORD || DEFAULT_PASSWORD,
    phone: process.env.SEED_DRIVER_PHONE || '081200000001',
    extraCreate: { driverProfile: { create: { licenseNumber, approvalStatus: 'APPROVED', isReady: true } } },
    extraUpdate: {
      driverProfile: {
        upsert: {
          create: { licenseNumber, approvalStatus: 'APPROVED', isReady: true },
          update: { approvalStatus: 'APPROVED' },
        },
      },
    },
  });
}

async function seedCustomer() {
  await upsertAccount({
    label: 'pelanggan',
    role: 'CUSTOMER',
    name: process.env.SEED_USER_NAME || 'Pelanggan Iqra',
    email: process.env.SEED_USER_EMAIL || 'user@example.com',
    password: process.env.SEED_USER_PASSWORD || DEFAULT_PASSWORD,
    phone: process.env.SEED_USER_PHONE || '081200000002',
  });
}

// ---------- Armada (sesuai data saat ini) ----------

const desc = (name) => `${name} untuk perjalanan di Palu dan sekitarnya.`;

// Harga dalam rupiah. 0 = paket tidak tersedia untuk tipe ini.
// Dengan driver dijual per 12 jam & 24 jam; price4HoursDriver hanya untuk riwayat (tidak dijual lagi).
const CAR_TYPES = [
  {
    name: 'Toyota Avanza', capacity: 7, transmission: 'MANUAL', description: desc('Toyota Avanza'),
    price4HoursDriver: 350000, price12HoursDriver: 550000, price24HoursDriver: 830000,
    priceDailySelfDrive: 350000, priceMonthlySelfDrive: 7500000, priceYearlySelfDrive: 80000000,
    units: [
      { plateNumber: 'DN 1201 AB', year: 2023, color: 'Putih' },
      { plateNumber: 'DN 1202 AB', year: 2023, color: 'Putih' },
      { plateNumber: 'DN 1203 AB', year: 2023, color: 'Putih' },
    ],
  },
  {
    name: 'Mitsubishi Xpander', capacity: 7, transmission: 'AUTOMATIC', description: desc('Mitsubishi Xpander'),
    price4HoursDriver: 400000, price12HoursDriver: 600000, price24HoursDriver: 900000,
    priceDailySelfDrive: 400000, priceMonthlySelfDrive: 8500000, priceYearlySelfDrive: 90000000,
    units: [
      { plateNumber: 'DN 1301 AC', year: 2023, color: 'Putih' },
      { plateNumber: 'DN 1302 AC', year: 2023, color: 'Putih' },
    ],
  },
  {
    name: 'Toyota Innova Zenix', capacity: 7, transmission: 'AUTOMATIC', description: desc('Toyota Innova Zenix'),
    price4HoursDriver: 550000, price12HoursDriver: 800000, price24HoursDriver: 1200000,
    priceDailySelfDrive: 600000, priceMonthlySelfDrive: 12500000, priceYearlySelfDrive: 130000000,
    units: [
      { plateNumber: 'DN 1401 AD', year: 2023, color: 'Putih' },
      { plateNumber: 'DN 1402 AD', year: 2023, color: 'Putih' },
    ],
  },
  {
    name: 'Honda Brio', capacity: 5, transmission: 'AUTOMATIC', description: desc('Honda Brio'),
    price4HoursDriver: 300000, price12HoursDriver: 450000, price24HoursDriver: 680000,
    priceDailySelfDrive: 300000, priceMonthlySelfDrive: 6500000, priceYearlySelfDrive: 70000000,
    units: [
      { plateNumber: 'DN 1501 AE', year: 2023, color: 'Putih' },
      { plateNumber: 'DN 1502 AE', year: 2023, color: 'Putih' },
    ],
  },
  {
    name: 'Toyota Rush', capacity: 7, transmission: 'AUTOMATIC', description: desc('Toyota Rush'),
    price4HoursDriver: 400000, price12HoursDriver: 600000, price24HoursDriver: 900000,
    priceDailySelfDrive: 450000, priceMonthlySelfDrive: 9000000, priceYearlySelfDrive: 95000000,
    units: [{ plateNumber: 'DN 1601 AF', year: 2023, color: 'Putih' }],
  },
  {
    name: 'Toyota Fortuner', capacity: 7, transmission: 'AUTOMATIC', description: desc('Toyota Fortuner'),
    price4HoursDriver: 750000, price12HoursDriver: 1100000, price24HoursDriver: 1650000,
    priceDailySelfDrive: 900000, priceMonthlySelfDrive: 0, priceYearlySelfDrive: 0,
    units: [{ plateNumber: 'DN 1701 AG', year: 2023, color: 'Putih' }],
  },
  {
    name: 'Toyota Hiace', capacity: 15, transmission: 'MANUAL', description: desc('Toyota HiAce'),
    price4HoursDriver: 900000, price12HoursDriver: 1300000, price24HoursDriver: 1950000,
    priceDailySelfDrive: 0, priceMonthlySelfDrive: 0, priceYearlySelfDrive: 0,
    units: [{ plateNumber: 'DN 1801 AH', year: 2023, color: 'Putih' }],
  },
  {
    name: 'Toyota Alphard', capacity: 7, transmission: 'AUTOMATIC', description: desc('Toyota Alphard'),
    price4HoursDriver: 1500000, price12HoursDriver: 2500000, price24HoursDriver: 3750000,
    priceDailySelfDrive: 0, priceMonthlySelfDrive: 0, priceYearlySelfDrive: 0,
    units: [{ plateNumber: 'DN 1901 AI', year: 2023, color: 'Putih' }],
  },
  {
    name: 'Toyota Camry', capacity: 4, transmission: 'AUTOMATIC', description: 'Mobil mewah',
    price4HoursDriver: 200000, price12HoursDriver: 800000, price24HoursDriver: 1200000,
    priceDailySelfDrive: 600000, priceMonthlySelfDrive: 10000000, priceYearlySelfDrive: 120000000,
    units: [
      { plateNumber: 'AB 3000 FS', year: 2020, color: 'Hitam' },
      { plateNumber: 'AB 5012 LR', year: 2020, color: 'Hitam' },
    ],
  },
  {
    name: 'Honda Civic Ferio', capacity: 4, transmission: 'MANUAL', description: 'mobil ex bagoongyoo',
    price4HoursDriver: 400000, price12HoursDriver: 800000, price24HoursDriver: 1200000,
    priceDailySelfDrive: 200000, priceMonthlySelfDrive: 1500000, priceYearlySelfDrive: 16000000,
    units: [
      { plateNumber: 'AB 6000 BAA', year: 1996, color: 'Hijau' },
      { plateNumber: 'DN 4000 HB', year: 1996, color: 'Putih' },
    ],
  },
];

/** Tipe & unit hanya dibuat bila belum ada; data yang sudah diubah admin tidak ditimpa. */
async function seedFleet() {
  let newTypes = 0;
  let newUnits = 0;
  for (const { units, ...type } of CAR_TYPES) {
    let carType = await prisma.carType.findFirst({ where: { name: type.name } });
    if (!carType) {
      carType = await prisma.carType.create({ data: type });
      newTypes += 1;
    }
    for (const unit of units) {
      const exists = await prisma.carUnit.findUnique({ where: { plateNumber: unit.plateNumber } });
      if (exists) continue;
      await prisma.carUnit.create({ data: { ...unit, carTypeId: carType.id, status: 'AVAILABLE' } });
      newUnits += 1;
    }
  }
  const totalUnits = CAR_TYPES.reduce((n, t) => n + t.units.length, 0);
  console.log(`✔ Armada siap: ${CAR_TYPES.length} tipe, ${totalUnits} unit (baru dibuat: ${newTypes} tipe, ${newUnits} unit)`);
}

async function main() {
  await seedAdmin();

  const demoAccounts = !isProd || process.env.SEED_DEMO_ACCOUNTS === 'true' || process.env.SEED_DEMO_DRIVER === 'true';
  if (demoAccounts) {
    await seedDriver();
    await seedCustomer();
  } else {
    console.log('• Production: akun driver & pelanggan contoh tidak dibuat (SEED_DEMO_ACCOUNTS=true untuk membuatnya).');
  }

  if (process.env.SEED_FLEET !== 'false') await seedFleet();

  if (!isProd) console.log(`\nPassword akun contoh: ${DEFAULT_PASSWORD} (kecuali diganti lewat .env)`);
}

main()
  .catch((err) => {
    console.error('Seed gagal:', err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
