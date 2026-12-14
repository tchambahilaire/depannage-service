const env = require('../config/env');

function notFound(req, res) {
    res.status(404).json({ success: false, message: 'Ressource introuvable.' });
}

function errorHandler(error, req, res, next) {
    if (res.headersSent) return next(error);

    let status = error.status || 500;
    let message = error.message || 'Erreur serveur.';

    if (error.code === '23505') {
        status = 409;
        message = 'Cette valeur existe déjà.';
    } else if (error.code === '23503') {
        status = 400;
        message = 'Référence invalide.';
    } else if (error.code === '22P02') {
        status = 400;
        message = 'Identifiant invalide.';
    }

    if (status >= 500) {
        console.error(req.method, req.originalUrl, '-', error);
        if (env.isProduction) message = 'Erreur serveur.';
    }

    const payload = { success: false, message };
    if (error.details) payload.details = error.details;
    res.status(status).json(payload);
}

module.exports = { notFound, errorHandler };
