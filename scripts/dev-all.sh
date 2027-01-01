#!/usr/bin/env bash
# Démarre la base (si nécessaire), applique les migrations, puis lance l'app.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

# Arrêter toute instance précédente de nodemon de CE projet (évite les
# multiple watchers qui s'entretuent sur le port 5000 et laissent l'écran vide).
PROJECT_DIR="$(pwd)"
ps -eo pid=,args= | awk -v dir="$PROJECT_DIR" '
    index($0, dir "/node_modules/.bin/nodemon") > 0 ||
    index($0, "sh -c nodemon") > 0 { print $1 }
' | xargs -r kill -9 2>/dev/null || true

# Libérer le port de l'application si un autre processus l'occupe encore
fuser -k 5000/tcp 2>/dev/null || true

bash scripts/ensure-db.sh

# Migrations idempotentes (sans bloquer le dev si la base n'est pas prête).
node scripts/migrate.js || true

# --- Message centré à la fin des migrations (texte pleinement visible) ---
COLS=$(tput cols 2>/dev/null || echo 80)
TEXT="J'accepte les Conditions d'utilisation et la Politique de confidentialité."
TXT_LEN=${#TEXT}

# Si le texte est plus large que le terminal, on l'affiche à gauche (pas de centrage)
if [ "$TXT_LEN" -gt "$COLS" ]; then
  printf '%s\n' "$TEXT"
else
  LEAD=$(( (COLS - TXT_LEN) / 2 ))
  printf "%*s%s\n" "$LEAD" "" "$TEXT"
fi

exec npx --no-install nodemon
