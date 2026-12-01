-- AlterTable
ALTER TABLE `orders` ADD COLUMN `cancelReason` VARCHAR(255) NULL,
    ADD COLUMN `pickupLat` DOUBLE NULL,
    ADD COLUMN `pickupLng` DOUBLE NULL;

-- Pindahkan data lama dari kolom notes ke kolom baru (sebelumnya disimpan sebagai teks):
--   "Titik lokasi: https://maps.google.com/?q=<lat>,<lng>"  -> pickupLat, pickupLng
--   "Alasan batal: <alasan>"                                -> cancelReason
-- Pola memakai [.] dan [?] (tanpa backslash) supaya tidak bergantung pada mode escape MySQL.
UPDATE `orders`
SET `pickupLat` = CAST(REGEXP_SUBSTR(REGEXP_SUBSTR(`notes`, 'q=-?[0-9.]+,-?[0-9.]+'), '-?[0-9.]+', 1, 1) AS DOUBLE),
    `pickupLng` = CAST(REGEXP_SUBSTR(REGEXP_SUBSTR(`notes`, 'q=-?[0-9.]+,-?[0-9.]+'), '-?[0-9.]+', 1, 2) AS DOUBLE)
WHERE `pickupLat` IS NULL
  AND `notes` REGEXP 'Titik lokasi: https://maps[.]google[.]com/[?]q=-?[0-9.]+,-?[0-9.]+';

UPDATE `orders`
SET `cancelReason` = LEFT(TRIM(SUBSTRING(REGEXP_SUBSTR(`notes`, 'Alasan batal: .*'), 15)), 255)
WHERE `cancelReason` IS NULL AND `notes` LIKE '%Alasan batal: %';

UPDATE `orders`
SET `notes` = NULLIF(REGEXP_REPLACE(
      REGEXP_REPLACE(REGEXP_REPLACE(`notes`,
        '[[:space:]]*Titik lokasi: https://maps[.]google[.]com/[?]q=[-0-9.,]+', ''),
        '[[:space:]]*Alasan batal: .*', ''),
      '^[[:space:]]+|[[:space:]]+$', ''), '')
WHERE `notes` LIKE '%Titik lokasi: %' OR `notes` LIKE '%Alasan batal: %';
