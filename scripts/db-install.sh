#!/usr/bin/env bash
# Installe une instance PostgreSQL "portable" dans ~/.local/share/depannage-postgres
# (aucun droit root nécessaire) puis initialise le cluster.
set -euo pipefail

BASE="${DEPANNAGE_PG_HOME:-$HOME/.local/share/depannage-postgres}"
VERSION="${PG_VERSION:-16.16.0-beta.19}"
TMP="$(mktemp -d)"

mkdir -p "$BASE"

if [ ! -x "$BASE/pgsql/bin/pg_ctl" ]; then
  echo "⬇️  Téléchargement de PostgreSQL $VERSION..."
  npm install --prefix "$TMP" "@embedded-postgres/linux-x64@$VERSION" >/dev/null
  cp -r "$TMP/node_modules/@embedded-postgres/linux-x64/native" "$BASE/pgsql"
fi

if [ ! -f "$BASE/data/PG_VERSION" ]; then
  "$BASE/pgsql/bin/initdb" -D "$BASE/data" -U postgres --auth=trust --encoding=UTF8
fi

rm -rf "$TMP"
echo "✅ PostgreSQL portable installé dans $BASE"
echo "   Démarrez-le avec : npm run db:start"
