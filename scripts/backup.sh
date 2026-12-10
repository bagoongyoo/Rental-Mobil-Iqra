#!/usr/bin/env bash
# Backup database MySQL + folder foto (KTP/SIM, foto mobil, foto kondisi) dari container Docker.
# Hasil disimpan di folder backups/ satu tingkat di atas folder skrip ini.
#
# Server Coolify: salin skrip ini ke mis. /opt/iqra/scripts/backup.sh, lalu sebutkan nama container
# (lihat: docker ps --format '{{.Names}}'; di Coolify biasanya db-<uuid> dan app-<uuid>):
#   DB_CONTAINER=db-xxxx APP_CONTAINER=app-xxxx bash /opt/iqra/scripts/backup.sh
# Tanpa DB_CONTAINER/APP_CONTAINER, container dicari lewat docker compose di folder project.
#
# Otomatis tiap malam (crontab -e):
#   30 2 * * * DB_CONTAINER=db-xxxx APP_CONTAINER=app-xxxx bash /opt/iqra/scripts/backup.sh >> /opt/iqra/backups/backup.log 2>&1
# Backup lebih lama dari KEEP_DAYS hari (default 14) dihapus. Salin folder backups/ ke tempat lain
# (Google Drive/S3 lewat rclone, atau unduh berkala) supaya aman bila servernya rusak.
set -euo pipefail
cd "$(dirname "$0")/.."

KEEP_DAYS="${KEEP_DAYS:-14}"
DIR="backups"
STAMP="$(date +%Y%m%d-%H%M%S)"
mkdir -p "$DIR"

DB="${DB_CONTAINER:-$(docker compose ps -q db 2>/dev/null || true)}"
APP="${APP_CONTAINER:-$(docker compose ps -q app 2>/dev/null || true)}"
if [ -z "$DB" ] || [ -z "$APP" ]; then
  echo "GAGAL: container db/app tidak ditemukan. Isi DB_CONTAINER dan APP_CONTAINER (docker ps --format '{{.Names}}')." >&2
  exit 1
fi

echo "[$(date)] Backup database..."
docker exec "$DB" sh -c 'exec mysqldump -uroot -p"$MYSQL_ROOT_PASSWORD" --single-transaction --quick --routines --triggers rental_mobil_iqra 2>/dev/null' \
  | gzip > "$DIR/db-$STAMP.sql.gz"

echo "[$(date)] Backup foto..."
docker exec "$APP" tar -czf - -C /app/server storage > "$DIR/storage-$STAMP.tar.gz"

# Pastikan hasil tidak kosong (mis. container mati).
for f in "$DIR/db-$STAMP.sql.gz" "$DIR/storage-$STAMP.tar.gz"; do
  if [ ! -s "$f" ]; then echo "GAGAL: $f kosong" >&2; exit 1; fi
done

find "$DIR" -name 'db-*.sql.gz' -mtime +"$KEEP_DAYS" -delete
find "$DIR" -name 'storage-*.tar.gz' -mtime +"$KEEP_DAYS" -delete
echo "[$(date)] Selesai: $DIR/db-$STAMP.sql.gz ($(du -h "$DIR/db-$STAMP.sql.gz" | cut -f1)), $DIR/storage-$STAMP.tar.gz ($(du -h "$DIR/storage-$STAMP.tar.gz" | cut -f1))"
