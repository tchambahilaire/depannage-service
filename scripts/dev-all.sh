#!/usr/bin/env bash
# Démarre la base (docker si disponible, sinon installation portable) puis l'app.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

start_db() {
  if command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then
    if docker info >/dev/null 2>&1; then
      echo "[db] Démarrage via docker compose..."
      docker compose up -d postgres >/dev/null
      # attendre que postgres soit prêt
      for i in $(seq 1 30); do
        if docker compose exec -T postgres pg_isready -U "${DB_USER:-app_user}" -d "${DB_NAME:-depannage_db}" >/dev/null 2>&1; then
          echo "[db] PostgreSQL prêt."
          return 0
        fi
        sleep 1
      done
      echo "[db] PostgreSQL n'a pas répondu à temps." >&2
      return 1
    fi
  fi

  if [ -x scripts/db-start.sh ]; then
    echo "[db] Démarrage via installation portable..."
    bash scripts/db-start.sh
    return 0
  fi

  echo "[db] Aucune méthode de démarrage DB trouvée (docker ou scripts/db-start.sh)." >&2
  return 1
}

start_db
exec npm run dev
