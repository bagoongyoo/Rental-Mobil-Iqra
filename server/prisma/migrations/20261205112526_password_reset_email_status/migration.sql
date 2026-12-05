-- Status email link lupa kata sandi (terkirim / gagal / simulasi), link yang dibuat admin dari panel,
-- dan pemisahan link "dipakai" (usedAt) dari link "hangus karena diganti" (revokedAt). Hanya menambah kolom.

-- AlterTable
ALTER TABLE `password_reset_tokens` ADD COLUMN `createdById` INTEGER NULL,
    ADD COLUMN `emailError` VARCHAR(255) NULL,
    ADD COLUMN `emailStatus` VARCHAR(12) NOT NULL DEFAULT 'PENDING',
    ADD COLUMN `revokedAt` DATETIME(3) NULL;

-- CreateIndex
CREATE INDEX `password_reset_tokens_createdAt_idx` ON `password_reset_tokens`(`createdAt`);
