#!/usr/bin/env bash
# Démarre la base (si nécessaire), applique les migrations, puis lance l'app.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

# Free port 5000 s'il est déjà occupé (résout l'erreur EADDRINUSE "une fois pour toutes")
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
