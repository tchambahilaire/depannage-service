#!/usr/bin/env bash
# Démarre le PostgreSQL local du projet (installation "portable", sans root).
set -euo pipefail

BASE="${DEPANNAGE_PG_HOME:-$HOME/.local/share/depannage-postgres}"
DATA="${PGDATA:-$BASE/data}"
BIN="${PG_BIN:-$BASE/pgsql/bin}"
PORT="${DB_PORT:-5432}"

if [ ! -x "$BIN/pg_ctl" ]; then
  if command -v pg_ctl >/dev/null 2>&1; then
    BIN="$(dirname "$(command -v pg_ctl)")"
  else
    echo "❌ pg_ctl introuvable. Installez PostgreSQL ou lancez scripts/db-install.sh." >&2
    exit 1
  fi
fi

if "$BIN/pg_ctl" -D "$DATA" status >/dev/null 2>&1; then
  echo "✅ PostgreSQL est déjà démarré ($DATA)"
  exit 0
fi

"$BIN/pg_ctl" -D "$DATA" -l "$BASE/postgres.log" -o "-p $PORT -k /tmp" start
echo "✅ PostgreSQL démarré sur le port $PORT"
