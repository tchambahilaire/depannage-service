# Dépannage Service

Plateforme d'assistance routière : les chauffeurs signalent une panne, les mécaniciens vérifiés reçoivent la demande, puis l'intervention est suivie et payée dans l'application.

## Ce qui a été refondu

- **Frontend professionnel** : interface découpée (`public/index.html`, `public/css/styles.css`, `public/js/app.js`) avec design system, layout responsive, mode sombre, écrans d'authentification, tableaux de bord chauffeur/mécanicien/admin, suivi GPS, factures, notifications, catalogue, etc.
- **Temps réel & GPS** : position réelle du chauffeur lors d'une demande, partage automatique de la position des mécaniciens, carte Leaflet et actualisation automatique des demandes (12 s) avec notifications.
- **Validation des mécaniciens** : les nouveaux mécaniciens doivent être validés par un administrateur avant d'apparaître auprès des chauffeurs et d'accepter des interventions.
- **Backend propre** : API Express structurée (`src/config`, `controllers`, `routes`, `middleware`, `utils`) avec validation des entrées, JWT, mots de passe hachés (bcrypt), limitation de débit sur l'auth, en-têtes de sécurité, gestion d'erreurs centralisée.
- **Base de données** : schéma PostgreSQL (`db/schema.sql`) pour utilisateurs, interventions, avis et messages + script d'initialisation.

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

Avec une instance PostgreSQL disponible :

```bash
npm run db:init
```

Sans PostgreSQL système (installation portable) :

```bash
npm run db:install
npm run db:start
npm run db:init
# npm run db:stop   # pour arrêter
```

## Démarrage

```bash
npm run dev     # développement (nodemon)
npm start       # production
```

- Application : http://localhost:5000
- Santé API : http://localhost:5000/api/health

## Comptes de démonstration

### Interface (mode démo localStorage)

Les boutons de démonstration sur l'écran de connexion ouvrent des comptes locaux préchargés :

| Rôle | Téléphone | Mot de passe |
| --- | --- | --- |
| Chauffeur | `771234567` | `1234` |
| Mécanicien | `770000000` | `1234` |
| Admin | `772222222` | `1234` |

### API / base de données (après `npm run db:init`)

| Rôle | Email | Téléphone | Mot de passe |
| --- | --- | --- | --- |
| Chauffeur | `chauffeur@demo.sn` | `771234567` | `1234` |
| Mécanicien | `mecanicien@demo.sn` | `770000000` | `1234` |
| Admin | `admin@demo.sn` | `772222222` | `1234` |
| Mécanicien en attente | — | `690000004` | `123456` |

> Le bouton **Admin** de l'interface démo permet de tester la validation des mécaniciens. En base, le compte `690000004` démarre non validé : connectez-vous en admin pour le valider.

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
| `POST` | `/api/interventions/:id/accept` | mécanicien | Accepter une intervention |
| `PATCH` | `/api/interventions/:id/status` | concerné | Mettre à jour le statut |
| `POST` | `/api/reviews` | chauffeur | Laisser un avis |
| `GET` | `/api/reviews/mechanic/:id` | public | Avis d'un mécanicien |
| `POST` | `/api/messages` | authentifié | Envoyer un message |
| `GET` | `/api/messages/conversations` | authentifié | Conversations |
| `GET` | `/api/messages/:userId` | authentifié | Messages avec un utilisateur |

En-tête requis pour les routes protégées :

```http
Authorization: Bearer <token>
```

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
