const express = require('express');
const router = express.Router();
const SettingsService = require('../services/SettingsService');
const { requireSuperAdmin } = require('../middleware/auth');

// Panel de Control: botones del super admin que cambian cómo ve el CRM el resto del equipo.
// Montado en /api/control con verificarToken + requireStaff (index.js).

const MAX_DAYS = 31; // tope para la fecha límite del Día de Mantenimiento
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const limaToday = () => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit'
}).format(new Date());

const addDays = (iso, days) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

// maintenance_day guarda la fecha límite (inclusive, hora de Lima).
// Está activo hasta esa fecha; al pasar la medianoche del último día se apaga solo.
async function maintenanceStatus() {
  const entry = await SettingsService.getEntry('maintenance_day');
  const active = entry.value !== '' && entry.value >= limaToday();
  return { active, until: active ? entry.value : null, updated_by: active ? entry.updated_by : null };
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

// Body: { active: true, until: 'AAAA-MM-DD' } para prender (sin until = solo hoy) o { active: false }
router.put('/maintenance', requireSuperAdmin, async (req, res) => {
  const { active } = req.body || {};
  if (typeof active !== 'boolean') {
    return res.status(400).json({ success: false, error: 'Indica active: true o false.' });
  }
  const today = limaToday();
  const until = active ? (req.body.until || today) : '';
  if (active) {
    if (typeof until !== 'string' || !DATE_RE.test(until)) {
      return res.status(400).json({ success: false, error: 'La fecha límite debe tener el formato AAAA-MM-DD.' });
    }
    if (until < today) {
      return res.status(400).json({ success: false, error: 'La fecha límite no puede ser anterior a hoy.' });
    }
    if (until > addDays(today, MAX_DAYS)) {
      return res.status(400).json({ success: false, error: `La fecha límite puede ser como máximo ${MAX_DAYS} días desde hoy.` });
    }
  }
  try {
    await SettingsService.set('maintenance_day', until, req.adminUser?.email);
    req.logActivity?.('PANEL_CONTROL', active
      ? `Día de Mantenimiento activado hasta ${until}`
      : 'Día de Mantenimiento desactivado');
    res.json({ success: true, data: { maintenance: await maintenanceStatus() } });
  } catch (error) {
    console.error('[Control] Error guardando el Día de Mantenimiento:', error.message);
    res.status(500).json({ success: false, error: 'No se pudo guardar el cambio.' });
  }
});

module.exports = router;
module.exports.limaToday = limaToday;
module.exports.addDays = addDays;
module.exports.MAX_DAYS = MAX_DAYS;
