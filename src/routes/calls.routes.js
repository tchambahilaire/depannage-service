const express = require('express');
const callsController = require('../controllers/calls.controller');
const { authenticate } = require('../middleware/auth');

module.exports = (db) => {
  const router = express.Router();
  router.use(authenticate(db));
  router.get('/', callsController.list(db));
  router.post('/', callsController.create(db));
  router.patch('/:id', callsController.update(db));
  return router;
};
