// Crée ou met à jour le compte administrateur depuis les variables
// d'environnement (aucun secret dans le code) :
//   ADMIN_EMAIL, ADMIN_PHONE, ADMIN_PASSWORD (obligatoires)
//   ADMIN_NAME (optionnel)
// Usage : ADMIN_EMAIL=... ADMIN_PHONE=... ADMIN_PASSWORD=... node scripts/create-admin.js
// Le mot de passe est haché, token_version est incrémenté et les refresh
// tokens existants sont révoqués (sessions antérieures invalidées).
require('dotenv').config();
const bcrypt = require('bcryptjs');
const { Pool } = require('pg');

function poolConfig() {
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
    database: process.env.DB_NAME || 'depannage_db',
    user: process.env.DB_USER || 'app_user',
    password: process.env.DB_PASSWORD || 'depannage123',
    ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false,
  };
}

const pool = new Pool(poolConfig());

(async () => {
  const email = process.env.ADMIN_EMAIL;
  const phone = process.env.ADMIN_PHONE;
  const password = process.env.ADMIN_PASSWORD;
  const name = process.env.ADMIN_NAME || 'Administrateur';

  const missing = [
    ['ADMIN_EMAIL', email],
    ['ADMIN_PHONE', phone],
    ['ADMIN_PASSWORD', password],
  ].filter(([, v]) => !v).map(([k]) => k);

  if (missing.length) {
    console.error(`❌ Variables manquantes : ${missing.join(', ')}`);
    console.error('   Exemple : ADMIN_EMAIL=admin@exemple.com ADMIN_PHONE=69xxxxxxx ADMIN_PASSWORD=<mot de passe fort> node scripts/create-admin.js');
    process.exit(1);
  }

  try {
    const hash = await bcrypt.hash(password, 10);

    const result = await pool.query(
      `INSERT INTO users (phone, email, password, name, role, verified)
       VALUES ($1, $2, $3, $4, 'admin', TRUE)
       ON CONFLICT (phone) DO UPDATE SET
         email = EXCLUDED.email,
         password = EXCLUDED.password,
         name = EXCLUDED.name,
         role = 'admin',
         verified = TRUE,
         token_version = COALESCE(users.token_version, 0) + 1,
         updated_at = NOW()
       RETURNING id, email, phone, role`,
      [phone, email, hash, name]
    );
    console.log('✅ Admin créé/mis à jour:', result.rows[0]);

    const userId = result.rows[0].id;
    try {
      await pool.query('UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL', [userId]);
      console.log('✅ Sessions existantes révoquées');
    } catch (e) {
      console.warn('⚠️  Révocation des refresh tokens ignorée:', e.message);
    }
  } catch (err) {
    console.error('❌ Erreur:', err.message);
    process.exit(1);
  } finally {
    await pool.end();
  }
})();
