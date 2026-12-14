const express = require('express');
const { authenticate, requireRole } = require('../middleware/auth');
const userController = require('../controllers/users.controller');

module.exports = (db) => {
    const router = express.Router();

    // Profil de l'utilisateur connecté
    router.get('/me', authenticate, userController.me(db));

    // Récupérer son propre profil complet (tous les champs)
    router.patch('/me', authenticate, userController.updateMe(db));
    router.patch('/me/password', authenticate, userController.changePassword(db));
    router.delete('/me', authenticate, userController.deleteMe(db));
    router.patch('/me/availability', authenticate, requireRole('mechanic'), userController.updateAvailability(db));
    router.patch('/me/location', authenticate, userController.updateLocation(db));

    // Liste des mécaniciens (publique). Doit rester avant /:id.
    router.get('/mechanics', userController.listMechanics(db));

    // Validation d'un mécanicien par l'administration
    router.patch('/:id/verification', authenticate, requireRole('admin'), userController.setVerification(db));

    // Liste admin avec pagination et filtre
    router.get('/', authenticate, requireRole('admin'), userController.listUsers(db));

    // Fiche contact limitée (pour appel/message)
    router.get('/:id/contact', authenticate, userController.getContact(db));

    // Récupérer un profil par ID (admin ou soi-même)
    router.get('/:id', authenticate, userController.getUserById(db));

    return router;
};