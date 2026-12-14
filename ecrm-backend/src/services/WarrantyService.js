const cron = require('node-cron');
const db = require('../config/db');
const { logActivity } = require('./AuditLogService');

// Garantías con fecha de vencimiento (stores.warranty_end_date).
// El último día de garantía todavía cuenta: la tienda pasa a OUT_OF_WARRANTY al día siguiente (hora de Lima).
// Las tiendas WARRANTY sin fecha no se tocan.

const WARRANTY = 'WARRANTY';
const OUT_OF_WARRANTY = 'OUT_OF_WARRANTY';

const pad = (n) => String(n).padStart(2, '0');

const todayLima = (now = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);

// Postgres devuelve `date` como Date a medianoche LOCAL: se lee con getters locales para no correrse un día.
const toDateText = (value) => {
  if (!value) return null;
  if (value instanceof Date) return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
  return String(value).slice(0, 10);
};

const isValidDate = (text) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const d = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === text;
};

// Devuelve un mensaje de error, o null si todo está bien. `current` es la tienda guardada (null al crear).
// Los cambios parciales (notas, responsable...) no pasan por las reglas de garantía.
function validateWarranty(changes, current = null, today = todayLima()) {
  const planSent = changes.plan_type !== undefined;
  const dateSent = changes.warranty_end_date !== undefined;
  if (!planSent && !dateSent) return null;

  const sent = changes.warranty_end_date;
  if (sent && !(typeof sent === 'string' && isValidDate(sent))) {
    return 'La fecha de vencimiento de la garantía no es válida.';
  }

  const plan = planSent ? changes.plan_type : current?.plan_type;
  if (plan !== WARRANTY) return null;

  const currentDate = toDateText(current?.warranty_end_date);
  const date = dateSent ? (sent || null) : currentDate;
  const wasWarranty = current?.plan_type === WARRANTY;

  if (!date) {
    // Tiendas en garantía anteriores a este campo: se pueden seguir editando sin fecha
    if (wasWarranty && !currentDate) return null;
    return 'Indica la fecha de vencimiento de la garantía.';
  }
  if (date < today && !(wasWarranty && date === currentDate)) {
    return 'La fecha de vencimiento ya pasó. Usa una fecha vigente o elige el plan OUT OF WARRANTY.';
  }
  return null;
}

async function expireWarranties(today = todayLima()) {
  const expired = await db('stores')
    .where({ plan_type: WARRANTY })
    .whereNotNull('warranty_end_date')
    .where('warranty_end_date', '<', today)
    .update({ plan_type: OUT_OF_WARRANTY })
    .returning('*');

  const sistema = { headers: {}, socket: {}, adminUser: { name: 'Sistema', email: 'sistema@enova.agency' } };
  for (const store of expired) {
    await logActivity(sistema, 'GARANTIA_VENCIDA',
      `Tienda ${store.name} (${store.id}) pasó de WARRANTY a OUT_OF_WARRANTY: garantía vencida el ${toDateText(store.warranty_end_date)}`);
  }
  if (expired.length) console.log(`[GARANTIAS] ${expired.length} tienda(s) pasaron a OUT_OF_WARRANTY`);
  return expired;
}

// Arranque: crea la columna si falta, revisa vencidas y programa la revisión diaria
async function start() {
  await db.raw('ALTER TABLE stores ADD COLUMN IF NOT EXISTS warranty_end_date date');
  const revisar = () => expireWarranties().catch((err) => console.error('[GARANTIAS] Error revisando vencimientos:', err.message));
  cron.schedule('5 0 * * *', revisar, { timezone: 'America/Lima' });
  await revisar();
}

module.exports = { start, expireWarranties, validateWarranty, toDateText, todayLima };
