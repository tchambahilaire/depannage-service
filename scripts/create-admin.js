require('dotenv').config();
const bcrypt = require('bcryptjs');
const { Pool } = require('pg');

const pool = new Pool({
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT || 5432),
  database: process.env.DB_NAME || 'depannage_db',
  user: process.env.DB_USER || 'app_user',
  password: process.env.DB_PASSWORD || 'depannage123',
  ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false,
});

(async () => {
  try {
    const email = 'tchamba.673949481.hilaire@gmail.com';
    const phone = '673949481';
    const name = 'tchamba hilaire';
    const password = 'Edenhilaire123@';
    const hash = await bcrypt.hash(password, 10);

    const result = await pool.query(
      `INSERT INTO users (phone, email, password, name, role, verified)
       VALUES ($1, $2, $3, $4, 'admin', true)
       ON CONFLICT (phone) DO UPDATE SET
         email = EXCLUDED.email,
         password = EXCLUDED.password,
         name = EXCLUDED.name,
         role = 'admin',
         verified = true,
         updated_at = NOW()
       RETURNING id, email, phone, role`,
      [phone, email, hash, name]
    );
    console.log('✅ Admin créé/mis à jour:', result.rows[0]);
  } catch (err) {
    console.error('❌ Erreur:', err.message);
    process.exit(1);
  } finally {
    await pool.end();
  }
})();
