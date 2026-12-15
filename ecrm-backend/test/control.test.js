const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const { createFakeDb, mockModule, resetSrcCache } = require('./helpers/fakeDb');

process.env.JWT_SECRET = 'x';
process.env.API_KEY = 'k';

async function withApi(rows, fn) {
  resetSrcCache();
  const db = createFakeDb({ app_settings: rows });
  mockModule('config/db.js', db);
  const control = require('../src/routes/control');
  const SettingsService = require('../src/services/SettingsService');
  let role = 'super admin';
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => { req.adminUser = { email: 'jefe@enova', role }; next(); });
  app.use('/control', control);
  let server;
  await new Promise((r) => { server = app.listen(0, r); });
  const call = async (method, url, body) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${url}`, {
      method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    });
    return { status: res.status, body: await res.json() };
  };
  try {
    await fn({ db, call, setRole: (r) => { role = r; }, hoy: control.limaToday(), SettingsService });
  } finally { server.close(); }
}

test('Día de Mantenimiento: el super admin lo prende y apaga; todos lo leen', async () => {
  await withApi([], async ({ call, setRole, hoy }) => {
    assert.deepStrictEqual((await call('GET', '/control/status')).body.data.maintenance, { active: false, date: null, updated_by: null });

    const on = await call('PUT', '/control/maintenance', { active: true });
    assert.strictEqual(on.status, 200);
    assert.deepStrictEqual(on.body.data.maintenance, { active: true, date: hoy, updated_by: 'jefe@enova' });

    setRole('admin');
    assert.strictEqual((await call('GET', '/control/status')).body.data.maintenance.active, true);
    assert.strictEqual((await call('PUT', '/control/maintenance', { active: false })).status, 403);

    setRole('super admin');
    assert.strictEqual((await call('PUT', '/control/maintenance', { active: 'si' })).status, 400);
    assert.strictEqual((await call('PUT', '/control/maintenance', { active: false })).body.data.maintenance.active, false);
  });
});

test('Día de Mantenimiento: se apaga solo cuando la fecha guardada ya pasó', async () => {
  await withApi([{ key: 'maintenance_day', value: '"2020-01-15"', updated_by: 'x' }], async ({ call }) => {
    assert.strictEqual((await call('GET', '/control/status')).body.data.maintenance.active, false);
  });
});

test('Día de Mantenimiento: no aparece en Configuración y valida la fecha', async () => {
  await withApi([], async ({ SettingsService }) => {
    assert.ok(!(await SettingsService.list()).some((s) => s.key === 'maintenance_day'));
    await assert.rejects(() => SettingsService.set('maintenance_day', '15/12/2026', 't'), /AAAA-MM-DD/);
  });
});
