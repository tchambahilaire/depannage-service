#!/usr/bin/env bash
# Démarre PostgreSQL local si nécessaire (dev/local uniquement).
# Ne fait rien en production ou si la base répond déjà.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

if [ "${NODE_ENV:-development}" = "production" ]; then
  exit 0
fi

# Charge les variables DB nécessaires aux checks (sans sourcer tout .env).
if [ -f .env ]; then
  DB_HOST="${DB_HOST:-$(grep -E '^DB_HOST=' .env | tail -1 | cut -d= -f2- | tr -d '"' | tr -d "'")}"
  DB_PORT="${DB_PORT:-$(grep -E '^DB_PORT=' .env | tail -1 | cut -d= -f2- | tr -d '"' | tr -d "'")}"
  DB_USER="${DB_USER:-$(grep -E '^DB_USER=' .env | tail -1 | cut -d= -f2- | tr -d '"' | tr -d "'")}"
  DB_NAME="${DB_NAME:-$(grep -E '^DB_NAME=' .env | tail -1 | cut -d= -f2- | tr -d '"' | tr -d "'")}"
  export DB_HOST DB_PORT DB_USER DB_NAME
fi

DB_HOST="${DB_HOST:-localhost}"
DB_PORT="${DB_PORT:-5432}"
DB_USER="${DB_USER:-app_user}"
DB_NAME="${DB_NAME:-depannage_db}"

db_ready() {
  node -e "
    const net=require('net');
    const s=net.createConnection({host:process.env.DB_HOST||'localhost', port:+(process.env.DB_PORT||5432)});
    const t=setTimeout(()=>{s.destroy(); process.exit(1);}, 800);
    s.on('connect',()=>{clearTimeout(t); s.end(); process.exit(0);});
    s.on('error',()=>{clearTimeout(t); process.exit(1);});
  " >/dev/null 2>&1
}

if db_ready; then
  echo "[db] PostgreSQL déjà disponible sur ${DB_HOST}:${DB_PORT}."
  exit 0
fi

case "${DB_HOST}" in
  localhost|127.0.0.1|::1) ;;
  *)
    echo "[db] Base distante indisponible sur ${DB_HOST}:${DB_PORT} (démarrage automatique local ignoré)." >&2
    echo "[db] Vérifiez DB_HOST/DB_PORT/DATABASE_URL et que PostgreSQL est accessible." >&2
    exit 1
    ;;
esac

echo "[db] Base indisponible sur ${DB_HOST}:${DB_PORT} — démarrage automatique..."

start_db() {
  if command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then
    if docker info >/dev/null 2>&1; then
      echo "[db] Démarrage via docker compose..."
      if docker compose up -d postgres >/dev/null 2>&1; then
        for i in $(seq 1 30); do
          if docker compose exec -T postgres pg_isready -U "${DB_USER:-app_user}" -d "${DB_NAME:-depannage_db}" >/dev/null 2>&1; then
            echo "[db] PostgreSQL prêt (docker)."
            return 0
          fi
          sleep 1
        done
        echo "[db] PostgreSQL (docker) n'a pas répondu à temps, tentative portable..." >&2
      else
        echo "[db] Échec docker compose, tentative portable..." >&2
      fi
    fi
  fi

  if [ -x scripts/db-start.sh ]; then
    echo "[db] Démarrage via installation portable..."
    bash scripts/db-start.sh
    return 0
  fi

  echo "[db] Aucune méthode de démarrage DB trouvée (docker ou scripts/db-start.sh)." >&2
  echo "[db] Installez PostgreSQL puis lancez : npm run db:install && npm run db:init" >&2
  return 1
}

start_db

# Attente de disponibilité réelle (le portable peut prendre quelques secondes).
for i in $(seq 1 30); do
  if db_ready; then
    echo "[db] PostgreSQL prêt sur ${DB_HOST}:${DB_PORT}."
    exit 0
  fi
  sleep 1
done

echo "[db] PostgreSQL démarré mais pas encore joignable sur ${DB_HOST}:${DB_PORT}." >&2
echo "[db] Vérifiez les logs : $HOME/.local/share/depannage-postgres/postgres.log" >&2
exit 1
