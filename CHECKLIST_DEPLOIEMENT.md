# Checklist déploiement (avant tests utilisateurs)

## Cible de production
- **Render uniquement pour le temps réel** (WebSocket/présence/appels) : `render.yaml`
  build `npm ci`, start `npm start` (les migrations tournent via `prestart`).
- Vercel (`api/index.js`) = API serverless **sans WebSocket** ; GitHub Pages = démo statique.
- Ne pas présenter les trois comme équivalents.

## Environnement (production)
- `NODE_ENV=production`
- `JWT_SECRET` : valeur longue et aléatoire (ex. `openssl rand -hex 32`), jamais commitée.
  Sur Render, `generateValue: true` dans `render.yaml` le génère automatiquement.
- `CORS_ORIGIN` : domaines réels uniquement (en production, sans valeur explicite l'app désactive CORS).
- `PORT` : défini par l'hébergeur si applicable.
- `DATABASE_URL` (recommandé, avec `sslmode=require`) **ou** `DB_HOST/DB_PORT/DB_NAME/DB_USER/DB_PASSWORD` + `DB_SSL=true` si requis.
- Email : `APP_URL`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`, `LOGIN_MAIL_ENABLED` (ou `=false` pour désactiver proprement).
- Optionnels mais déclarés sur Render : `GOOGLE_MAPS_API_KEY`, `STUN_URL`, `TURN_URL`, `TURN_USERNAME`, `TURN_CREDENTIAL`, `TURN_SECRET`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`.
- Fonctionnalités avancées : `PAYMENT_PROVIDER`, `PAYMENT_WEBHOOK_SECRET` (obligatoire pour `/api/payments/webhook`, HMAC-SHA256 sur le corps brut), `PUBLIC_BASE_URL`, `AI_API_KEY` / `AI_MODEL` / `AI_BASE_URL` (diagnostic IA, repli sur règles locales), `REDIS_URL`, `METRICS_TOKEN` (protège `/api/metrics`).

## Base de données (PostgreSQL)
- Schéma + migrations appliqués automatiquement au démarrage (`prestart` → `scripts/migrate.js`, source unique : `db/schema.sql` puis `db/migrations/*.sql` dans l'ordre).
- En production, un échec de migration **fait échouer le démarrage** (comportement voulu).
- Pas de seed démo par défaut : `db:init` ne crée des comptes de test que si `SEED_DEMO=1` est défini explicitement. Ne pas utiliser `SEED_DEMO=1` en production.
- Compte administrateur : définir `ADMIN_PHONE` + `ADMIN_PASSWORD` (+ `ADMIN_NAME`/`ADMIN_EMAIL` optionnels) puis lancer `npm run db:init` (ou utiliser `scripts/create-admin.js`). Changer tout mot de passe admin ayant pu circuler.
- Sauvegardes : activer PITR/Point-in-Time Recovery du fournisseur (Neon…) et vérifier la procédure de restauration (voir `EXPLOITATION.md`).

## Sécurité rapide
- HTTPS activé côté hébergeur (HSTS servi en production par l'app).
- Aucun secret dans le repo (`.env` ignoré par Git).
- Proxy : `trust proxy` est activé dans l'app (Render/Nginx/Railway…).

## Vérifications post-déploiement
- `GET /api/health/live` répond OK (processus) et `GET /api/health` OK (base).
- CI verte (lint + tests unitaires + intégration DB) sur le commit déployé.
- Connexion/inscription fonctionnent avec de vrais comptes (numéro CNI + photo de profil claire, consentement CGU/confidentialité).
- Les anciens tokens sont rejetés si `token_version` a été incrémenté.
- Envoi email testé (si activé) : vérification + reset de mot de passe reçus par email uniquement.
- Appel vocal testé dans le navigateur (politique micro `microphone=(self)`), présence WebSocket affichée.
- Logs serveur consultables et lisibles (lignes JSON avec `requestId`).
- Coordonnées de support configurées (`SUPPORT_PHONE`/`SUPPORT_WHATSAPP`/`SUPPORT_EMAIL`) et visibles.
