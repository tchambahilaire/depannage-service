const { Pool } = require('pg');
const env = require('./env');

const ssl = env.db.ssl ? { rejectUnauthorized: false } : false;

const pool = env.db.connectionString
    ? new Pool({ connectionString: env.db.connectionString, ssl, max: 10 })
    : new Pool({
        host: env.db.host,
        port: env.db.port,
        database: env.db.database,
        user: env.db.user,
        password: env.db.password,
        ssl,
        max: 10,
        idleTimeoutMillis: 30_000,
        connectionTimeoutMillis: 10_000,
    });

pool.on('error', (error) => {
    console.error('PostgreSQL pool error:', error.message);
});

module.exports = {
    pool,
    query: (text, params) => pool.query(text, params),
};
