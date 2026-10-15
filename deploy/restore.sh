#!/usr/bin/env bash
# Puts a backup back (replaces what is on this server). Use it on a new or broken server after `bash deploy/setup.sh` has run once.
#   bash deploy/restore.sh /opt/junkjunkies-backups/db-2026-10-15-0317.sql.gz [/opt/junkjunkies-backups/uploads-2026-10-15-0317.tar.gz]
# Needs: the same .env as the old server (it holds DB_PASSWORD and your keys; the backups do NOT contain it, so keep a copy of .env somewhere safe).
# What it does, in order: makes a safety backup of what is there now, stops the website, wipes the jj database schema (a plain restore on top of a
# fresh one would fail halfway and quietly keep the wrong settings and a new unsubscribe secret), loads the backup, starts the website, puts the photos back
# and applies any newer database changes.
set -euo pipefail
cd "$(dirname "$0")/.."
db="${1:-}"; up="${2:-}"
[ -n "$db" ] && [ -f "$db" ] || { echo "Usage: bash deploy/restore.sh <db-backup.sql.gz> [uploads-backup.tar.gz]"; exit 1; }
[ -z "$up" ] || [ -f "$up" ] || { echo "Photos file not found: $up"; exit 1; }
gzip -t "$db"
[ -z "$up" ] || gzip -t "$up"
echo "This REPLACES the database on this server with: $db"
read -r -p "Type RESTORE to continue: " ok
[ "$ok" = "RESTORE" ] || { echo "Nothing was changed."; exit 1; }
echo "==> Safety backup of what is here now (if there is anything)"
bash deploy/backup.sh || echo "(no safety backup was possible, continuing because you confirmed)"
echo "==> Stopping the website"
docker compose stop app
echo "==> Loading the backup"
docker compose exec -T db psql -U junkjunkies -d junkjunkies -v ON_ERROR_STOP=1 -q -c "drop schema if exists jj cascade"
gunzip -c "$db" | docker compose exec -T db psql -U junkjunkies -d junkjunkies -v ON_ERROR_STOP=1 -q
echo "==> Starting the website"
docker compose up -d app
if [ -n "$up" ]; then
  echo "==> Putting the photos back"
  sleep 5
  gunzip -c "$up" | docker compose exec -T app tar -C /data -xf -
fi
echo "==> Applying newer database changes"
applied=0
for i in $(seq 1 20); do docker compose exec -T app node scripts/apply-schema.mjs && { applied=1; break; }; sleep 3; done
[ "$applied" -eq 1 ] || { echo "The restore loaded but applying newer changes failed. Send me the lines above."; exit 1; }
echo "Restore finished. Open the site and sign in to check."
