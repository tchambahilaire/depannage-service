process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-key';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { Client } = require('pg');
const { runMigrations } = require('../scripts/migrate');

// Test d'intégration contre un VRAI PostgreSQL vide :
// schéma de base + migrations appliqués dans l'ordre, puis vérifications
// des tables/colonnes ajoutées et de la contrainte d'unicité des avis.
// Sans TEST_DATABASE_URL, le test est ignoré (CI : job db-integration).
test(
    'schéma + migrations s’appliquent sur une base vide et les contraintes tiennent',
    { skip: !process.env.TEST_DATABASE_URL ? 'TEST_DATABASE_URL non défini' : false },
    async () => {
        const client = new Client({ connectionString: process.env.TEST_DATABASE_URL });
        await client.connect();
        try {
            await runMigrations(client);

            const tables = await client.query(
                `SELECT tablename AS t FROM pg_tables
                  WHERE schemaname = 'public'
                    AND tablename IN ('users', 'interventions', 'reviews', 'messages', 'calls',
                                      'push_subscriptions', 'refresh_tokens', 'notifications', 'intervention_media')
                  ORDER BY t`
            );
            assert.deepEqual(
                tables.rows.map((r) => r.t),
                ['calls', 'intervention_media', 'interventions', 'messages', 'notifications',
                    'push_subscriptions', 'refresh_tokens', 'reviews', 'users']
            );

            const columns = await client.query(
                `SELECT column_name AS c FROM information_schema.columns
                  WHERE table_name = 'users' AND column_name = 'token_version'`
            );
            assert.equal(columns.rowCount, 1, 'users.token_version doit exister (migration 002)');

            const suffix = crypto.randomBytes(4).toString('hex');
            const driver = await client.query(
                `INSERT INTO users (phone, password, name, role)
                 VALUES ($1, 'x', 'Driver Test', 'driver') RETURNING id`,
                [`79${suffix}01`]
            );
            const mechanic = await client.query(
                `INSERT INTO users (phone, password, name, role, verified)
                 VALUES ($1, 'x', 'Mech Test', 'mechanic', TRUE) RETURNING id`,
                [`79${suffix}02`]
            );
            const intervention = await client.query(
                `INSERT INTO interventions (driver_id, mechanic_id, panne_type, status, final_price)
                 VALUES ($1, $2, 'pneu', 'completed', 15000) RETURNING id`,
                [driver.rows[0].id, mechanic.rows[0].id]
            );

            await client.query(
                `INSERT INTO reviews (intervention_id, author_id, mechanic_id, rating)
                 VALUES ($1, $2, $3, 5)`,
                [intervention.rows[0].id, driver.rows[0].id, mechanic.rows[0].id]
            );

            await assert.rejects(
                client.query(
                    `INSERT INTO reviews (intervention_id, author_id, mechanic_id, rating)
                     VALUES ($1, $2, $3, 1)`,
                    [intervention.rows[0].id, driver.rows[0].id, mechanic.rows[0].id]
                ),
                (err) => err.code === '23505',
                'un deuxième avis pour la même intervention doit violer l’unicité'
            );

            const media = await client.query(
                `INSERT INTO intervention_media (intervention_id, uploaded_by, kind, data_url)
                 VALUES ($1, $2, 'before', 'data:image/jpeg;base64,/9j/') RETURNING id`,
                [intervention.rows[0].id, driver.rows[0].id]
            );
            assert.ok(media.rows[0].id);
        } finally {
            await client.end();
        }
    }
);
