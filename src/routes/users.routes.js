const express = require('express');
const { authenticate, requireRole } = require('../middleware/auth');
const userController = require('../controllers/users.controller');

module.exports = (db) => {
    const router = express.Router();

    // Profil de l'utilisateur connecté
    router.get('/me', authenticate(db), userController.me(db));
    router.get('/me/export', authenticate(db), userController.exportMe(db));

    // Récupérer son propre profil complet (tous les champs)
    router.patch('/me', authenticate(db), userController.updateMe(db));
    router.patch('/me/password', authenticate(db), userController.changePassword(db));
    router.delete('/me', authenticate(db), userController.deleteMe(db));
    router.patch('/me/availability', authenticate(db), requireRole('mechanic'), userController.updateAvailability(db));
    router.patch('/me/location', authenticate(db), userController.updateLocation(db));

    // Liste des mécaniciens (authentifiée : téléphones/GPS non exposés publiquement).
    router.get('/mechanics', authenticate(db), userController.listMechanics(db));

    // Validation d'un mécanicien par l'administration
    router.patch('/:id/verification', authenticate(db), requireRole('admin'), userController.setVerification(db));

    // Liste admin avec pagination et filtre
    router.get('/', authenticate(db), requireRole('admin'), userController.listUsers(db));

    // Fiche contact limitée (pour appel/message)
    router.get('/:id/contact', authenticate(db), userController.getContact(db));

    // Récupérer un profil par ID (admin ou soi-même)
    router.get('/:id', authenticate(db), userController.getUserById(db));

    return router;
};