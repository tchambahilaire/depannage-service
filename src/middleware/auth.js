const { verifyToken } = require('../utils/token');
const HttpError = require('../utils/http-error');

/**
 * Authentification Bearer vérifiée en base : le rôle et la version de
 * révocation (`token_version`) viennent de la ligne utilisateur courante,
 * pas seulement du payload. Un token émis avant un reset de mot de passe
 * (qui incrémente token_version) est donc immédiatement invalide.
 * Sans `db` (anciens appels), repli sur la seule signature.
 */
function authenticate(db) {
    return async function authenticateMiddleware(req, res, next) {
        const header = req.headers.authorization || '';
        const [scheme, token] = header.split(' ');

        if (scheme !== 'Bearer' || !token) {
            return next(new HttpError(401, 'Authentification requise.'));
        }

        let payload;
        try {
            payload = verifyToken(token);
        } catch (error) {
            return next(new HttpError(401, 'Session expirée ou token invalide.'));
        }

        if (!db || typeof db.query !== 'function') {
            req.user = { id: payload.sub, role: payload.role, phone: payload.phone, tokenVersion: Number(payload.tv || 0) };
            return next();
        }

        let row;
        try {
            const result = await db.query(
                'SELECT id, role, phone, email, email_verified, token_version FROM users WHERE id = $1 LIMIT 1',
                [payload.sub]
            );
            row = result.rows[0];
        } catch (error) {
            return next(error);
        }

        if (!row) {
            return next(new HttpError(401, 'Session expirée ou token invalide.'));
        }

        const dbVersion = Number(row.token_version || 0);
        const tokenVersion = Number(payload.tv ?? 0);
        if (tokenVersion !== dbVersion) {
            return next(new HttpError(401, 'Session révoquée, reconnectez-vous.'));
        }

        req.user = {
            id: row.id,
            role: row.role,
            phone: row.phone,
            email: row.email || null,
            emailVerified: row.email_verified === true,
            tokenVersion: dbVersion,
        };
        return next();
    };
}

function requireRole(...roles) {
    return (req, res, next) => {
        if (!req.user) return next(new HttpError(401, 'Authentification requise.'));
        if (!roles.includes(req.user.role)) {
            return next(new HttpError(403, 'Accès réservé aux ' + roles.join('/') + '.'));
        }
        return next();
    };
}

module.exports = { authenticate, requireRole };
