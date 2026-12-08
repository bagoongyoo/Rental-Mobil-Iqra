-- AlterTable: warna unit (kode #rrggbb) dan foto unit, keduanya opsional.
ALTER TABLE `car_units` ADD COLUMN `colorHex` VARCHAR(7) NULL,
    ADD COLUMN `photoUrl` VARCHAR(191) NULL;
