#!/usr/bin/env bash
# Update the live site to the newest code. Keeps all data. Run on the server:  cd /opt/junkjunkies && bash deploy/update.sh
# It backs up first, downloads the new code, rebuilds, applies any database changes (db/schema.sql and db/migrations),
# and checks that the site answers.
set -euo pipefail
cd "$(dirname "$0")/.."
echo "==> Backing up first"
bash deploy/backup.sh
echo "==> Downloading the new code"
git pull --ff-only
echo "==> Building and restarting"
docker compose up -d --build
echo "==> Applying database changes"
applied=0
for i in $(seq 1 20); do docker compose exec -T app node scripts/apply-schema.mjs && { applied=1; break; }; sleep 3; done
[ "$applied" -eq 1 ] || { echo "The database changes failed. Nothing was lost (backup made first). Send me the lines above."; exit 1; }
echo "==> Checking the site answers"
ok=0
for i in $(seq 1 30); do
  if docker compose exec -T app node -e "fetch('http://127.0.0.1:3000/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" >/dev/null 2>&1; then ok=1; break; fi
  sleep 2
done
[ "$ok" -eq 1 ] || { docker compose logs --tail=40 app; echo "The site did not answer. Send me the lines above."; exit 1; }
# nightly backup at 03:17 (database + photos). Safe to repeat: the file is rewritten each time.
if [ "$(id -u)" -eq 0 ] && [ -d /etc/cron.d ]; then
  printf '17 3 * * * root cd %s && bash deploy/backup.sh >> /var/log/junkjunkies-backup.log 2>&1\n' "$(pwd)" > /etc/cron.d/junkjunkies-backup
  chmod 644 /etc/cron.d/junkjunkies-backup
  echo "Nightly backup is scheduled (3:17 am) into /opt/junkjunkies-backups. Copy that folder off the server too."
fi
echo "Updated and healthy: $(git log --oneline -1)"
