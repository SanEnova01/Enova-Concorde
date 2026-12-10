const db = require('../config/db');

// Productividad del equipo (Concorde Tools). Todo se calcula en Postgres.
// - Fechas: los días del filtro son días de Lima; los timestamptz se comparan contra
//   el inicio/fin de ese día en America/Lima.
// - assigned_to es una lista separada por comas: un ticket cuenta para cada responsable.
// - Los tickets diarios "Revisión técnica Status diario" SÍ cuentan: cada uno implica una revisión manual.

const TZ = 'America/Lima';
const UNASSIGNED_LABEL = 'Sin asignar';
const MAX_RANGE_DAYS = 366;
const DEFAULT_RANGE_DAYS = 30;
const DONE = "('RESOLVED', 'CLOSED')";
const STATUS = "UPPER(COALESCE(t.status, 'OPEN'))";

const limaToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
const addDays = (ymd, n) => {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const isYmd = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`))
  && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;

class FilterError extends Error {}

// Valida y completa los filtros de la query (?from=YYYY-MM-DD&to=YYYY-MM-DD&assignee=Nombre&exclude_team=1)
// exclude_team: deja fuera los tickets sin responsable ("Enova Team" en pantalla, los automáticos del bot)
function parseFilters(query = {}) {
  const to = query.to ? String(query.to) : limaToday();
  const from = query.from ? String(query.from) : addDays(to, -(DEFAULT_RANGE_DAYS - 1));
  if (!isYmd(from) || !isYmd(to)) throw new FilterError('Fechas inválidas: usa el formato YYYY-MM-DD.');
  if (from > to) throw new FilterError('La fecha inicial no puede ser posterior a la final.');
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1;
  if (days > MAX_RANGE_DAYS) throw new FilterError(`El rango máximo es de ${MAX_RANGE_DAYS} días.`);
  const assignee = String(query.assignee || '').trim().slice(0, 120) || null;
  const excludeTeam = ['1', 'true', 'si', 'sí'].includes(String(query.exclude_team || '').trim().toLowerCase());
  return { from, to, days, assignee, excludeTeam };
}

// "col está dentro de [from, to] en días de Lima"
const inRange = (col) => `${col} >= ((?::date)::timestamp AT TIME ZONE '${TZ}') AND ${col} < (((?::date) + 1)::timestamp AT TIME ZONE '${TZ}')`;
const rangeBindings = (f) => [f.from, f.to];

// Responsables de un ticket (sin vacíos ni repetidos)
const NAMES_OF = (alias) => `SELECT DISTINCT btrim(x) AS nombre FROM unnest(string_to_array(${alias}.assigned_to, ',')) x WHERE btrim(x) <> ''`;

// Filtro por responsable (y exclusión de los tickets sin responsable) sobre la tabla tickets (alias t)
function assigneeClause(f) {
  const team = f.excludeTeam ? ` AND EXISTS (${NAMES_OF('t')})` : '';
  if (!f.assignee) return { sql: team, bindings: [] };
  if (f.assignee.toLowerCase() === UNASSIGNED_LABEL.toLowerCase()) {
    return { sql: ` AND NOT EXISTS (${NAMES_OF('t')})${team}`, bindings: [] };
  }
  return { sql: ` AND EXISTS (SELECT 1 FROM (${NAMES_OF('t')}) n WHERE lower(n.nombre) = lower(?))${team}`, bindings: [f.assignee] };
}

// Tickets con un renglón por responsable (filtrados por responsable si aplica)
function ticketsByPerson(f) {
  const a = assigneeClause(f);
  const personFilter = f.assignee
    ? ` WHERE lower(responsable) = lower(?)`
    : '';
  return {
    sql: `
      SELECT * FROM (
        SELECT t.id, t.store_id, ${STATUS} AS status, UPPER(COALESCE(t.priority, 'MEDIUM')) AS priority,
               t.created_at, t.in_progress_at, t.closed_at, COALESCE(n.nombre, '${UNASSIGNED_LABEL}') AS responsable
        FROM tickets t
        LEFT JOIN LATERAL (${NAMES_OF('t')}) n ON true
        WHERE true${a.sql}
      ) tp${personFilter}`,
    bindings: [...a.bindings, ...(f.assignee ? [f.assignee] : [])]
  };
}

// Tiempo de resolución = horas hábiles desde que el ticket pasa a IN_PROGRESS (in_progress_at) hasta
// closed_at. OPEN solo significa creado. Los resueltos que nunca pasaron por En progreso no tienen
// tiempo medible: cuentan como resueltos y se reportan como sin_inicio.
// Horario laboral: lunes a viernes de 9:00 a 19:00 en hora de Lima (no descuenta feriados).
// Horas hábiles entre dos timestamptz: por cada día laboral se suma el tramo que cae dentro
// de 9:00-19:00. Lima no tiene horario de verano, así que cada día dura igual.
const WORK_START = '09:00';
const WORK_END = '19:00';
const WORK_HOURS_PER_DAY = 10;
// Tickets que pasan de 3 días hábiles (30 h) no entran al promedio ni a la mediana de resolución:
// son desarrollos cotizados, reabiertos, etc. Se siguen contando como resueltos y se reportan aparte.
const LONG_TICKET_DAYS = 3;
const LONG_TICKET_HOURS = LONG_TICKET_DAYS * WORK_HOURS_PER_DAY;
const businessHours = (start, end) => `(
  SELECT COALESCE(SUM(GREATEST(0, EXTRACT(EPOCH FROM (
    LEAST((${end}) AT TIME ZONE '${TZ}', g.d::date + time '${WORK_END}')
    - GREATEST((${start}) AT TIME ZONE '${TZ}', g.d::date + time '${WORK_START}')
  )))), 0) / 3600
  FROM generate_series(((${start}) AT TIME ZONE '${TZ}')::date, ((${end}) AT TIME ZONE '${TZ}')::date, interval '1 day') AS g(d)
  WHERE EXTRACT(ISODOW FROM g.d) < 6
)`;

const rowsOf = (r) => (r && Array.isArray(r.rows) ? r.rows : []);
const num = (v) => (v === null || v === undefined ? null : Number(v));
const round1 = (v) => (v === null || v === undefined ? null : Math.round(Number(v) * 10) / 10);

// 1) Resueltos/cerrados en el período y tiempo de resolución, por responsable
async function getResolved(f) {
  const tp = ticketsByPerson(f);
  const r = await db.raw(`
    SELECT responsable,
           COUNT(*)::int AS resueltos,
           SUM(CASE WHEN status = 'CLOSED' THEN 1 ELSE 0 END)::int AS cerrados,
           AVG(horas) FILTER (WHERE horas <= ${LONG_TICKET_HOURS}) AS horas_promedio,
           percentile_cont(0.5) WITHIN GROUP (ORDER BY horas) FILTER (WHERE horas <= ${LONG_TICKET_HOURS}) AS horas_mediana,
           COUNT(*) FILTER (WHERE horas > ${LONG_TICKET_HOURS})::int AS largos,
           COUNT(*) FILTER (WHERE horas IS NULL)::int AS sin_inicio
    FROM (
      SELECT tp.responsable, tp.status,
             CASE WHEN tp.in_progress_at IS NOT NULL THEN ${businessHours('tp.in_progress_at', 'tp.closed_at')} END AS horas
      FROM (${tp.sql}) tp
      WHERE tp.status IN ${DONE} AND tp.closed_at IS NOT NULL AND ${inRange('tp.closed_at')}
    ) r
    GROUP BY responsable
    ORDER BY resueltos DESC, responsable`, [...tp.bindings, ...rangeBindings(f)]);
  return rowsOf(r).map((x) => ({
    responsable: x.responsable,
    resueltos: num(x.resueltos),
    cerrados: num(x.cerrados),
    horas_promedio: round1(x.horas_promedio),
    horas_mediana: round1(x.horas_mediana),
    largos: num(x.largos) || 0,
    sin_inicio: num(x.sin_inicio) || 0
  }));
}

// 2) Carga actual (no depende del rango de fechas): pendientes por responsable
async function getWorkload(f) {
  const tp = ticketsByPerson(f);
  const r = await db.raw(`
    SELECT responsable,
           COUNT(*)::int AS pendientes,
           SUM(CASE WHEN status = 'IN_PROGRESS' THEN 1 ELSE 0 END)::int AS en_progreso,
           SUM(CASE WHEN priority IN ('HIGH', 'CRITICAL') THEN 1 ELSE 0 END)::int AS alta_prioridad,
           MIN(created_at) AS mas_antiguo,
           FLOOR(EXTRACT(EPOCH FROM (now() - MIN(created_at))) / 86400)::int AS dias_mas_antiguo
    FROM (${tp.sql}) tp
    WHERE status NOT IN ${DONE}
    GROUP BY responsable
    ORDER BY pendientes DESC, responsable`, tp.bindings);
  return rowsOf(r).map((x) => ({
    responsable: x.responsable,
    pendientes: num(x.pendientes),
    en_progreso: num(x.en_progreso),
    alta_prioridad: num(x.alta_prioridad),
    mas_antiguo: x.mas_antiguo,
    dias_mas_antiguo: num(x.dias_mas_antiguo)
  }));
}

// 3) Por tienda: creados y cerrados en el período, activos hoy (un ticket cuenta una sola vez)
async function getStores(f) {
  const a = assigneeClause(f);
  const r = await db.raw(`
    SELECT t.store_id,
           SUM(CASE WHEN ${inRange('t.created_at')} THEN 1 ELSE 0 END)::int AS creados,
           SUM(CASE WHEN ${STATUS} IN ${DONE} AND t.closed_at IS NOT NULL AND ${inRange('t.closed_at')} THEN 1 ELSE 0 END)::int AS cerrados,
           SUM(CASE WHEN ${STATUS} NOT IN ${DONE} THEN 1 ELSE 0 END)::int AS activos
    FROM tickets t
    WHERE t.store_id IS NOT NULL${a.sql}
    GROUP BY t.store_id
    HAVING SUM(CASE WHEN ${inRange('t.created_at')} THEN 1 ELSE 0 END) > 0
        OR SUM(CASE WHEN ${STATUS} IN ${DONE} AND t.closed_at IS NOT NULL AND ${inRange('t.closed_at')} THEN 1 ELSE 0 END) > 0
        OR SUM(CASE WHEN ${STATUS} NOT IN ${DONE} THEN 1 ELSE 0 END) > 0
    ORDER BY activos DESC, creados DESC, t.store_id`,
  [...rangeBindings(f), ...rangeBindings(f), ...a.bindings, ...rangeBindings(f), ...rangeBindings(f)]);
  return rowsOf(r).map((x) => ({ store_id: x.store_id, creados: num(x.creados), cerrados: num(x.cerrados), activos: num(x.activos) }));
}

// 4) Serie diaria (días de Lima): creados vs resueltos/cerrados
async function getTrend(f) {
  const a = assigneeClause(f);
  const r = await db.raw(`
    WITH dias AS (
      SELECT generate_series(?::date, ?::date, interval '1 day')::date AS dia
    ),
    base AS (
      SELECT (t.created_at AT TIME ZONE '${TZ}')::date AS creado,
             CASE WHEN ${STATUS} IN ${DONE} THEN (t.closed_at AT TIME ZONE '${TZ}')::date END AS cerrado
      FROM tickets t
      WHERE true${a.sql}
    )
    SELECT to_char(d.dia, 'YYYY-MM-DD') AS dia,
           (SELECT COUNT(*) FROM base b WHERE b.creado = d.dia)::int AS creados,
           (SELECT COUNT(*) FROM base b WHERE b.cerrado = d.dia)::int AS cerrados
    FROM dias d
    ORDER BY d.dia`, [f.from, f.to, ...a.bindings]);
  return rowsOf(r).map((x) => ({ dia: x.dia, creados: num(x.creados), cerrados: num(x.cerrados) }));
}

// 4b) Serie mensual (meses de Lima): creados vs resueltos/cerrados. Para comparar semestres y años.
async function getMonthly(f) {
  const a = assigneeClause(f);
  const r = await db.raw(`
    WITH meses AS (
      SELECT generate_series(date_trunc('month', ?::date), ?::date, interval '1 month')::date AS mes
    ),
    base AS (
      SELECT CASE WHEN ${inRange('t.created_at')} THEN date_trunc('month', t.created_at AT TIME ZONE '${TZ}')::date END AS creado,
             CASE WHEN ${STATUS} IN ${DONE} AND t.closed_at IS NOT NULL AND ${inRange('t.closed_at')}
                  THEN date_trunc('month', t.closed_at AT TIME ZONE '${TZ}')::date END AS cerrado
      FROM tickets t
      WHERE true${a.sql}
    )
    SELECT to_char(m.mes, 'YYYY-MM') AS mes,
           (SELECT COUNT(*) FROM base b WHERE b.creado = m.mes)::int AS creados,
           (SELECT COUNT(*) FROM base b WHERE b.cerrado = m.mes)::int AS cerrados
    FROM meses m
    ORDER BY m.mes`, [f.from, f.to, ...rangeBindings(f), ...rangeBindings(f), ...a.bindings]);
  return rowsOf(r).map((x) => ({ mes: x.mes, creados: num(x.creados), cerrados: num(x.cerrados) }));
}

// 5) Revisiones diarias de tiendas por revisor (review_date ya es un día)
async function getReviews(f) {
  const who = (f.assignee ? ' AND lower(btrim(reviewer_name)) = lower(?)' : '')
    + (f.excludeTeam ? " AND NULLIF(btrim(reviewer_name), '') IS NOT NULL" : '');
  const r = await db.raw(`
    SELECT COALESCE(NULLIF(btrim(reviewer_name), ''), '${UNASSIGNED_LABEL}') AS revisor,
           COUNT(*)::int AS revisiones,
           COUNT(DISTINCT store_id)::int AS tiendas,
           COUNT(DISTINCT review_date)::int AS dias
    FROM store_daily_reviews
    WHERE review_date >= ?::date AND review_date <= ?::date${who}
    GROUP BY 1
    ORDER BY revisiones DESC, revisor`, [f.from, f.to, ...(f.assignee ? [f.assignee] : [])]);
  return rowsOf(r).map((x) => ({ revisor: x.revisor, revisiones: num(x.revisiones), tiendas: num(x.tiendas), dias: num(x.dias) }));
}

// 6) Actividad registrada en audit_logs por usuario, con sus acciones más frecuentes
async function getActivity(f) {
  const who = f.assignee ? ' AND lower(btrim(user_name)) = lower(?)' : '';
  const r = await db.raw(`
    SELECT usuario, SUM(n)::int AS total,
           json_agg(json_build_object('accion', action, 'n', n) ORDER BY n DESC, action) AS acciones
    FROM (
      SELECT COALESCE(NULLIF(btrim(user_name), ''), 'Sistema') AS usuario, action, COUNT(*)::int AS n
      FROM audit_logs
      WHERE ${inRange('created_at')}${who}
      GROUP BY 1, 2
    ) s
    GROUP BY usuario
    ORDER BY total DESC, usuario`, [...rangeBindings(f), ...(f.assignee ? [f.assignee] : [])]);
  return rowsOf(r).map((x) => ({
    usuario: x.usuario,
    total: num(x.total),
    acciones: (typeof x.acciones === 'string' ? JSON.parse(x.acciones) : x.acciones || []).slice(0, 5)
  }));
}

// Totales del período (cada ticket una vez, aunque tenga varios responsables)
async function getSummary(f) {
  const a = assigneeClause(f);
  // resuelto = cerrado en el período; horas = horas hábiles de En progreso a cierre (NULL si nunca pasó por En progreso)
  const r = await db.raw(`
    WITH base AS (
      SELECT t.created_at, ${STATUS} AS st, x.resuelto,
             CASE WHEN x.resuelto AND t.in_progress_at IS NOT NULL
                  THEN ${businessHours('t.in_progress_at', 't.closed_at')} END AS horas
      FROM tickets t
      CROSS JOIN LATERAL (SELECT (${STATUS} IN ${DONE} AND t.closed_at IS NOT NULL AND ${inRange('t.closed_at')}) AS resuelto) x
      WHERE true${a.sql}
    )
    SELECT
      SUM(CASE WHEN ${inRange('created_at')} THEN 1 ELSE 0 END)::int AS creados,
      COUNT(*) FILTER (WHERE resuelto)::int AS resueltos,
      SUM(CASE WHEN st NOT IN ${DONE} THEN 1 ELSE 0 END)::int AS pendientes,
      AVG(horas) FILTER (WHERE horas <= ${LONG_TICKET_HOURS}) AS horas_promedio,
      COUNT(*) FILTER (WHERE horas > ${LONG_TICKET_HOURS})::int AS largos,
      COUNT(*) FILTER (WHERE resuelto AND horas IS NULL)::int AS sin_inicio
    FROM base`,
  [...rangeBindings(f), ...a.bindings, ...rangeBindings(f)]);
  const x = rowsOf(r)[0] || {};
  return {
    creados: num(x.creados) || 0,
    resueltos: num(x.resueltos) || 0,
    pendientes: num(x.pendientes) || 0,
    horas_promedio: round1(x.horas_promedio),
    largos: num(x.largos) || 0,
    sin_inicio: num(x.sin_inicio) || 0
  };
}

// Las tablas de revisiones y auditoría son opcionales: si fallan, el resto del reporte sigue
async function optional(fn, f, warnings, label) {
  try {
    return await fn(f);
  } catch (err) {
    warnings.push(`${label}: ${err.message}`);
    return null;
  }
}

async function getReport(query) {
  const f = parseFilters(query);
  const warnings = [];
  const [resumen, resueltos, carga, tiendas, tendencia, revisiones, actividad] = await Promise.all([
    getSummary(f),
    getResolved(f),
    getWorkload(f),
    getStores(f),
    getTrend(f),
    optional(getReviews, f, warnings, 'Revisiones diarias'),
    optional(getActivity, f, warnings, 'Actividad (audit_logs)')
  ]);
  return {
    horario: { dias: 'lunes a viernes', desde: WORK_START, hasta: WORK_END, horas_por_dia: WORK_HOURS_PER_DAY, max_horas_promedio: LONG_TICKET_HOURS },
    filtros: { from: f.from, to: f.to, dias: f.days, assignee: f.assignee, excluir_enova_team: f.excludeTeam, zona_horaria: TZ },
    resumen, resueltos, carga, tiendas, tendencia, revisiones, actividad, warnings
  };
}

module.exports = {
  getReport, parseFilters, FilterError, UNASSIGNED_LABEL, limaToday, addDays,
  // Consultas sueltas (las usa el comparador de períodos)
  queries: { getSummary, getResolved, getStores, getTrend, getMonthly, getReviews, getActivity, optional }
};
