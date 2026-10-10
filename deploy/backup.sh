#!/usr/bin/env bash
# Backs up the database AND the uploaded photos into /opt/junkjunkies-backups (change with BACKUP_DIR=...), keeps 14 days.
#   bash deploy/backup.sh                      run it by hand
#   crontab: 17 3 * * * cd /opt/junkjunkies && bash deploy/backup.sh >> /var/log/junkjunkies-backup.log 2>&1     (every night at 3:17)
# A backup that stays on the same server is lost if the server is lost. Copy the folder somewhere else too
# (DigitalOcean droplet backups, or copy the newest files to your own computer with scp).
set -euo pipefail
cd "$(dirname "$0")/.."
dir="${BACKUP_DIR:-/opt/junkjunkies-backups}"
umask 077
mkdir -p "$dir"
stamp=$(date +%F-%H%M)

# write to a temporary name first, so a half-finished file is never mistaken for a good backup
docker compose exec -T db pg_dump -U junkjunkies junkjunkies | gzip > "$dir/.db-$stamp.tmp"
gzip -t "$dir/.db-$stamp.tmp"
[ "$(stat -c %s "$dir/.db-$stamp.tmp")" -gt 2000 ] || { echo "database backup looks empty, keeping nothing"; rm -f "$dir/.db-$stamp.tmp"; exit 1; }
mv "$dir/.db-$stamp.tmp" "$dir/db-$stamp.sql.gz"

docker compose exec -T app tar -C /data -cf - uploads | gzip > "$dir/.up-$stamp.tmp"
gzip -t "$dir/.up-$stamp.tmp"
mv "$dir/.up-$stamp.tmp" "$dir/uploads-$stamp.tar.gz"

find "$dir" -maxdepth 1 \( -name 'db-*.sql.gz' -o -name 'uploads-*.tar.gz' \) -mtime +14 -delete
echo "backup ok: $dir/db-$stamp.sql.gz and uploads-$stamp.tar.gz ($(ls "$dir" | wc -l) files kept)"
