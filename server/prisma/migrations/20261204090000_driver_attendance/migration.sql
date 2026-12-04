-- CreateTable
CREATE TABLE `driver_attendances` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `orderId` INTEGER NOT NULL,
    `driverId` INTEGER NOT NULL,
    `type` ENUM('CHECK_IN', 'PICKUP', 'CHECK_OUT') NOT NULL,
    `photoPath` VARCHAR(255) NOT NULL,
    `lat` DOUBLE NOT NULL,
    `lng` DOUBLE NOT NULL,
    `accuracy` DOUBLE NULL,
    `targetLat` DOUBLE NULL,
    `targetLng` DOUBLE NULL,
    `distanceMeters` INTEGER NULL,
    `radiusMeters` INTEGER NULL,
    `withinRadius` BOOLEAN NULL,
    `conditionPhotoPath` VARCHAR(255) NULL,
    `odometerKm` INTEGER NULL,
    `notes` VARCHAR(500) NULL,
    `status` ENUM('PENDING', 'APPROVED', 'REJECTED') NOT NULL DEFAULT 'PENDING',
    `reviewNote` VARCHAR(255) NULL,
    `reviewedAt` DATETIME(3) NULL,
    `reviewedById` INTEGER NULL,
    `capturedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `driver_attendances_status_createdAt_idx`(`status`, `createdAt`),
    INDEX `driver_attendances_driverId_createdAt_idx`(`driverId`, `createdAt`),
    UNIQUE INDEX `driver_attendances_orderId_type_key`(`orderId`, `type`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `driver_attendances` ADD CONSTRAINT `driver_attendances_orderId_fkey` FOREIGN KEY (`orderId`) REFERENCES `orders`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `driver_attendances` ADD CONSTRAINT `driver_attendances_driverId_fkey` FOREIGN KEY (`driverId`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `driver_attendances` ADD CONSTRAINT `driver_attendances_reviewedById_fkey` FOREIGN KEY (`reviewedById`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

