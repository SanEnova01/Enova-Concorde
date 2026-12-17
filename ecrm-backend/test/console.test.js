const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const { createFakeDb, mockModule, resetSrcCache } = require('./helpers/fakeDb');

process.env.JWT_SECRET = 'x';
process.env.API_KEY = 'k';
process.env.SLACK_BOT_TOKEN = 'xoxb-secreto';

function load() {
  resetSrcCache();
  const db = createFakeDb({
    tickets: [
      { id: 't1', serial_number: 'SOP-2026-0001', name: 'Pagos caídos', store_id: 'barker', status: 'OPEN', assigned_to: 'Ana, Luis', description: '[GMAIL_ID: abc1] texto', created_at: '2026-12-01T15:00:00Z' },
      { id: 't2', serial_number: 'SOP-2026-0002', name: 'Viejo', store_id: 'barker', status: 'CLOSED', assigned_to: 'Ana', created_at: '2026-11-01T15:00:00Z' }
    ],
    stores: [{ id: 'barker', name: 'Barker', plan_type: 'GO' }, { id: 'kuna', name: 'Kuna', plan_type: 'GROWTH' }],
    users: [{ id: 1, name: 'Ana', email: 'a@x.com', role: 'admin', password: 'HASH' }, { id: 2, name: 'Cliente', email: 'c@x.com', role: 'client', password: 'HASH' }],
    audit_logs: [{ user_name: 'Ana', action: 'EDITAR', details: 'algo', ip_address: '1.2.3.4' }],
    daily_metrics: [], system_alerts: []
  }, { onRaw: () => ({ rows: [{ module: 'CHAT', usos: 2, tokens: '30', hoy: 0.1, semana: 0.2, mes: 0.3 }] }) });
  mockModule('config/db.js', db);
  // Los conteos usan SQL crudo: se prueban en integration.test.js
  require('../src/repositories/TicketRepository').getStats = async () => ({ total: 2, by_status: { OPEN: 1, CLOSED: 1 }, by_store: { barker: { total: 2, active: 1 } } });
  return { db, Console: require('../src/services/ConsoleCommands') };
}

test('terminal: /help lista todos los comandos y todos responden sin modificar datos', async () => {
  const { db, Console } = load();
  const before = JSON.stringify(db.tables);
  const help = await Console.run('/help');
  assert.strictEqual(help.blocks[0].rows.length, Console.names().length);
  for (const name of Console.names().filter((n) => n !== '/clear')) {
    const r = await Console.run(`${name} ${['/ticket', '/buscar'].includes(name) ? '0001' : ['/tienda', '/metricas', '/alertas'].includes(name) ? 'barker' : ''}`);
    assert.ok(r.ok && r.blocks.length, name);
    assert.ok(!/HASH|xoxb|1\.2\.3\.4|c@x\.com/.test(JSON.stringify(r)), `${name} no debe mostrar secretos ni clientes`);
  }
  assert.strictEqual(JSON.stringify(db.tables), before);
  assert.strictEqual(db.log.inserts.length, 0);
});

test('terminal: filtros, enlaces, alias y errores de escritura', async () => {
  const { Console } = load();
  const cells = async (cmd, i = 0) => (await Console.run(cmd)).blocks[i].rows;
  assert.deepStrictEqual((await cells('tickets'))[0][0], { text: 'SOP-2026-0001', to: '/admin/tickets/t1' });
  assert.strictEqual((await cells('/TICKETS cerrados'))[0][0].text, 'SOP-2026-0002');
  assert.strictEqual((await cells('/tiendas growth')).length, 1);
  assert.strictEqual((await cells('/tienda Barker', 1)).length, 1);
  assert.strictEqual((await cells('/usuarios'))[0][5], 1);
  assert.strictEqual((await cells('/métricas kuna')).length, 0);
  assert.ok(!JSON.stringify(await cells('/ticket 0001')).includes('GMAIL_ID'));
  assert.match((await Console.run('/borrar todo')).blocks[0].text, /No existe el comando.*\/help/);
  assert.match((await Console.run('/ticket')).blocks[0].text, /Uso: \/ticket/);
  assert.match((await Console.run('/tickets x')).blocks[0].text, /No conozco el filtro/);
  assert.strictEqual((await Console.run('')).ok, false);
});

test('terminal: solo super admin', async (t) => {
  load();
  const { verificarToken, requireSuperAdmin, signToken } = require('../src/middleware/auth');
  const app = express();
  app.use(express.json());
  app.use('/api/console', verificarToken, requireSuperAdmin, require('../src/routes/console'));
  const server = app.listen(0);
  t.after(() => server.close());
  const call = async (role) => (await fetch(`http://127.0.0.1:${server.address().port}/api/console`, {
    method: 'POST', body: JSON.stringify({ command: '/help' }),
    headers: { 'Content-Type': 'application/json', ...(role ? { Authorization: `Bearer ${signToken({ id: 1, name: 'A', email: 'a@x.com', role })}` } : { 'x-api-key': 'k' }) }
  })).status;
  assert.deepStrictEqual([await call('super admin'), await call('admin'), await call('client'), await call(null)], [200, 403, 403, 403]);
});
