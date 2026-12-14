const express = require('express');
const reviewsController = require('../controllers/reviews.controller');
const { authenticate } = require('../middleware/auth');

module.exports = (db) => {
    const router = express.Router();

    router.get('/', reviewsController.list(db));
    router.post('/', authenticate(db), reviewsController.create(db));

    return router;
};
