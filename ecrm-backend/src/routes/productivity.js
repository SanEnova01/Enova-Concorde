const express = require('express');
const router = express.Router();
const ProductivityRepository = require('../repositories/ProductivityRepository');
const ProductivityCompare = require('../repositories/ProductivityCompareRepository');

// Productividad del equipo (solo staff: se monta con verificarToken + requireStaff en index.js)
// GET /api/productivity?from=YYYY-MM-DD&to=YYYY-MM-DD&assignee=Nombre
router.get('/', async (req, res) => {
  try {
    const data = await ProductivityRepository.getReport(req.query);
    res.json({ success: true, data });
  } catch (error) {
    if (error instanceof ProductivityRepository.FilterError) {
      return res.status(400).json({ success: false, error: error.message });
    }
    console.error('Error en productividad:', error);
    res.status(500).json({ success: false, error: 'No se pudo calcular la productividad.' });
  }
});

// GET /api/productivity/compare?type=month|semester|year&a=2026-11&b=2026-10&a_la_fecha=1&assignee=&exclude_team=1
// Compara dos períodos (por defecto el actual contra el anterior)
router.get('/compare', async (req, res) => {
  try {
    const data = await ProductivityCompare.compare(req.query);
    res.json({ success: true, data });
  } catch (error) {
    if (error instanceof ProductivityRepository.FilterError) {
      return res.status(400).json({ success: false, error: error.message });
    }
    console.error('Error en comparador de productividad:', error);
    res.status(500).json({ success: false, error: 'No se pudo comparar los períodos.' });
  }
});

module.exports = router;
