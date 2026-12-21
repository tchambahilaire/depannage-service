#!/usr/bin/env bash
# Sauvegarde PostgreSQL (format custom compressé).
# Usage: npm run db:backup
set -euo pipefail

BASE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT_DIR="${BACKUP_DIR:-$BASE_DIR/backups}"
mkdir -p "$OUT_DIR"

STAMP="$(date +%Y%m%d-%H%M%S)"
FILE="$OUT_DIR/depannage-${STAMP}.dump"

# Charge .env si présent (sans écraser les variables déjà exportées)
if [ -f "$BASE_DIR/.env" ]; then
  while IFS='=' read -r key value; do
    case "$key" in
      ''|\#*) continue ;;
      DB_HOST|DB_PORT|DB_NAME|DB_USER|DB_PASSWORD|DATABASE_URL)
        if [ -z "${!key:-}" ]; then export "$key=$value"; fi
        ;;
    esac
  done < "$BASE_DIR/.env"
fi

if [ -n "${DATABASE_URL:-}" ]; then
  pg_dump --format=custom --file="$FILE" "$DATABASE_URL"
else
  export PGPASSWORD="${DB_PASSWORD:-}"
  pg_dump --format=custom \
    --host="${DB_HOST:-localhost}" \
    --port="${DB_PORT:-5432}" \
    --username="${DB_USER:-app_user}" \
    --dbname="${DB_NAME:-depannage_db}" \
    --file="$FILE"
fi

echo "Sauvegarde créée : $FILE"
