const db = require('../config/db');
const { DAILY_TICKET_NAME } = require('../services/DailyTicketService');
const { limaToday, isYmd, inRange, FilterError } = require('./ProductivityRepository');

// Histórico de atenciones para descargar en PDF (Tickets > Histórico PDF).
// - scope 'done' (por defecto): resueltos y cerrados, por la fecha en que se cerraron.
// - scope 'all': todos los registrados, por la fecha en que se crearon.
// Los días son días de Lima. Los tickets cerrados sin closed_at usan su fecha de creación.
const MAX_ROWS = 10000;

function parseFilters(query = {}) {
  const from = String(query.from || '');
  const to = query.to ? String(query.to) : limaToday();
  if (!isYmd(from) || !isYmd(to)) throw new FilterError('Elige una fecha inicial válida.');
  if (from > to) throw new FilterError('La fecha inicial no puede ser posterior a la final.');
  return {
    from, to,
    scope: query.scope === 'all' ? 'all' : 'done',
    storeIds: [query.store_id].flat().filter(Boolean).map(String), // una o varias; vacío = todas
    daily: query.daily !== '0' // revisiones diarias (Status diario)
  };
}

function whereClause(f) {
  const done = f.scope === 'done';
  const parts = [inRange(done ? 'COALESCE(t.closed_at, t.created_at)' : 't.created_at')];
  const bindings = [f.from, f.to];
  if (done) parts.push("UPPER(t.status) IN ('RESOLVED', 'CLOSED')");
  if (f.storeIds.length) { parts.push('t.store_id = ANY(?::text[])'); bindings.push(f.storeIds); }
  if (!f.daily) { parts.push('t.name IS DISTINCT FROM ?'); bindings.push(DAILY_TICKET_NAME); }
  return { sql: parts.join(' AND '), bindings };
}

async function count(f) {
  const w = whereClause(f);
  const { rows } = await db.raw(`SELECT COUNT(*)::int AS total FROM tickets t WHERE ${w.sql}`, w.bindings);
  return rows[0].total;
}

async function list(f) {
  const total = await count(f);
  if (total > MAX_ROWS) throw new FilterError(`Son ${total} atenciones y el máximo por PDF es ${MAX_ROWS}. Elige un período más corto o menos tiendas.`);
  const w = whereClause(f);
  const { rows } = await db.raw(`
    SELECT t.serial_number, t.name, t.store_id, s.name AS store_name, UPPER(COALESCE(t.status, 'OPEN')) AS status,
           t.priority, t.task_type, t.created_at, t.closed_at
    FROM tickets t LEFT JOIN stores s ON s.id = t.store_id
    WHERE ${w.sql}
    ORDER BY ${f.scope === 'done' ? 'COALESCE(t.closed_at, t.created_at)' : 't.created_at'}, t.id`, w.bindings);
  return rows;
}

module.exports = { parseFilters, count, list, MAX_ROWS };
