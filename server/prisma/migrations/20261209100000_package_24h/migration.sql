-- Paket dengan driver diganti dari 4 & 12 jam menjadi 12 & 24 jam.
-- Hanya menambah: HOURS_4 dan price4HoursDriver tetap ada untuk riwayat pesanan lama.

-- AlterTable
ALTER TABLE `car_types` ADD COLUMN `price24HoursDriver` INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE `orders` MODIFY `packageType` ENUM('HOURS_4', 'HOURS_12', 'HOURS_24', 'DAILY', 'MONTHLY', 'YEARLY') NOT NULL;

-- Harga awal 24 jam = 1,5 x harga 12 jam (dibulatkan ke Rp10.000). Admin bisa mengubahnya di menu Mobil.
UPDATE `car_types` SET `price24HoursDriver` = ROUND(`price12HoursDriver` * 1.5 / 10000) * 10000 WHERE `price12HoursDriver` > 0;
