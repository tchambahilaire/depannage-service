# Checklist déploiement (avant tests utilisateurs)

## Environnement
- `NODE_ENV=production`
- `JWT_SECRET` : valeur longue, aléatoire, tenue secrète (ne jamais committer)
- `CORS_ORIGIN` : domaines autorisés (pas `*` en prod si possible)
- `PORT` : défini par l’hébergeur si applicable

## Base de données (PostgreSQL)
- `DB_SSL=true` si requis par l’hébergeur
- `DATABASE_URL` ou `DB_HOST/PORT/NAME/USER/PASSWORD` correctement renseignés
- Schéma à jour (`npm run db:init` ou migrations appliquées)
- Comptes démo supprimés/adaptés si nécessaire

## Email (confirmations + reset futur)
- `LOGIN_MAIL_ENABLED=true` si envoi souhaité
- SMTP configuré (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`)
- `MAIL_FROM` = adresse valide (alignée SPF/DKIM de votre domaine)
- `APP_NAME` défini (ex. "Dépannage Service")

## Proxy / IP
- Si derrière un reverse proxy (Render, Nginx, Railway…) : `trust proxy` activé (déjà fait dans l’app)

## Sécurité rapide
- Mots de passe admin robustes
- Pas de secrets dans le repo (`.env` ignoré)
- HTTPS activé côté hébergeur

## Vérifications post-déploiement
- `GET /api/health` répond OK
- Connexion/inscription fonctionnent
- Envoi email testé (si activé)
- Logs serveur consultables
