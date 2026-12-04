-- AlterTable
ALTER TABLE `payments` ADD COLUMN `fee` INTEGER NULL,
    ADD COLUMN `netAmount` INTEGER NULL,
    ADD COLUMN `proof` JSON NULL,
    ADD COLUMN `provider` VARCHAR(20) NULL,
    ADD COLUMN `providerPaymentId` VARCHAR(100) NULL,
    ADD COLUMN `providerStatus` VARCHAR(40) NULL;

-- CreateTable
CREATE TABLE `payment_events` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `paymentId` INTEGER NULL,
    `provider` VARCHAR(20) NOT NULL,
    `event` VARCHAR(60) NOT NULL,
    `status` VARCHAR(40) NULL,
    `verified` BOOLEAN NOT NULL DEFAULT false,
    `payload` JSON NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `payment_events_paymentId_createdAt_idx`(`paymentId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE UNIQUE INDEX `payments_providerPaymentId_key` ON `payments`(`providerPaymentId`);

-- AddForeignKey
ALTER TABLE `payment_events` ADD CONSTRAINT `payment_events_paymentId_fkey` FOREIGN KEY (`paymentId`) REFERENCES `payments`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

