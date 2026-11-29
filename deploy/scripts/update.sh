#!/usr/bin/env bash
# Update one app to the latest code on GitHub.   Usage:  /srv/aict/website/deploy/scripts/update.sh website|member
# Run as the "deploy" user (the owner of /srv/aict/*). It needs sudo only to back up and to restart the service.
#
# Steps: backup -> git pull (fast-forward only) -> npm ci -> restart -> health check.
# If the health check fails it tells you how to roll back to the previous version.
set -euo pipefail

# everything is inside main(), so git pulling this very file mid-run cannot confuse bash
main() {
APP=${1:-}
case "$APP" in
  website) PORT=3010; URL_PATH=/api/public/content ;;
  member)  PORT=4000; URL_PATH=/ ;;
  *) echo "usage: $0 website|member" >&2; exit 2 ;;
esac

cd "/srv/aict/$APP"
OLD=$(git rev-parse --short HEAD)
git fetch --quiet origin main
if [ "$(git rev-parse HEAD)" = "$(git rev-parse origin/main)" ]; then
  echo "$APP is already up to date ($OLD)."; exit 0
fi

echo "== changes since $OLD =="
git log --oneline HEAD..origin/main

echo "== backup before updating =="
sudo /usr/local/sbin/aict-backup

echo "== pulling and installing =="
git pull --ff-only --quiet origin main
npm ci --omit=dev --no-audit --no-fund

echo "== restarting aict-$APP =="
sudo systemctl restart "aict-$APP"

for i in 1 2 3 4 5 6 7 8 9 10; do
  sleep 1
  if curl -fsS -o /dev/null "http://127.0.0.1:$PORT$URL_PATH"; then
    echo "OK: $APP now runs $(git rev-parse --short HEAD) (was $OLD)"; exit 0
  fi
done

echo "!! $APP did not answer after the update. Look at:  sudo journalctl -u aict-$APP -n 50 --no-pager" >&2
echo "!! To go back:  cd /srv/aict/$APP && git checkout $OLD && npm ci --omit=dev && sudo systemctl restart aict-$APP" >&2
exit 1
}
main "$@"
exit $?
