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
        ADD COLUMN IF NOT EXISTS failed_login_attempts INTEGER NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS locked_until TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS terms_accepted_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS privacy_accepted_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS verification_note TEXT,
        ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    `);
    await client.query('ALTER TABLE interventions ADD COLUMN IF NOT EXISTS final_price INTEGER');
    await client.query('ALTER TABLE interventions ADD COLUMN IF NOT EXISTS cancel_reason TEXT');
    await client.query('ALTER TABLE interventions ADD COLUMN IF NOT EXISTS cancelled_by UUID REFERENCES users(id) ON DELETE SET NULL');

    console.log('✅ Table "users" alignée sur le schéma');
  } finally {
    await client.end();
  }
}

// Aucun compte de démonstration n'est créé automatiquement.
async function seedDemoData() {
}

async function bootstrapAdmin() {
  const phone = (process.env.ADMIN_PHONE || '').replace(/\D/g, '');
  const password = process.env.ADMIN_PASSWORD || '';
  const name = process.env.ADMIN_NAME || 'Administrateur';
  const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase() || null;
  if (!phone || !password) return false;
  if (password.length < 8) {
    console.warn('⚠️  ADMIN_PASSWORD ignoré (8 caractères minimum).');
    return false;
  }

  const client = new Client(DB);
  await client.connect();
  try {
    const passwordHash = await bcrypt.hash(password, 10);
    const existing = await client.query('SELECT id FROM users WHERE phone = $1 LIMIT 1', [phone]);
    if (existing.rowCount) {
      await client.query(
        `UPDATE users SET password = $1, name = $2, role = 'admin', verified = TRUE, email_verified = TRUE, email = COALESCE($3, email), updated_at = NOW() WHERE phone = $4`,
        [passwordHash, name, email, phone]
      );
      console.log(`✅ Compte admin mis à jour (${phone})`);
    } else {
      await client.query(
        `INSERT INTO users (phone, password, name, role, verified, email, email_verified)
         VALUES ($1, $2, $3, 'admin', TRUE, $4, TRUE)`,
        [phone, passwordHash, name, email]
      );
      console.log(`✅ Compte admin créé (${phone})`);
    }
    return true;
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

  const adminCreated = await bootstrapAdmin().catch((err) => {
    console.warn('⚠️  Bootstrap admin ignoré :', err.message);
    return false;
  });

  console.log('ℹ️  Aucun compte fictif créé (mode réel).');
  if (!adminCreated) {
    console.log('ℹ️  Pour créer un admin : définissez ADMIN_PHONE, ADMIN_PASSWORD (et optionnellement ADMIN_NAME, ADMIN_EMAIL) puis relancez npm run db:init.');
  }
  console.log('🎉 Base de données initialisée');
})().catch((err) => {
  console.error('❌ Échec de l\'initialisation :', err.message);
  process.exit(1);
});
