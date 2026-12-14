const { verifyToken } = require('../utils/token');
const HttpError = require('../utils/http-error');

function authenticate(req, res, next) {
    const header = req.headers.authorization || '';
    const [scheme, token] = header.split(' ');

    if (scheme !== 'Bearer' || !token) {
        return next(new HttpError(401, 'Authentification requise.'));
    }

    try {
        const payload = verifyToken(token);
        req.user = {
            id: payload.sub,
            role: payload.role,
            phone: payload.phone,
        };
        return next();
    } catch (error) {
        return next(new HttpError(401, 'Session expirée ou token invalide.'));
    }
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
