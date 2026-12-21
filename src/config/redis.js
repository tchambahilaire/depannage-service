const env = require('./env');

let client = null;
let connecting = null;

async function getRedis() {
    if (!env.redisUrl) return null;
    if (client && client.isOpen) return client;
    if (connecting) return connecting;
    connecting = (async () => {
        try {
            const { createClient } = require('redis');
            const c = createClient({ url: env.redisUrl });
            c.on('error', (err) => console.error('[redis]', err.message));
            await c.connect();
            client = c;
            return client;
        } catch (err) {
            console.error('[redis] connexion impossible:', err.message);
            client = null;
            return null;
        } finally {
            connecting = null;
        }
    })();
    return connecting;
}

module.exports = { getRedis };
