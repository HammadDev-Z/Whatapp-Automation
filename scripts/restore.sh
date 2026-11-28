#!/bin/bash
# Restores whatsapp_codes from a backup created by scripts/backup.sh.
# Usage: ./scripts/restore.sh [path-to-backup.sql.gz]
# With no argument, restores the most recent file in ./backups/.
set -euo pipefail

cd "$(dirname "$0")/.."

BACKUP_FILE="${1:-}"
if [ -z "$BACKUP_FILE" ]; then
  BACKUP_FILE=$(ls -t ./backups/whatsapp_codes_*.sql.gz 2>/dev/null | head -1)
fi

if [ -z "$BACKUP_FILE" ] || [ ! -f "$BACKUP_FILE" ]; then
  echo "No backup file found. Pass one explicitly: ./scripts/restore.sh ./backups/whatsapp_codes_YYYYMMDD_HHMMSS.sql.gz" >&2
  exit 1
fi

echo "About to DROP and recreate whatsapp_codes from: $BACKUP_FILE"
read -p "Type YES to continue: " CONFIRM
if [ "$CONFIRM" != "YES" ]; then
  echo "Aborted."
  exit 1
fi

docker compose exec -T postgres psql -U postgres -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = 'whatsapp_codes' AND pid <> pg_backend_pid();"
docker compose exec -T postgres psql -U postgres -c "DROP DATABASE IF EXISTS whatsapp_codes;"
docker compose exec -T postgres psql -U postgres -c "CREATE DATABASE whatsapp_codes;"
gunzip -c "$BACKUP_FILE" | docker compose exec -T postgres psql -U postgres -d whatsapp_codes

echo "Restored from $BACKUP_FILE. Restart the app: docker compose --profile app up -d --build"
