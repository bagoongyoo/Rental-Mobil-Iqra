#!/usr/bin/env bash
# Backup database MySQL + folder foto (KTP/SIM, foto mobil, foto kondisi) dari container Docker.
# Jalankan di server, dari folder project:  bash scripts/backup.sh
# Otomatis tiap malam (crontab -e):
#   30 2 * * * cd /opt/rental-mobil-iqra && bash scripts/backup.sh >> backups/backup.log 2>&1
# Backup lebih lama dari KEEP_DAYS hari (default 14) dihapus. Salin folder backups/ ke tempat lain
# (Google Drive/S3 lewat rclone, atau unduh berkala) supaya aman bila servernya rusak.
set -euo pipefail
cd "$(dirname "$0")/.."

KEEP_DAYS="${KEEP_DAYS:-14}"
DIR="backups"
STAMP="$(date +%Y%m%d-%H%M%S)"
mkdir -p "$DIR"

echo "[$(date)] Backup database..."
docker compose exec -T db sh -c 'exec mysqldump -uroot -p"$MYSQL_ROOT_PASSWORD" --single-transaction --quick --routines --triggers rental_mobil_iqra 2>/dev/null' \
  | gzip > "$DIR/db-$STAMP.sql.gz"

echo "[$(date)] Backup foto..."
docker compose exec -T app tar -czf - -C /app/server storage > "$DIR/storage-$STAMP.tar.gz"

# Pastikan hasil tidak kosong (mis. container mati).
for f in "$DIR/db-$STAMP.sql.gz" "$DIR/storage-$STAMP.tar.gz"; do
  if [ ! -s "$f" ]; then echo "GAGAL: $f kosong" >&2; exit 1; fi
done

find "$DIR" -name 'db-*.sql.gz' -mtime +"$KEEP_DAYS" -delete
find "$DIR" -name 'storage-*.tar.gz' -mtime +"$KEEP_DAYS" -delete
echo "[$(date)] Selesai: $DIR/db-$STAMP.sql.gz ($(du -h "$DIR/db-$STAMP.sql.gz" | cut -f1)), $DIR/storage-$STAMP.tar.gz ($(du -h "$DIR/storage-$STAMP.tar.gz" | cut -f1))"
