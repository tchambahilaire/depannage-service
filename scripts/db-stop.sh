#!/usr/bin/env bash
# Arrête le PostgreSQL local du projet.
set -euo pipefail

BASE="${DEPANNAGE_PG_HOME:-$HOME/.local/share/depannage-postgres}"
DATA="${PGDATA:-$BASE/data}"
BIN="${PG_BIN:-$BASE/pgsql/bin}"

if [ ! -x "$BIN/pg_ctl" ] && command -v pg_ctl >/dev/null 2>&1; then
  BIN="$(dirname "$(command -v pg_ctl)")"
fi

"$BIN/pg_ctl" -D "$DATA" stop
