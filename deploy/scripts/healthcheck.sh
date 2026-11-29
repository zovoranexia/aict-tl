#!/usr/bin/env bash
# Quick status of the whole installation.   Usage:  bash /srv/aict/website/deploy/scripts/healthcheck.sh  [website-domain] [member-domain]
WEB=${1:-ict.org.tl}
MEM=${2:-member.ict.org.tl}
ok()   { printf '  \033[32mOK\033[0m   %s\n' "$1"; }
fail() { printf '  \033[31mFAIL\033[0m %s\n' "$1"; BAD=1; }
BAD=0

echo "Services"
for s in aict-website aict-member caddy; do
  systemctl is-active --quiet "$s" && ok "$s is running" || fail "$s is NOT running  (sudo journalctl -u $s -n 50)"
done
systemctl is-active --quiet aict-backup.timer && ok "backup timer is active" || fail "backup timer is not active"

echo "Local ports"
curl -fsS -o /dev/null http://127.0.0.1:3010/api/public/content && ok "website answers on 127.0.0.1:3010" || fail "website does not answer on 127.0.0.1:3010"
curl -fsS -o /dev/null http://127.0.0.1:4000/ && ok "member portal answers on 127.0.0.1:4000" || fail "member portal does not answer on 127.0.0.1:4000"

echo "Public HTTPS"
for d in "$WEB" "$MEM"; do
  code=$(curl -s -o /dev/null -w '%{http_code}' "https://$d/" || true)
  [ "$code" = "200" ] && ok "https://$d/ -> 200" || fail "https://$d/ -> ${code:-no answer}"
done

echo "Backups"
last=$(ls -1t /var/backups/aict/member-*.tar.gz* 2>/dev/null | head -1)
if [ -n "$last" ]; then
  age=$(( ( $(date +%s) - $(stat -c %Y "$last") ) / 3600 ))
  [ "$age" -le 30 ] && ok "latest member backup is ${age} h old" || fail "latest member backup is ${age} h old (expected < 30 h)"
else
  fail "no backup found in /var/backups/aict"
fi

echo "Disk"
use=$(df --output=pcent / | tail -1 | tr -dc '0-9')
[ "$use" -lt 85 ] && ok "disk is ${use}% full" || fail "disk is ${use}% full"
exit $BAD
