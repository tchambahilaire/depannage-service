const { newId } = require('./serializers');
const { log } = require('./logger');

/**
 * Crée une notification in-app persistée (visible au retour de l'utilisateur,
 * contrairement au push temps réel). Best-effort : un échec ne doit jamais
 * bloquer l'action métier qui l'a déclenchée.
 */
async function notifyUser(db, userId, { type, title, body = '', interventionId = null } = {}) {
    if (!db || !userId || !title) return false;
    try {
        await db.query(
            `INSERT INTO notifications (id, user_id, type, title, body, intervention_id)
             VALUES ($1, $2, $3, $4, $5, $6)`,
            [newId(), userId, type || 'info', String(title).slice(0, 200), String(body || '').slice(0, 500), interventionId]
        );
        return true;
    } catch (error) {
        log('warn', 'notification non créée', { userId, type, error: error.message });
        return false;
    }
}

module.exports = { notifyUser };
