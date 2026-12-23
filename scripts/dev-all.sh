#!/usr/bin/env bash
# Démarre la base (si nécessaire), applique les migrations, puis lance l'app.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

bash scripts/ensure-db.sh

# Migrations idempotentes (sans bloquer le dev si la base n'est pas prête).
node scripts/migrate.js || true

exec npx --no-install nodemon
