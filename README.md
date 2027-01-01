# Dépannage Service

Plateforme d'assistance routière : les chauffeurs signalent une panne, les mécaniciens vérifiés reçoivent la demande, puis l'intervention est suivie et payée dans l'application.

## Ce qui a été refondu

- **Frontend professionnel** : interface découpée (`public/index.html`, `public/css/styles.css`, `public/js/app.js`) avec design system, layout responsive, mode sombre, écrans d'authentification, tableaux de bord chauffeur/mécanicien/admin, suivi GPS, factures, notifications, catalogue, etc.
- **Temps réel & GPS** : position réelle du chauffeur lors d'une demande, partage automatique de la position des mécaniciens, carte Leaflet et actualisation automatique des demandes (12 s) avec notifications.
- **Validation des mécaniciens** : les nouveaux mécaniciens doivent être validés par un administrateur avant d'apparaître auprès des chauffeurs et d'accepter des interventions.
- **Backend propre** : API Express structurée (`src/config`, `controllers`, `routes`, `middleware`, `utils`) avec validation des entrées, JWT, mots de passe hachés (bcrypt), limitation de débit sur l'auth, en-têtes de sécurité, gestion d'erreurs centralisée.
- **Base de données** : schéma PostgreSQL (`db/schema.sql`) pour utilisateurs, interventions, avis et messages + script d'initialisation et migrations versionnées (`db/migrations/`).
- **Fonctionnalités avancées** : dispatch géographique (classement des mécaniciens par distance/charge/note), timeline des interventions, devis accepté/refusé, paiements avec webhook signé, journal d'audit, idempotence des requêtes et diagnostic IA (mode règles par défaut).

## Stack

| Couche | Technologies |
| --- | --- |
| Front | HTML, CSS, JavaScript, Leaflet, Font Awesome |
| Back | Node.js, Express, PostgreSQL (`pg`), JWT, bcrypt |
| Outils | dotenv, cors, nodemon, tests `node:test` |

## Structure

```text
.
├── api/index.js                  # entrée serverless Vercel
├── db/schema.sql                 # schéma PostgreSQL
├── db/migrations/                # migrations versionnées (003 = fonctionnalités avancées)
├── index.js                      # entrée serveur (local / Render)
├── public/
│   ├── index.html                # shell HTML
│   ├── css/styles.css            # design system / UI
│   └── js/app.js                 # logique frontend
├── scripts/
│   ├── db-init.js                # création schéma + comptes démo
│   └── ...
├── src/
│   ├── app.js                    # application Express
│   ├── config/                   # env + pool PostgreSQL
│   ├── controllers/              # auth, users, interventions, reviews, messages
│   ├── middleware/               # auth JWT, sécurité, erreurs
│   ├── routes/                   # routes API
│   └── utils/                    # validation, tokens, sérialisation, erreurs
└── test/                         # tests unitaires / HTTP
```

## Installation

```bash
npm install
cp .env.example .env
```

Renseigner ensuite les variables de `.env` (au minimum `JWT_SECRET` et les accès PostgreSQL).

## Base de données

### Option A — Docker (recommandé)

```bash
npm run db:up      # démarre PostgreSQL (docker compose)
npm run db:init    # crée le schéma + comptes démo
# npm run db:down  # arrêter
# npm run db:reset # supprimer le volume (données perdues)
```

### Option B — PostgreSQL déjà installé

```bash
npm run db:init
```

### Option C — Installation portable (sans root)

```bash
npm run db:install
npm run db:start
npm run db:init
# npm run db:stop   # pour arrêter
```

Sauvegarde : `npm run db:backup` (dump dans `backups/`).

## Démarrage

```bash
npm run dev        # démarre la DB (docker ou portable) puis l'app en dev (nodemon)
npm run dev:server # serveur seul (sans démarrer la DB)
npm start          # production
```

> Après un redémarrage de la machine, PostgreSQL n'est pas lancé automatiquement (sauf service système/docker actif). `npm run dev` le démarre pour vous. Si vous utilisez `npm run dev:server`, lancez d'abord la base (`npm run db:up` ou `npm run db:start`).

- Application : http://localhost:5000
- Santé API : http://localhost:5000/api/health

## Inscription (chauffeurs et mécaniciens)

L'inscription d'un chauffeur ou d'un mécanicien exige :

- le **numéro CNI** ;
- une **photo de profil claire** (photo de la personne, JPEG/PNG/WEBP/GIF, 4 Mo max côté navigateur) ;
- la **photo de la CNI** est optionnelle (utile pour vérification, mais non obligatoire pour les tests).

Les informations sont stockées dans la base (`users.cni_number`, `users.profile_photo`, `users.cni_photo`) et peuvent être mises à jour depuis « Profil & sécurité ». Un e-mail de confirmation/vérification est envoyé à l'inscription ; l'API renvoie `mailConfirmationSent` pour indiquer si l'envoi SMTP a réussi. Le changement de mot de passe est disponible depuis « Profil & sécurité » (`PATCH /api/users/me/password`).

## Comptes et mise en ligne

Le mode démo de l'interface a été désactivé : les utilisateurs doivent créer de vrais comptes (nom, téléphone, e-mail, CNI, photos).

### Créer le compte administrateur (recommandé)

Définissez dans `.env` puis lancez `npm run db:init` :

```env
ADMIN_PHONE=7XXXXXXXX
ADMIN_NAME=Administrateur
ADMIN_EMAIL=admin@votredomaine.com
ADMIN_PASSWORD=MotDePasseSolide123
```

### Comptes de test (optionnel, développement uniquement)

Pour créer des comptes de test locaux, lancez explicitement :

```bash
SEED_DEMO=1 npm run db:init
```

> N'utilisez pas `SEED_DEMO=1` en production (mots de passe publics).

## API (principales routes)

| Méthode | Route | Accès | Description |
| --- | --- | --- | --- |
| `GET` | `/api/health` | public | État du service |
| `GET` | `/api/stats` | public | Statistiques globales |
| `POST` | `/api/auth/register` | public | Inscription |
| `POST` | `/api/auth/login` | public | Connexion (email ou téléphone) |
| `GET` | `/api/auth/me` | authentifié | Profil courant |
| `GET` | `/api/mechanics` | public | Liste des mécaniciens vérifiés |
| `GET` | `/api/users` | admin | Liste des utilisateurs |
| `PATCH` | `/api/users/me` | authentifié | Mise à jour du profil |
| `PATCH` | `/api/users/me/availability` | mécanicien | Disponibilité |
| `PATCH` | `/api/users/me/location` | authentifié | Partager sa position GPS |
| `PATCH` | `/api/users/:id/verification` | admin | Valider / retirer un mécanicien |
| `POST` | `/api/interventions` | chauffeur | Créer une intervention |
| `GET` | `/api/interventions` | authentifié | Lister les interventions |
| `GET` | `/api/interventions/:id/timeline` | concerné | Historique daté de l'intervention |
| `GET` | `/api/interventions/:id/candidates` | chauffeur/admin | Mécaniciens classés (distance, note, charge) |
| `POST` | `/api/interventions/:id/accept` | mécanicien | Accepter une intervention |
| `PATCH` | `/api/interventions/:id/status` | concerné | Mettre à jour le statut (+ horodatage) |
| `POST` | `/api/interventions/:id/quote` | mécanicien assigné | Proposer un devis |
| `POST` | `/api/interventions/:id/quote/decision` | chauffeur | Accepter / refuser le devis |
| `POST` | `/api/interventions/:id/media` | participant | Photo (dataUrl ou storageUrl) |
| `GET` | `/api/interventions/:id/media` | concerné | Photos de l'intervention |
| `POST` | `/api/interventions/:id/payments` | chauffeur | Initier un paiement |
| `GET` | `/api/interventions/:id/payments` | participant | Historique des paiements |
| `POST` | `/api/payments/webhook` | signature HMAC | Notification de paiement fournisseur |
| `POST` | `/api/payments/:id/confirm` | admin | Confirmer un paiement manuellement |
| `POST` | `/api/ai/diagnose` | authentifié | Diagnostic (IA si configurée, sinon règles) |
| `GET` | `/api/audit` | admin | Journal d'audit |
| `GET` | `/api/metrics` | public* | Métriques Prometheus (*token si `METRICS_TOKEN`) |
| `POST` | `/api/reviews` | chauffeur | Laisser un avis |
| `GET` | `/api/reviews/mechanic/:id` | public | Avis d'un mécanicien |
| `POST` | `/api/messages` | authentifié | Envoyer un message |
| `GET` | `/api/messages/conversations` | authentifié | Conversations |
| `GET` | `/api/messages/:userId` | authentifié | Messages avec un utilisateur |

En-tête requis pour les routes protégées :

```http
Authorization: Bearer <token>
```

Les opérations de création (intervention, devis, décision, paiement) acceptent un en-tête
`Idempotency-Key` : une clé identique rejoue la même réponse sans recréer la ressource.
Le webhook de paiement exige `PAYMENT_WEBHOOK_SECRET` et l'en-tête
`X-Payment-Signature: sha256=<HMAC-SHA256 du corps brut>`.

## Tests

```bash
npm test
node scripts/check.js
```

## Déploiement

- **Render (production temps réel)** : `render.yaml` (build `npm ci`, start `npm start` — qui lance d'abord `prestart` = migrations). Le WebSocket, la présence et les appels exigent ce processus long-lived : c'est la seule cible complète.
- **Vercel** : `vercel.json` + `api/index.js` — API serverless **sans WebSocket** (pas de présence ni d'appels temps réel), à réserver à un usage API-only.
- **GitHub Pages** (branche `gh-pages`) : démo statique en mode démo (`localStorage`), aucune vraie donnée ni backend.

> En production, définir un `JWT_SECRET` fort et configurer `DB_SSL=true` si votre hébergeur PostgreSQL l'exige. Voir `EXPLOITATION.md` (runbook : déploiement, rollback, rotation des secrets, sauvegardes) et `CHECKLIST_DEPLOIEMENT.md`.
Bonjour
