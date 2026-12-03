-- OTP lupa / ganti kata sandi dihapus, diganti link sementara (password_reset_tokens).
-- Tabel otp_codes tetap dipakai untuk 2FA login admin (ADMIN_LOGIN, lewat email).
DELETE FROM `otp_codes` WHERE `purpose` <> 'ADMIN_LOGIN' OR `channel` <> 'EMAIL';

-- AlterTable
ALTER TABLE `otp_codes` MODIFY `purpose` ENUM('ADMIN_LOGIN') NOT NULL,
    MODIFY `channel` ENUM('EMAIL') NOT NULL;

-- CreateTable
CREATE TABLE `password_reset_tokens` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `userId` INTEGER NOT NULL,
    `tokenHash` VARCHAR(64) NOT NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `usedAt` DATETIME(3) NULL,
    `requestIp` VARCHAR(64) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `password_reset_tokens_tokenHash_key`(`tokenHash`),
    INDEX `password_reset_tokens_userId_createdAt_idx`(`userId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `password_reset_tokens` ADD CONSTRAINT `password_reset_tokens_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
