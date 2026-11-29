#!/usr/bin/env bash
# AICT-TL backup — installed as /usr/local/sbin/aict-backup and run nightly by aict-backup.timer (as root).
#
# What it saves (one .tar.gz per app, plus one for the secrets):
#   website : database, uploaded images, official documents, session secret
#   member  : database, member photos, session secret, card secret
#   config  : /etc/aict/*.env (contains the API keys and secrets)
# SQLite databases are copied with ".backup", which is safe while the app is running (no half-written files).
#
# Optional environment (set them in /etc/default/aict-backup, read below):
#   BACKUP_DIR              where archives go                          (default /var/backups/aict)
#   KEEP_DAYS               how long to keep them                      (default 14)
#   BACKUP_PASSPHRASE_FILE  file with a passphrase -> archives are encrypted with GPG (AES-256)
#   RCLONE_REMOTE           e.g. "gdrive:aict-backups" -> archives are also copied off the server with rclone
#   BACKUP_GROUP            e.g. "deploy" -> that group may read the archives (so you can download them with scp as that user)
set -euo pipefail

[ -r /etc/default/aict-backup ] && . /etc/default/aict-backup

BACKUP_DIR=${BACKUP_DIR:-/var/backups/aict}
KEEP_DAYS=${KEEP_DAYS:-14}
WEB_DATA=${WEB_DATA:-/var/lib/aict/website/data}
WEB_UPLOADS=${WEB_UPLOADS:-/var/lib/aict/website/uploads}
MEMBER_DATA=${MEMBER_DATA:-/var/lib/aict/member/data}
STAMP=$(date +%Y%m%d-%H%M%S)

command -v sqlite3 >/dev/null || { echo "sqlite3 is not installed (sudo apt install sqlite3)" >&2; exit 1; }
umask 077
mkdir -p "$BACKUP_DIR"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
made=()

pack() { # pack <name> : tar the staging folder $work/<name>, encrypt if requested
  local name=$1 out="$BACKUP_DIR/$1-$STAMP.tar.gz"
  tar -C "$work" -czf "$out" "$name"
  if [ -n "${BACKUP_PASSPHRASE_FILE:-}" ]; then
    gpg --batch --yes --quiet --pinentry-mode loopback --passphrase-file "$BACKUP_PASSPHRASE_FILE" \
        --symmetric --cipher-algo AES256 -o "$out.gpg" "$out"
    rm -f "$out"; out="$out.gpg"
  fi
  if [ -n "${BACKUP_GROUP:-}" ]; then chgrp "$BACKUP_GROUP" "$out" && chmod 640 "$out"; fi
  made+=("$out")
  echo "saved $out ($(du -h "$out" | cut -f1))"
}

backup_data() { # backup_data <name> <data dir> [extra dir ...]
  local name=$1 data=$2; shift 2
  [ -d "$data" ] || { echo "skip $name: $data does not exist"; return 0; }
  mkdir -p "$work/$name"
  local db
  for db in "$data"/*.db; do
    [ -e "$db" ] && sqlite3 "$db" ".backup '$work/$name/$(basename "$db")'"
  done
  local f
  for f in "$data"/.jwt-secret "$data"/.card-secret; do [ -e "$f" ] && cp -p "$f" "$work/$name/"; done
  [ -d "$data/photos" ] && cp -a "$data/photos" "$work/$name/photos"
  local extra
  for extra in "$@"; do [ -d "$extra" ] && cp -a "$extra" "$work/$name/$(basename "$extra")"; done
  pack "$name"
}

backup_data website "$WEB_DATA" "$WEB_UPLOADS"
backup_data member "$MEMBER_DATA"

if [ -d /etc/aict ]; then
  mkdir -p "$work/config"
  cp -a /etc/aict/. "$work/config/"
  pack config
fi

# remove old archives
find "$BACKUP_DIR" -maxdepth 1 -type f \( -name '*.tar.gz' -o -name '*.tar.gz.gpg' \) -mtime +"$KEEP_DAYS" -delete

# off-site copy (strongly recommended: a backup on the same disk does not survive a lost server)
if [ -n "${RCLONE_REMOTE:-}" ] && command -v rclone >/dev/null; then
  for f in "${made[@]}"; do rclone copy "$f" "$RCLONE_REMOTE" --quiet; done
  echo "copied ${#made[@]} file(s) to $RCLONE_REMOTE"
fi
echo "backup finished $(date -Is)"
