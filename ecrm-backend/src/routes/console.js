const express = require('express');
const router = express.Router();
const ConsoleCommands = require('../services/ConsoleCommands');

// Montado en /api/console con verificarToken + requireSuperAdmin (index.js). Solo lectura.

// Nombres de los comandos, para completar con Tab
router.get('/', (req, res) => res.json({ success: true, data: ConsoleCommands.names() }));

router.post('/', async (req, res) => {
  try {
    res.json({ success: true, data: await ConsoleCommands.run(req.body?.command) });
  } catch (error) {
    console.error('[TERMINAL] Error en un comando:', error.message);
    res.status(500).json({ success: false, error: 'No se pudo consultar ese dato.' });
  }
});

module.exports = router;
