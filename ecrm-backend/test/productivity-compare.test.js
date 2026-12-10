const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const { createFakeDb, mockModule, resetSrcCache } = require('./helpers/fakeDb');

process.env.JWT_SECRET = 'test-secret';
process.env.API_KEY = 'bot-key';

// Respuestas falsas por período: el primer rango pedido es A y el segundo B.
// El SQL real se prueba en integration.test.js.
const PER = {
  '2026-10-01': { resumen: { creados: 10, resueltos: 8, pendientes: 2, horas_promedio: 4, largos: 1, sin_inicio: 2 }, persona: [{ responsable: 'Ana', resueltos: 6, cerrados: 6, horas_promedio: 3, horas_mediana: 3, largos: 0, sin_inicio: 0 }, { responsable: 'Sin asignar', resueltos: 2, cerrados: 2, horas_promedio: null, horas_mediana: null, largos: 0, sin_inicio: 2 }] },
  '2026-09-01': { resumen: { creados: 8, resueltos: 4, pendientes: 3, horas_promedio: 6, largos: 2, sin_inicio: 1 }, persona: [{ responsable: 'Ana', resueltos: 3, cerrados: 3, horas_promedio: 6, horas_mediana: 5, largos: 1, sin_inicio: 0 }, { responsable: 'Luis', resueltos: 1, cerrados: 1, horas_promedio: 2, horas_mediana: 2, largos: 0, sin_inicio: 0 }] }
};
let failReviews = false;
const responder = (sql, bindings) => {
  const from = bindings.find((b) => PER[b]);
  const d = PER[from] || PER['2026-09-01'];
  if (sql.includes('store_daily_reviews')) {
    if (failReviews) throw new Error('relation "store_daily_reviews" does not exist');
    return { rows: [{ revisor: 'Ana', revisiones: from === '2026-10-01' ? 20 : 10, tiendas: 5, dias: 10 }] };
  }
  if (sql.includes('audit_logs')) return { rows: [{ usuario: 'Ana', total: 50, acciones: [] }] };
  if (sql.includes('percentile_cont')) return { rows: d.persona };
  if (sql.includes('GROUP BY t.store_id')) return { rows: from === '2026-10-01' ? [{ store_id: 's1', creados: 5, cerrados: 4, activos: 1 }] : [{ store_id: 's1', creados: 2, cerrados: 2, activos: 0 }, { store_id: 's2', creados: 1, cerrados: 0, activos: 1 }] };
  if (sql.includes('WITH meses AS')) return { rows: [{ mes: '2026-01', creados: 1, cerrados: 1 }] };
  if (sql.includes('WITH dias AS')) return { rows: [{ dia: from, creados: 1, cerrados: 1 }] };
  if (sql.includes('AS pendientes,')) return { rows: [d.resumen] };
  return { rows: [] };
};

let db;
let server;
let base;
let signToken;
let C;

test.before(async () => {
  resetSrcCache();
  db = createFakeDb({ stores: [{ id: 's1', emails: 'cliente@x.com' }] }, { onRaw: responder });
  mockModule('config/db.js', db);
  mockModule('services/HubSyncService.js', { registrarTicketEnHub: async () => {} });
  const auth = require('../src/middleware/auth');
  signToken = auth.signToken;
  C = require('../src/repositories/ProductivityCompareRepository');
  const app = express();
  app.use(express.json());
  app.use('/api/productivity', auth.verificarToken, auth.requireStaff, require('../src/routes/productivity'));
  await new Promise((r) => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => server.close());

const bearer = (role, email = 'a@enova') => ({ authorization: 'Bearer ' + signToken({ id: 1, name: 'u', email, role }) });
const get = async (qs = '', headers = bearer('admin')) => {
  const r = await fetch(base + '/api/productivity/compare' + qs, { headers });
  return { status: r.status, body: await r.json() };
};

test('permisos: cliente 403, admin 200', async () => {
  assert.strictEqual((await get('?type=month&a=2026-10&b=2026-09', bearer('client', 'cliente@x.com'))).status, 403);
  assert.strictEqual((await get('?type=month&a=2026-10&b=2026-09')).status, 200);
});

test('períodos: rangos de mes, semestre y año; anterior por defecto', () => {
  assert.deepStrictEqual(C.periodRange('month', '2024-02'), { key: '2024-02', label: 'febrero 2024', from: '2024-02-01', to: '2024-02-29' });
  assert.deepStrictEqual(C.periodRange('semester', '2026-s2'), { key: '2026-S2', label: '2.º semestre 2026', from: '2026-07-01', to: '2026-12-31' });
  assert.deepStrictEqual(C.periodRange('year', '2025'), { key: '2025', label: 'Año 2025', from: '2025-01-01', to: '2025-12-31' });
  assert.strictEqual(C.previousKey('month', '2026-01'), '2025-12');
  assert.strictEqual(C.previousKey('semester', '2026-S1'), '2025-S2');
  assert.strictEqual(C.previousKey('semester', '2026-S2'), '2026-S1');
  assert.strictEqual(C.previousKey('year', '2026'), '2025');
  assert.strictEqual(C.keyFor('semester', '2026-07-01'), '2026-S2');
  const full = C.buildPeriods({ type: 'semester', a: '2025-S2' });
  assert.strictEqual(full.B.key, '2025-S1');
  assert.strictEqual(full.aLaFecha, false);
  assert.strictEqual(full.A.completo, true);
});

test('período en curso: A se corta en hoy y B "a la fecha" en el mismo número de días', () => {
  // El año en curso nunca termina hoy salvo el 31/12: en ese caso no hay nada que cortar
  const p = C.buildPeriods({ type: 'year' });
  if (p.A.completo) return;
  assert.strictEqual(p.aLaFecha, true);
  assert.strictEqual(p.A.dias, p.B.dias);
  const sin = C.buildPeriods({ type: 'year', a_la_fecha: '0' });
  assert.strictEqual(sin.aLaFecha, false);
  assert.ok(sin.B.dias >= sin.A.dias);
});

test('parámetros inválidos responden 400', async () => {
  for (const qs of ['?type=month&a=2026-13', '?type=semester&a=2026-S3', '?type=year&a=26', '?type=month&a=2099-01']) {
    const { status, body } = await get(qs);
    assert.strictEqual(status, 400, qs);
    assert.ok(body.error, qs);
  }
});

test('métricas: diferencia, porcentaje y si es mejora o no según la dirección', async () => {
  const { body } = await get('?type=month&a=2026-10&b=2026-09');
  const m = Object.fromEntries(body.data.metricas.map((x) => [x.key, x]));
  assert.deepStrictEqual(
    { a: m.resueltos.a, b: m.resueltos.b, d: m.resueltos.diferencia, p: m.resueltos.porcentaje, t: m.resueltos.tendencia },
    { a: 8, b: 4, d: 4, p: 100, t: 'mejora' }
  );
  assert.strictEqual(m.horas_promedio.diferencia, -2);
  assert.strictEqual(m.horas_promedio.porcentaje, -33.3);
  assert.strictEqual(m.horas_promedio.tendencia, 'mejora', 'bajar el tiempo es mejora');
  assert.strictEqual(m.largos.tendencia, 'mejora');
  assert.strictEqual(m.sin_inicio, undefined, 'cerrar desde OPEN también es resolver: no se compara como problema');
  assert.strictEqual(m.creados.tendencia, null, 'creados es informativo');
  assert.strictEqual(m.cumplimiento.a, 80);
  assert.strictEqual(m.cumplimiento.b, 50);
  // Enova Team no cuenta como responsable
  assert.strictEqual(m.responsables.a, 1);
  assert.strictEqual(m.responsables.b, 2);
  assert.strictEqual(m.por_responsable.a, 6);
  assert.strictEqual(m.por_responsable.b, 2);
  assert.strictEqual(m.revisiones.porcentaje, 100);
});

test('desglose: une responsables y tiendas de ambos períodos (aunque falten en uno)', async () => {
  const { body } = await get('?type=month&a=2026-10&b=2026-09');
  const luis = body.data.por_responsable.find((x) => x.responsable === 'Luis');
  assert.deepStrictEqual(luis.resueltos, { a: null, b: 1, diferencia: null, porcentaje: null });
  const ana = body.data.por_responsable.find((x) => x.responsable === 'Ana');
  assert.deepStrictEqual(ana.resueltos, { a: 6, b: 3, diferencia: 3, porcentaje: 100 });
  assert.strictEqual(body.data.por_responsable[0].responsable, 'Ana', 'ordenado por resueltos en A');
  assert.deepStrictEqual(body.data.por_tienda.map((t) => t.store_id), ['s1', 's2']);
  assert.strictEqual(body.data.serie.unidad, 'día');
  const anual = await get('?type=year&a=2025');
  assert.strictEqual(anual.body.data.serie.unidad, 'mes');
});

test('si faltan las revisiones, el comparador sigue y avisa', async () => {
  failReviews = true;
  try {
    const { status, body } = await get('?type=month&a=2026-10&b=2026-09');
    assert.strictEqual(status, 200);
    assert.strictEqual(body.data.por_revisor, null);
    assert.ok(body.data.warnings.some((w) => /Revisiones diarias/.test(w)));
    const m = body.data.metricas.find((x) => x.key === 'revisiones');
    assert.strictEqual(m.a, null);
    assert.strictEqual(m.tendencia, null);
  } finally {
    failReviews = false;
  }
});
