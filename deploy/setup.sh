#!/usr/bin/env bash
# One-command setup for a fresh Ubuntu server (22.04, 24.04 or 26.04): installs Docker, writes .env with random
# secrets, builds and starts Junk Junkies. Safe to run again: it keeps your .env and just rebuilds and restarts.
#
#   cd /opt/junkjunkies && bash deploy/setup.sh                 # reachable at http://SERVER-IP
#   DOMAIN=example.com bash deploy/setup.sh                      # real HTTPS (DNS A record must already point here)
#
# Docker install steps follow https://docs.docker.com/engine/install/ubuntu/
set -euo pipefail

say() { printf '\n\033[1;32m==> %s\033[0m\n' "$*"; }
die() { printf '\n\033[1;31mERROR: %s\033[0m\n' "$*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || die "Run as root. Type: sudo -i   and then run this again."
cd "$(dirname "$0")/.."
[ -f docker-compose.yml ] || die "Run this from inside the junkjunkies folder (docker-compose.yml not found)."

. /etc/os-release
case "${ID:-}" in
  ubuntu) ;;
  *) die "This script supports Ubuntu only (this server is '${PRETTY_NAME:-unknown}'). Send me that name and I will add it." ;;
esac
case "${VERSION_ID:-}" in
  22.04|24.04|26.04) ;;
  *) die "Docker's docs list Ubuntu 22.04, 24.04 and 26.04. This server is ${VERSION_ID:-unknown}. Send me that number." ;;
esac

# A small server can run out of memory while building. Add 2 GB of swap if there is little memory and no swap.
mem_mb=$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)
swap_mb=$(awk '/SwapTotal/ {print int($2/1024)}' /proc/meminfo)
if [ "$mem_mb" -lt 2000 ] && [ "$swap_mb" -lt 512 ] && [ ! -f /swapfile ]; then
  say "Only ${mem_mb} MB of memory: adding 2 GB of swap so the build does not run out"
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

if ! command -v docker >/dev/null 2>&1 || ! docker compose version >/dev/null 2>&1; then
  say "Installing Docker"
  export DEBIAN_FRONTEND=noninteractive
  apt-get update
  apt-get install -y ca-certificates curl
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  tee /etc/apt/sources.list.d/docker.sources >/dev/null <<EOF
Types: deb
URIs: https://download.docker.com/linux/ubuntu
Suites: $(. /etc/os-release && echo "${UBUNTU_CODENAME:-$VERSION_CODENAME}")
Components: stable
Architectures: $(dpkg --print-architecture)
Signed-By: /etc/apt/keyrings/docker.asc
EOF
  apt-get update
  apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
  systemctl enable --now docker
fi

fresh=0
if [ ! -f .env ]; then
  fresh=1
  say "Creating .env with random secrets"
  umask 077
  ip0=$(curl -fsS https://api.ipify.org 2>/dev/null || hostname -I | awk '{print $1}')
  if [ -n "${DOMAIN:-}" ]; then site="https://${DOMAIN}"; else site="http://${ip0}"; fi
  {
    echo "DOMAIN=${DOMAIN:-}"
    echo "SITE_URL=${site}"
    echo "VITE_REMOTE=1"
    echo "VITE_DEMO=0"
    echo "VITE_LAUNCH_FREE=1"
    echo "VITE_SUBSCRIPTIONS_START="
    echo "SMTP_HOST="
    echo "SMTP_PORT=587"
    echo "SMTP_USER="
    echo "SMTP_PASS="
    echo "MAIL_FROM="
    echo "MAIL_FOOTER_ADDRESS="
    echo "SITE_NAME=Junk Junkies"
    echo "CHAT_STATUS_NOTE="
    echo "DB_PASSWORD=$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')"
    echo "CRON_SECRET="
    echo "AUTH_JWKS_URL="
    echo "AUTH_ISSUER="
    echo "AUTH_AUDIENCE="
    echo "VENICE_API_KEY="
    echo "SUPPORT_EMAIL="
  } > .env
elif [ -n "${DOMAIN:-}" ]; then
  # a domain was given on this run: set it without touching the other values
  if grep -q '^DOMAIN=' .env; then sed -i "s|^DOMAIN=.*|DOMAIN=${DOMAIN}|" .env; else echo "DOMAIN=${DOMAIN}" >> .env; fi
  if grep -q '^SITE_URL=' .env; then sed -i "s|^SITE_URL=.*|SITE_URL=https://${DOMAIN}|" .env; else echo "SITE_URL=https://${DOMAIN}" >> .env; fi
fi

say "Building and starting (the first build takes a few minutes)"
docker compose up -d --build

say "Waiting for the site to answer"
ok=0
for i in $(seq 1 60); do
  # ask the app itself, so this also works when another web server (nginx) already owns ports 80 and 443
  if docker compose exec -T app node -e "fetch('http://127.0.0.1:3000/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" >/dev/null 2>&1; then ok=1; break; fi
  sleep 3
done
if [ "$ok" -ne 1 ]; then
  docker compose ps || true
  docker compose logs --tail=60 || true
  die "The site did not answer in 3 minutes. Copy everything above and send it to me."
fi

# a database that already existed before this version needs the newer tables and columns added
applied=0
for i in 1 2 3 4 5 6 7 8 9 10; do docker compose exec -T app node scripts/apply-schema.mjs && { applied=1; break; }; echo "(waiting for the database, try $i of 10)"; sleep 3; done
[ "$applied" -eq 1 ] || die "The database setup failed. Nothing was lost. Send me the lines above."

ip=$(curl -fsS https://api.ipify.org 2>/dev/null || hostname -I | awk '{print $1}')
dom=$(grep '^DOMAIN=' .env | cut -d= -f2-)
say "Done."
if [ -n "$dom" ]; then echo "Open https://$dom   (HTTPS can take a minute the first time)"; else echo "Open http://$ip"; fi
# only on the very first install: later runs (updates) never switch the launch setting back on
if [ "$fresh" -eq 1 ]; then
  docker compose exec -T app node scripts/launch.mjs on >/dev/null 2>&1 && echo "Free launch is ON (bidding and email alerts free). Turn it off later with: docker compose exec app node scripts/launch.mjs off" || true
fi
# nightly backup at 03:17 (database + photos). Safe to repeat: the file is rewritten each time.
if [ "$(id -u)" -eq 0 ] && [ -d /etc/cron.d ]; then
  printf '17 3 * * * root cd %s && bash deploy/backup.sh >> /var/log/junkjunkies-backup.log 2>&1\n' "$(pwd)" > /etc/cron.d/junkjunkies-backup
  chmod 644 /etc/cron.d/junkjunkies-backup
  echo "Nightly backup is scheduled (3:17 am) into /opt/junkjunkies-backups. Copy that folder off the server too."
fi
echo "Your secrets are in $(pwd)/.env. Do not share that file."
