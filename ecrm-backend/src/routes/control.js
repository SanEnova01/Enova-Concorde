const express = require('express');
const router = express.Router();
const SettingsService = require('../services/SettingsService');
const { requireSuperAdmin } = require('../middleware/auth');

// Panel de Control: botones del super admin que cambian cómo ve el CRM el resto del equipo.
// Montado en /api/control con verificarToken + requireStaff (index.js).

const limaToday = () => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit'
}).format(new Date());

// El Día de Mantenimiento vale solo para la fecha guardada: al pasar la medianoche de Lima se apaga solo
async function maintenanceStatus() {
  const entry = await SettingsService.getEntry('maintenance_day');
  const active = entry.value !== '' && entry.value === limaToday();
  return { active, date: active ? entry.value : null, updated_by: active ? entry.updated_by : null };
}

// Lo leen admin y super admin (Inicio lo consulta junto con los tickets)
router.get('/status', async (req, res) => {
  try {
    res.json({ success: true, data: { maintenance: await maintenanceStatus() } });
  } catch (error) {
    console.error('[Control] Error leyendo el estado:', error.message);
    res.status(500).json({ success: false, error: 'No se pudo leer el Panel de Control.' });
  }
});

router.put('/maintenance', requireSuperAdmin, async (req, res) => {
  const active = req.body?.active;
  if (typeof active !== 'boolean') {
    return res.status(400).json({ success: false, error: 'Indica active: true o false.' });
  }
  try {
    await SettingsService.set('maintenance_day', active ? limaToday() : '', req.adminUser?.email);
    req.logActivity?.('PANEL_CONTROL', `Día de Mantenimiento ${active ? 'activado' : 'desactivado'}`);
    res.json({ success: true, data: { maintenance: await maintenanceStatus() } });
  } catch (error) {
    console.error('[Control] Error guardando el Día de Mantenimiento:', error.message);
    res.status(500).json({ success: false, error: 'No se pudo guardar el cambio.' });
  }
});

module.exports = router;
module.exports.limaToday = limaToday;
