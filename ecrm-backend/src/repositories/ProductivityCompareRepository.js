const Productivity = require('./ProductivityRepository');

// Comparador de períodos (mes, semestre, año) para reportes de mejora y crecimiento.
// Cada período se calcula con las mismas consultas SQL que la vista de productividad
// (horas hábiles, sin tickets de más de 3 días hábiles en el promedio, etc.).
// Aquí solo se arman los rangos y se restan/dividen los totales que devuelve Postgres.

const { FilterError, parseFilters, limaToday, addDays, UNASSIGNED_LABEL } = Productivity;
const Q = Productivity.queries;

const TYPES = ['month', 'semester', 'year'];
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const pad = (n) => String(n).padStart(2, '0');
const lastDay = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate(); // m: 1-12

// Clave del período que contiene una fecha YYYY-MM-DD
function keyFor(type, ymd) {
  const y = Number(ymd.slice(0, 4));
  const m = Number(ymd.slice(5, 7));
  if (type === 'month') return `${y}-${pad(m)}`;
  if (type === 'semester') return `${y}-S${m <= 6 ? 1 : 2}`;
  return String(y);
}

// Período inmediatamente anterior
function previousKey(type, key) {
  if (type === 'month') {
    const [y, m] = key.split('-').map(Number);
    return m === 1 ? `${y - 1}-12` : `${y}-${pad(m - 1)}`;
  }
  if (type === 'semester') {
    const [y, s] = key.split('-S').map(Number);
    return s === 1 ? `${y - 1}-S2` : `${y}-S1`;
  }
  return String(Number(key) - 1);
}

// Rango completo de un período: { key, label, from, to }
function periodRange(type, key) {
  const k = String(key || '').trim().toUpperCase();
  if (type === 'month') {
    const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(k);
    if (!m) throw new FilterError('Mes inválido: usa el formato YYYY-MM.');
    const y = Number(m[1]); const mo = Number(m[2]);
    return { key: k, label: `${MONTHS[mo - 1]} ${y}`, from: `${y}-${pad(mo)}-01`, to: `${y}-${pad(mo)}-${pad(lastDay(y, mo))}` };
  }
  if (type === 'semester') {
    const m = /^(\d{4})-S([12])$/.exec(k);
    if (!m) throw new FilterError('Semestre inválido: usa el formato YYYY-S1 o YYYY-S2.');
    const y = Number(m[1]); const s = Number(m[2]);
    return s === 1
      ? { key: k, label: `1.er semestre ${y}`, from: `${y}-01-01`, to: `${y}-06-30` }
      : { key: k, label: `2.º semestre ${y}`, from: `${y}-07-01`, to: `${y}-12-31` };
  }
  const m = /^(\d{4})$/.exec(k);
  if (!m) throw new FilterError('Año inválido: usa el formato YYYY.');
  return { key: k, label: `Año ${k}`, from: `${k}-01-01`, to: `${k}-12-31` };
}

const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1;

// Arma los dos rangos a comparar.
// - A (por defecto el período actual) se corta en hoy si todavía está en curso.
// - B (por defecto el anterior). Con "a la fecha", B se corta en el mismo número de días que lleva A,
//   para comparar justo (p. ej. 1-10 de diciembre vs 1-10 de noviembre).
function buildPeriods(query = {}) {
  const type = TYPES.includes(query.type) ? query.type : 'month';
  const today = limaToday();
  const aKey = query.a ? String(query.a) : keyFor(type, today);
  const A = periodRange(type, aKey);
  const B = periodRange(type, query.b ? String(query.b) : previousKey(type, A.key));
  if (A.from > today) throw new FilterError('El período A todavía no empieza.');
  if (B.from > today) throw new FilterError('El período B todavía no empieza.');

  A.completo = A.to <= today;
  if (!A.completo) A.to = today;
  B.completo = B.to <= today;
  if (!B.completo) B.to = today;

  const sameDate = query.a_la_fecha === undefined ? !A.completo : ['1', 'true', 'si', 'sí'].includes(String(query.a_la_fecha).toLowerCase());
  if (sameDate) {
    const cut = addDays(B.from, daysBetween(A.from, A.to) - 1);
    if (cut < B.to) { B.to = cut; B.completo = false; }
  }
  A.dias = daysBetween(A.from, A.to);
  B.dias = daysBetween(B.from, B.to);
  return { type, A, B, aLaFecha: sameDate };
}

// Todo lo que se compara de un período
async function periodData(type, P, base, warnings) {
  const f = parseFilters({ from: P.from, to: P.to, assignee: base.assignee || undefined, exclude_team: base.excludeTeam ? '1' : undefined });
  const serie = type === 'month' ? Q.getTrend(f) : Q.getMonthly(f);
  const [resumen, resueltos, tiendas, serieRows, revisiones, actividad] = await Promise.all([
    Q.getSummary(f), Q.getResolved(f), Q.getStores(f), serie,
    Q.optional(Q.getReviews, f, warnings, `Revisiones diarias (${P.label})`),
    Q.optional(Q.getActivity, f, warnings, `Actividad (${P.label})`)
  ]);
  return { resumen, resueltos, tiendas, serie: serieRows, revisiones, actividad };
}

const pct = (a, b) => (b === null || b === undefined || a === null || a === undefined || b === 0 ? null : Math.round(((a - b) / b) * 1000) / 10);
const r1 = (v) => (v === null || v === undefined ? null : Math.round(v * 10) / 10);

// dir: 'up' = subir es mejor, 'down' = bajar es mejor, null = solo informativo
function metric(key, label, a, b, dir, unit = '') {
  const diff = a === null || a === undefined || b === null || b === undefined ? null : r1(a - b);
  let tendencia = null;
  if (diff !== null && dir) tendencia = diff === 0 ? 'igual' : ((diff > 0) === (dir === 'up') ? 'mejora' : 'empeora');
  return { key, label, unidad: unit, a, b, diferencia: diff, porcentaje: pct(a, b), mejor_si: dir, tendencia };
}

function sumBy(list, k) { return (list || []).reduce((acc, x) => acc + (Number(x[k]) || 0), 0); }

function buildMetrics(A, B) {
  const ra = A.resumen; const rb = B.resumen;
  const cumplimiento = (r) => (r.creados > 0 ? r1((r.resueltos / r.creados) * 100) : null);
  const personas = (d) => (d.resueltos || []).filter((x) => x.responsable !== UNASSIGNED_LABEL);
  const porPersona = (d) => { const p = personas(d); return p.length ? r1(sumBy(p, 'resueltos') / p.length) : null; };
  const tiendasAtendidas = (d) => (d.tiendas || []).filter((t) => t.creados > 0 || t.cerrados > 0).length;
  const revisiones = (d) => (d.revisiones ? sumBy(d.revisiones, 'revisiones') : null);
  const actividad = (d) => (d.actividad ? sumBy(d.actividad, 'total') : null);
  return [
    metric('creados', 'Tickets creados', ra.creados, rb.creados, null),
    metric('resueltos', 'Tickets resueltos/cerrados', ra.resueltos, rb.resueltos, 'up'),
    metric('cumplimiento', 'Resueltos ÷ creados', cumplimiento(ra), cumplimiento(rb), 'up', '%'),
    metric('horas_promedio', 'Tiempo promedio de resolución (h hábiles)', ra.horas_promedio, rb.horas_promedio, 'down', 'h'),
    metric('largos', 'Tickets largos (>3 días hábiles)', ra.largos, rb.largos, 'down'),
    metric('sin_inicio', 'Cerrados sin pasar por En progreso', ra.sin_inicio, rb.sin_inicio, 'down'),
    metric('responsables', 'Responsables con tickets resueltos', personas(A).length, personas(B).length, null),
    metric('por_responsable', 'Resueltos por responsable (promedio)', porPersona(A), porPersona(B), 'up'),
    metric('tiendas', 'Tiendas atendidas', tiendasAtendidas(A), tiendasAtendidas(B), null),
    metric('revisiones', 'Revisiones diarias registradas', revisiones(A), revisiones(B), 'up'),
    metric('actividad', 'Acciones registradas en el CRM', actividad(A), actividad(B), null)
  ];
}

// Une dos listas por una clave (responsable, tienda, revisor) con sus deltas
function mergeBy(listA, listB, key, fields) {
  const map = new Map();
  (listA || []).forEach((x) => map.set(x[key], { [key]: x[key], a: x, b: null }));
  (listB || []).forEach((x) => { const cur = map.get(x[key]) || { [key]: x[key], a: null, b: null }; cur.b = x; map.set(x[key], cur); });
  return [...map.values()].map((row) => {
    const out = { [key]: row[key] };
    fields.forEach((fld) => {
      const a = row.a ? row.a[fld] ?? null : null;
      const b = row.b ? row.b[fld] ?? null : null;
      out[fld] = { a, b, diferencia: a === null || b === null ? null : r1(a - b), porcentaje: pct(a, b) };
    });
    return out;
  });
}

async function compare(query = {}) {
  const { type, A, B, aLaFecha } = buildPeriods(query);
  const base = parseFilters({ assignee: query.assignee, exclude_team: query.exclude_team });
  const warnings = [];
  const [dA, dB] = await Promise.all([periodData(type, A, base, warnings), periodData(type, B, base, warnings)]);

  const byFirst = (fld) => (x, y) => ((y[fld].a ?? 0) - (x[fld].a ?? 0)) || ((y[fld].b ?? 0) - (x[fld].b ?? 0));
  return {
    tipo: type,
    a_la_fecha: aLaFecha,
    filtros: { assignee: base.assignee, excluir_enova_team: base.excludeTeam, zona_horaria: 'America/Lima' },
    periodos: { a: A, b: B },
    metricas: buildMetrics(dA, dB),
    por_responsable: mergeBy(dA.resueltos, dB.resueltos, 'responsable', ['resueltos', 'horas_promedio', 'largos']).sort(byFirst('resueltos')),
    por_tienda: mergeBy(dA.tiendas, dB.tiendas, 'store_id', ['creados', 'cerrados']).sort(byFirst('creados')),
    por_revisor: dA.revisiones === null || dB.revisiones === null ? null
      : mergeBy(dA.revisiones, dB.revisiones, 'revisor', ['revisiones', 'tiendas']).sort(byFirst('revisiones')),
    // Series alineadas por posición (día 1 con día 1, mes 1 con mes 1)
    serie: {
      unidad: type === 'month' ? 'día' : 'mes',
      a: dA.serie,
      b: dB.serie
    },
    warnings
  };
}

module.exports = { compare, buildPeriods, periodRange, previousKey, keyFor };
