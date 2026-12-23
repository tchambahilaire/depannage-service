const env = require('../config/env');
const { log } = require('../utils/logger');

function notFound(req, res) {
    res.status(404).json({ success: false, message: 'Ressource introuvable.' });
}

function errorHandler(error, req, res, next) {
    if (res.headersSent) return next(error);

    let status = error.status || error.statusCode || 500;
    let message = error.message || 'Erreur serveur.';

    if (error.type === 'entity.too.large' || status === 413) {
        status = 413;
        message = 'Corps de requête trop volumineux.';
    } else if (error.code === '23505') {
        status = 409;
        message = 'Cette valeur existe déjà.';
    } else if (error.code === '23503') {
        status = 400;
        message = 'Référence invalide.';
    } else if (error.code === '22P02') {
        status = 400;
        message = 'Identifiant invalide.';
    } else if (error.type === 'entity.parse.failed') {
        status = 400;
        message = 'JSON invalide.';
    }

    const payload = { success: false, message };
    if (status >= 500) {
        log('error', 'erreur serveur', {
            requestId: req.id || null,
            method: req.method,
            url: req.originalUrl,
            error: error.message,
        });
        if (env.isProduction) payload.message = 'Erreur serveur.';
        if (req.id) payload.requestId = req.id;
    }
    if (error.details) payload.details = error.details;
    res.status(status).json(payload);
}

module.exports = { notFound, errorHandler };
