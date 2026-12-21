// Initialise la base PostgreSQL du projet :
//   - crée le rôle applicatif et la base si nécessaire (via un compte admin)
//   - applique db/schema.sql
//   - aligne une éventuelle ancienne table `users` sur le schéma courant
//   - insère quelques comptes de démonstration
//
// Usage : npm run db:init
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const { Client } = require('pg');

// Si DATABASE_URL est définie (ex. Neon, Render, Vercel), on l'utilise
// telle quelle : pas de création de rôle/base (déjà fournis par l'hébergeur).
const DATABASE_URL = process.env.DATABASE_URL || null;
const DB = DATABASE_URL
  ? {
      connectionString: DATABASE_URL,
      ssl: (process.env.DB_SSL === 'true' || /sslmode=require/.test(DATABASE_URL))
        ? { rejectUnauthorized: false }
        : undefined,
    }
  : {
      host: process.env.DB_HOST || 'localhost',
      port: Number(process.env.DB_PORT || 5432),
      user: process.env.DB_USER || 'app_user',
      password: process.env.DB_PASSWORD || 'depannage123',
      database: process.env.DB_NAME || 'depannage_db',
    };

// Connexion administrateur (uniquement pour CREATE ROLE / CREATE DATABASE).
const ADMIN = {
  host: DB.host,
  port: DB.port,
  user: process.env.DB_ADMIN_USER || 'postgres',
  password: process.env.DB_ADMIN_PASSWORD || undefined,
  database: process.env.DB_ADMIN_DATABASE || 'postgres',
};

const quoteIdent = (value) => `"${String(value).replace(/"/g, '""')}"`;
const quoteLiteral = (value) => `'${String(value).replace(/'/g, "''")}'`;

async function ensureRoleAndDatabase() {
  let admin;
  try {
    admin = new Client(ADMIN);
    await admin.connect();
  } catch (err) {
    console.warn(`⚠️  Connexion admin impossible (${err.message}).`);
    console.warn('   On suppose que le rôle et la base existent déjà.');
    return;
  }

  try {
    const role = await admin.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [DB.user]);
    if (!role.rowCount) {
      await admin.query(
        `CREATE ROLE ${quoteIdent(DB.user)} LOGIN PASSWORD ${quoteLiteral(DB.password)}`
      );
      console.log(`✅ Rôle "${DB.user}" créé`);
    }

    const db = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [DB.database]);
    if (!db.rowCount) {
      await admin.query(
        `CREATE DATABASE ${quoteIdent(DB.database)} OWNER ${quoteIdent(DB.user)}`
      );
      console.log(`✅ Base "${DB.database}" créée`);
    }
  } finally {
    await admin.end();
  }
}

async function applySchema() {
  const client = new Client(DB);
  await client.connect();

  try {
    const schema = fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8');
    await client.query(schema);
    console.log('✅ db/schema.sql appliqué');

    // Aligne une ancienne table users créée avant l'ajout de ces colonnes.
    await client.query(`
      ALTER TABLE users
        ADD COLUMN IF NOT EXISTS email VARCHAR(255) UNIQUE,
        ADD COLUMN IF NOT EXISTS cni_number VARCHAR(40),
        ADD COLUMN IF NOT EXISTS profile_photo TEXT,
        ADD COLUMN IF NOT EXISTS cni_photo TEXT,
        ADD COLUMN IF NOT EXISTS neighborhood VARCHAR(120),
        ADD COLUMN IF NOT EXISTS verified BOOLEAN NOT NULL DEFAULT FALSE,
        ADD COLUMN IF NOT EXISTS latitude DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS longitude DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS last_location_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS total_jobs INTEGER NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS total_money INTEGER NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS reset_token_hash TEXT,
        ADD COLUMN IF NOT EXISTS reset_token_expires_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT FALSE,
        ADD COLUMN IF NOT EXISTS email_verification_token_hash TEXT,
        ADD COLUMN IF NOT EXISTS email_verification_expires_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    `);
    await client.query('ALTER TABLE interventions ADD COLUMN IF NOT EXISTS final_price INTEGER');

    console.log('✅ Table "users" alignée sur le schéma');
  } finally {
    await client.end();
  }
}

async function seedDemoData() {
  const client = new Client(DB);
  await client.connect();

  try {
    const passwordHash = await bcrypt.hash('1234', 10);
    const users = [
      ['771234567', '1234', 'Chauffeur Démo', 'driver', null, 0, 'Mvog-Mbi', true, 5.0, 0, 0, null, null],
      ['770000000', '1234', 'Mécanicien Démo', 'mechanic', 'Garage Démo', 5000, 'Centre-ville', true, 5.0, 0, 0, 3.8680, 11.5211],
      ['772222222', '1234', 'Admin Démo', 'admin', null, 0, 'Yaoundé', true, 5.0, 0, 0, null, null],
      ['690000001', '123456', 'Mécanicien Pro', 'mechanic', 'Garage Central', 5000, 'Centre-ville', true, 4.9, 12, 150000, 3.8667, 11.5167],
      ['690000002', '123456', 'Express Dépannage', 'mechanic', 'Auto Secours', 7000, 'Bastos', true, 4.8, 8, 96000, 3.8950, 11.5120],
      ['690000003', '123456', 'Expert Auto', 'mechanic', 'Méca Plus', 10000, 'Biyem-Assi', true, 5.0, 20, 320000, 3.8350, 11.4850],
      ['690000004', '123456', 'Mécanicien en attente', 'mechanic', 'Garage Nouveau', 6000, 'Ekounou', false, 5.0, 0, 0, 3.8480, 11.5400],
      ['690000010', '123456', 'Chauffeur Test', 'driver', null, 0, 'Mvog-Mbi', true, 5.0, 0, 0, null, null],
    ];

    for (const [phone, password, name, role, workshopName, basePrice, neighborhood, verified, rating, totalJobs, totalMoney, latitude, longitude] of users) {
      await client.query(
        `INSERT INTO users
            (phone, password, name, role, workshop_name, base_price, neighborhood, verified, rating, total_jobs, total_money, latitude, longitude)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
         ON CONFLICT (phone) DO UPDATE SET
            password = EXCLUDED.password,
            name = EXCLUDED.name,
            role = EXCLUDED.role,
            workshop_name = EXCLUDED.workshop_name,
            base_price = EXCLUDED.base_price,
            neighborhood = EXCLUDED.neighborhood,
            verified = EXCLUDED.verified,
            rating = EXCLUDED.rating,
            total_jobs = EXCLUDED.total_jobs,
            total_money = EXCLUDED.total_money,
            latitude = EXCLUDED.latitude,
            longitude = EXCLUDED.longitude,
            updated_at = NOW()`,
        [phone, passwordHash, name, role, workshopName, basePrice, neighborhood, verified, rating, totalJobs, totalMoney, latitude, longitude]
      );
    }
    await client.query(`UPDATE users SET email_verified = TRUE WHERE phone IN ('771234567','770000000','772222222','690000001','690000002','690000003','690000004','690000010')`);
    console.log('✅ Comptes de démonstration prêts (mot de passe : 1234)');
    console.log('   Chauffeur    : 771234567');
    console.log('   Mécaniciens  : 770000000, 690000001, 690000002, 690000003');
    console.log('   En attente   : 690000004 (à valider depuis l’admin)');
    console.log('   Administrateur : 772222222');
  } finally {
    await client.end();
  }
}

(async () => {
  if (DATABASE_URL) {
    console.log('ℹ️  DATABASE_URL détectée : création rôle/base ignorée (hébergeur externe).');
  } else {
    await ensureRoleAndDatabase();
  }
  await applySchema();
  // Jamais de comptes démo en production (mots de passe publics) sauf
  // opt-in explicite SEED_DEMO=1. En développement, SEED_DEMO=0 désactive.
  const shouldSeed = process.env.SEED_DEMO === '1'
    || (process.env.NODE_ENV !== 'production' && process.env.SEED_DEMO !== '0');
  if (shouldSeed) {
    await seedDemoData();
  } else {
    console.log('ℹ️  Seed démo ignoré (production ou SEED_DEMO=0). Pour le forcer : SEED_DEMO=1 npm run db:init');
  }
  console.log('🎉 Base de données initialisée');
})().catch((err) => {
  console.error('❌ Échec de l\'initialisation :', err.message);
  process.exit(1);
});
