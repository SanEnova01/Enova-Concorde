const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const { createFakeDb, mockModule, resetSrcCache } = require('./helpers/fakeDb');

process.env.JWT_SECRET = 'x';
process.env.API_KEY = 'k';

function load(stores = []) {
  resetSrcCache();
  const db = createFakeDb({ stores, audit_logs: [] });
  mockModule('config/db.js', db);
  return { db, Warranty: require('../src/services/WarrantyService') };
}

async function withApi(stores, fn) {
  const { db, Warranty } = load(stores);
  const app = express();
  app.use(express.json());
  app.use('/stores', require('../src/routes/stores'));
  let server;
  await new Promise((r) => { server = app.listen(0, r); });
  const call = async (method, url, body) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${url}`, {
      method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    });
    return { status: res.status, body: await res.json() };
  };
  try { await fn({ db, call, hoy: Warranty.todayLima() }); } finally { server.close(); }
}

test('vencimiento: el último día sigue en garantía; al día siguiente pasa a OUT_OF_WARRANTY', async () => {
  const { db, Warranty } = load([
    { id: 'a', name: 'A', plan_type: 'WARRANTY', warranty_end_date: '2026-12-12' },
    { id: 'b', name: 'B', plan_type: 'WARRANTY', warranty_end_date: '2026-12-13' },
    { id: 'c', name: 'C', plan_type: 'WARRANTY', warranty_end_date: null },
    { id: 'd', name: 'D', plan_type: 'GO', warranty_end_date: '2026-01-01' }
  ]);
  await Warranty.expireWarranties('2026-12-13');
  assert.deepStrictEqual(db.tables.stores.map((s) => s.plan_type), ['OUT_OF_WARRANTY', 'WARRANTY', 'WARRANTY', 'GO']);
  assert.strictEqual(db.tables.audit_logs.length, 1);
  assert.strictEqual(db.tables.audit_logs[0].action, 'GARANTIA_VENCIDA');
});

test('"hoy" se calcula en hora de Lima y la fecha de Postgres no se corre', () => {
  const { Warranty } = load();
  assert.strictEqual(Warranty.todayLima(new Date('2026-12-14T03:00:00Z')), '2026-12-13');
  assert.strictEqual(Warranty.toDateText(new Date(2026, 11, 31)), '2026-12-31');
});

test('alta: WARRANTY exige una fecha válida y vigente; los otros planes no', async () => {
  await withApi([], async ({ db, call, hoy }) => {
    const crear = (extra) => call('POST', '/stores', { name: 'X', plan_type: 'WARRANTY', ...extra });
    assert.strictEqual((await crear({})).status, 400);
    assert.strictEqual((await crear({ warranty_end_date: '' })).status, 400);
    assert.strictEqual((await crear({ warranty_end_date: '2999-02-30' })).status, 400);
    assert.strictEqual((await crear({ warranty_end_date: '2020-01-01' })).status, 400);
    assert.strictEqual(db.tables.stores.length, 0);
    const ok = await crear({ warranty_end_date: hoy });
    assert.strictEqual(ok.status, 201);
    assert.strictEqual(ok.body.data.warranty_end_date, hoy);
    assert.strictEqual((await crear({ plan_type: 'GO' })).status, 201);
  });
});

test('edición: pide fecha al pasar a WARRANTY sin bloquear cambios parciales ni tiendas antiguas', async () => {
  await withApi([
    { id: 'go', name: 'Go', plan_type: 'GO' },
    { id: 'vieja', name: 'Vieja', plan_type: 'WARRANTY', warranty_end_date: null },
    { id: 'con', name: 'Con', plan_type: 'WARRANTY', warranty_end_date: '2999-01-01' }
  ], async ({ db, call }) => {
    assert.strictEqual((await call('PATCH', '/stores/go', { plan_type: 'WARRANTY', warranty_end_date: '' })).status, 400);
    assert.strictEqual((await call('PATCH', '/stores/go', { plan_type: 'WARRANTY', warranty_end_date: '2999-05-05' })).status, 200);
    assert.strictEqual((await call('PATCH', '/stores/vieja', { plan_type: 'WARRANTY', warranty_end_date: '', phone: '1' })).status, 200);
    assert.strictEqual((await call('PATCH', '/stores/con', { plan_type: 'WARRANTY', warranty_end_date: '' })).status, 400);
    assert.strictEqual((await call('PATCH', '/stores/con', { notes: 'hola' })).status, 200);
    const con = db.tables.stores.find((s) => s.id === 'con');
    assert.deepStrictEqual([con.notes, con.plan_type, con.warranty_end_date], ['hola', 'WARRANTY', '2999-01-01']);
    assert.strictEqual((await call('PATCH', '/stores/nada', { plan_type: 'GO' })).status, 404);
  });
});

test('módulos por cliente: se guardan, sobreviven a otras ediciones y se valida el formato', async () => {
  await withApi([{ id: 'go', name: 'Go', plan_type: 'GO' }], async ({ db, call }) => {
    assert.strictEqual((await call('PATCH', '/stores/go', { modules_config: { tickets: false } })).status, 200);
    assert.strictEqual((await call('PATCH', '/stores/go', { notes: 'hola' })).status, 200);
    assert.deepStrictEqual(JSON.parse(db.tables.stores[0].modules_config), { tickets: false });
    assert.strictEqual((await call('PATCH', '/stores/go', { modules_config: 'x' })).status, 400);
  });
});
