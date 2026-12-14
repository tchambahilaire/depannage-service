#!/usr/bin/env bash
# Arrête le PostgreSQL local du projet.
set -euo pipefail

BASE="${DEPANNAGE_PG_HOME:-$HOME/.local/share/depannage-postgres}"
DATA="${PGDATA:-$BASE/data}"
BIN="${PG_BIN:-$BASE/pgsql/bin}"

if [ ! -x "$BIN/pg_ctl" ] && command -v pg_ctl >/dev/null 2>&1; then
  BIN="$(dirname "$(command -v pg_ctl)")"
fi

PIDFILE="$DATA/postmaster.pid"
if [ -f "$PIDFILE" ]; then
  PID="$(head -n 1 "$PIDFILE" 2>/dev/null || true)"
  if [ -z "$PID" ] || [ ! -r "/proc/$PID/cmdline" ] \
      || ! tr '\0' ' ' < "/proc/$PID/cmdline" | grep -q 'postgres'; then
    # Ne jamais envoyer SIGTERM à un PID réutilisé par un autre programme.
    echo "⚠️  PostgreSQL déjà arrêté (postmaster.pid périmé, PID ${PID:-?}) : nettoyage."
    rm -f "$PIDFILE"
    exit 0
  fi
fi

"$BIN/pg_ctl" -D "$DATA" stop
