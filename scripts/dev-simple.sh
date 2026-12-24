#!/usr/bin/env bash
# Démarre l'app en mode développement avec affichage simplifié (seulement l'URL finale)
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

# Démarrage DB silencieux (messages vers stderr uniquement)
bash scripts/ensure-db.sh 2>/dev/null || echo "[db] DB non disponible, l'app démarrera sans base." >&2

# Appliquements migrations silencieuses
node scripts/migrate.js 2>/dev/null || true

# Lancement du serveur
exec npx --no-install nodemon &
PID_NODENON=$!

# Attendre que le serveur soit prêt et afficher seulement l'URL
sleep 3

# Récupérer l'URL du serveur depuis les logs nodemon ou utiliser le port par défaut
PORT=${PORT:-5000}
echo ""
echo "🚀 Serveur démarré sur http://localhost:${PORT}"
echo "   Appuyez sur Ctrl+C pour arrêter"
echo ""

# Garder le script en vie et laisser nodemon tourner
wait $PID_NODENON