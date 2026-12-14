/**
 * Enveloppe un handler Express pour propager automatiquement les erreurs
 * rejetées vers le middleware d'erreur centralisé.
 */
module.exports = (handler) => (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
};
