// Runner de migrations SQL versionnées (db/migrations/*.sql)
// + application idempotente du schéma de base (db/schema.sql).
//
// - Supporte DATABASE_URL (Neon/Render/Vercel) avec SSL, comme l'app.
// - Chaque migration est enregistrée dans schema_migrations (une seule fois).
// - En production (NODE_ENV=production), un échec fait échouer le démarrage
//   (utilisé via `prestart`) ; en développement, on avertit sans bloquer
//   le démarrage local sans base.
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');

function clientConfig() {
  if (process.env.DATABASE_URL) {
    const url = process.env.DATABASE_URL;
    const ssl = process.env.DB_SSL === 'true' || /sslmode=(require|verify-ca|verify-full)/i.test(url)
      ? { rejectUnauthorized: false }
      : false;
    return { connectionString: url, ssl };
  }
  return {
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 5432),
    user: process.env.DB_USER || 'app_user',
    password: process.env.DB_PASSWORD || 'depannage123',
    database: process.env.DB_NAME || 'depannage_db',
    ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false,
  };
}

async function runMigrations(client) {
  await client.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  // Schéma de base idempotent (CREATE TABLE/INDEX IF NOT EXISTS) :
  // indispensable sur une base neuve, sans effet sur une base existante.
  const schemaPath = path.join(__dirname, '..', 'db', 'schema.sql');
  if (fs.existsSync(schemaPath)) {
    await client.query(fs.readFileSync(schemaPath, 'utf8'));
    console.log('✅ schéma de base appliqué (db/schema.sql)');
  }

  const dir = path.join(__dirname, '..', 'db', 'migrations');
  const files = fs.existsSync(dir)
    ? fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()
    : [];

  for (const file of files) {
    const already = await client.query('SELECT 1 FROM schema_migrations WHERE name = $1', [file]);
    if (already.rowCount) {
      console.log(`↷ déjà appliquée: ${file}`);
      continue;
    }
    const sql = fs.readFileSync(path.join(dir, file), 'utf8');
    await client.query('BEGIN');
    try {
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
      await client.query('COMMIT');
      console.log(`✅ migration appliquée: ${file}`);
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    }
  }
  console.log('🎉 Migrations à jour');
}

async function migrate() {
  const client = new Client(clientConfig());
  await client.connect();
  try {
    await runMigrations(client);
  } finally {
    await client.end();
  }
}

if (require.main === module) {
  migrate().catch((err) => {
    console.error('❌ Migration échouée:', err.message);
    const strict = process.env.NODE_ENV === 'production' || process.env.MIGRATE_STRICT === '1';
    if (strict) {
      process.exit(1);
    }
    console.warn('⚠️  NODE_ENV != production : démarrage autorisé sans migrations à jour.');
  });
}

module.exports = { migrate, runMigrations, clientConfig };
