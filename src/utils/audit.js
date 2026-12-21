const { newId } = require('./serializers');
const { log } = require('./logger');

async function audit(db, { actorId = null, action, entityType, entityId = null, metadata = null } = {}) {
    if (!db || !action || !entityType) return false;
    try {
        await db.query(
            `INSERT INTO audit_logs (id, actor_id, action, entity_type, entity_id, metadata)
             VALUES ($1, $2, $3, $4, $5, $6)`,
            [newId(), actorId, action, entityType, entityId, metadata ? JSON.stringify(metadata) : null]
        );
        return true;
    } catch (error) {
        log('warn', 'audit non enregistré', { action, entityType, entityId, error: error.message });
        return false;
    }
}

module.exports = { audit };
