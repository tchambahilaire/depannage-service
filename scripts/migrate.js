// Runner de migrations SQL versionnées (db/migrations/*.sql)
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');

const DB = {
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT || 5432),
  user: process.env.DB_USER || 'app_user',
  password: process.env.DB_PASSWORD || 'depannage123',
  database: process.env.DB_NAME || 'depannage_db',
};

async function migrate() {
  const client = new Client(DB);
  await client.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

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
  } finally {
    await client.end();
  }
}

migrate().catch((err) => {
  console.error('❌ Migration échouée:', err.message);
  process.exit(1);
});
