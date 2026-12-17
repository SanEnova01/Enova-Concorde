const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const { createFakeDb, mockModule, resetSrcCache } = require('./helpers/fakeDb');

process.env.JWT_SECRET = 'x';
process.env.API_KEY = 'k';

const realFetch = global.fetch;
let sent = [];
const slack = { lookupError: null };

// Slack falso: nunca sale a la red
global.fetch = async (url, opts) => {
  if (!String(url).startsWith('https://slack.com/')) return realFetch(url, opts);
  const params = Object.fromEntries(opts.body);
  const json = String(url).endsWith('lookupByEmail')
    ? (slack.lookupError ? { ok: false, error: slack.lookupError } : { ok: true, user: { id: `U-${params.email}` } })
    : (sent.push(params), { ok: true });
  return { status: 200, json: async () => json, headers: new Map() };
};

async function setup(t, token = 'xoxb-prueba') {
  sent = [];
  slack.lookupError = null;
  if (token) process.env.SLACK_BOT_TOKEN = token; else delete process.env.SLACK_BOT_TOKEN;
  resetSrcCache();
  const db = createFakeDb({
    tickets: [1, 2, 3].map((id) => ({ id, serial_number: `SOP-2026-000${id}`, name: `Ticket <${id}>`, store_id: 's1', priority: 'HIGH', status: 'OPEN', assigned_to: 'Luis' })),
    stores: [{ id: 's1', name: 'Karün & Co' }],
    users: [
      { name: 'Ana', email: 'Ana@enova.agency', role: 'admin' },
      { name: 'Luis', email: 'luis@enova.agency', role: 'admin' },
      { name: 'Jefe', email: 'jefe@enova.agency', role: 'super admin' }
    ],
    audit_logs: []
  });
  mockModule('config/db.js', db);
  mockModule('services/HubSyncService.js', { registrarTicketEnHub: async () => {} });
  const Slack = require('../src/services/SlackService');
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => { req.adminUser = { name: 'Jefe', role: 'super admin' }; next(); });
  app.use('/api/tickets', require('../src/routes/tickets'));
  const server = app.listen(0);
  t.after(() => server.close());
  const call = async (method, path, body) => {
    const r = await realFetch(`http://127.0.0.1:${server.address().port}/api/tickets${path}`, {
      method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    });
    return r.status;
  };
  return { db, Slack, call };
}

test('avisa solo a quien se agrega, con enlace, tienda y texto escapado', async (t) => {
  const { Slack, call } = await setup(t);
  assert.strictEqual(await call('PUT', '/1', { assigned_to: 'Luis, Ana' }), 200);
  await Slack.flushAll();
  assert.strictEqual(sent.length, 1);
  assert.strictEqual(sent[0].channel, 'U-ana@enova.agency');
  assert.match(sent[0].text, new RegExp([
    '^Concorde te asignó un ticket:',
    '\\*SOP-2026-0001 · Ticket &lt;1&gt;\\*',
    'Tienda: Karün &amp; Co',
    'Prioridad: .*Alta',
    'También está asignado a Luis para el trabajo en conjunto\\.',
    'Ver detalles: https?://.+/admin/tickets/1$'
  ].join('\n')));
});

test('asignación en bloque: un mensaje individual por ticket', async (t) => {
  const { Slack, call } = await setup(t);
  await Promise.all([1, 2, 3].map((id) => call('PUT', `/${id}`, { assigned_to: 'Ana' })));
  await Slack.flushAll();
  assert.strictEqual(sent.length, 3);
  assert.ok(sent.every((m) => !m.text.includes('También')), 'con un solo responsable no se menciona a nadie más');
  assert.deepStrictEqual(sent.map((m) => m.text.match(/tickets\/(\d)$/)[1]).sort(), ['1', '2', '3']);
});

test('no avisa: edición sin cambio de responsable, desasignado enseguida, cerrado', async (t) => {
  const { Slack, call } = await setup(t);
  await call('PUT', '/1', { name: 'otro' });
  await call('PUT', '/1', { name: 'otro', assigned_to: 'Luis' });
  await call('PUT', '/2', { assigned_to: 'Luis, Ana' });
  await call('PUT', '/2', { assigned_to: 'Luis' });
  await call('PATCH', '/3/status', { status: 'CLOSED', assigned_to: 'Ana' });
  await Slack.flushAll();
  assert.strictEqual(sent.length, 0);
});

test('ticket compartido: cada persona ve a las demás, no a sí misma', async (t) => {
  const { Slack, call } = await setup(t);
  await call('POST', '', { name: 'Nuevo', store_id: 's1', task_type: 'CONSULTA', assigned_to: 'Ana, Luis, Jefe' });
  await Slack.flushAll();
  const line = Object.fromEntries(sent.map((m) => [m.channel, m.text.match(/También está asignado a (.+) para/)[1]]));
  assert.deepStrictEqual(line, {
    'U-ana@enova.agency': 'Luis y Jefe',
    'U-luis@enova.agency': 'Ana y Jefe',
    'U-jefe@enova.agency': 'Ana y Luis'
  });
});

test('asignarse un ticket a uno mismo también avisa', async (t) => {
  const { Slack, call } = await setup(t);
  await call('PUT', '/1', { assigned_to: 'Luis, Jefe' });
  await Slack.flushAll();
  assert.deepStrictEqual(sent.map((m) => m.channel), ['U-jefe@enova.agency']);
});

test('también avisa al crear un ticket ya asignado', async (t) => {
  const { Slack, call } = await setup(t);
  assert.strictEqual(await call('POST', '', { name: 'Nuevo', store_id: 's1', task_type: 'CONSULTA', assigned_to: 'Ana' }), 201);
  await Slack.flushAll();
  assert.strictEqual(sent.length, 1);
});

test('si Slack falla, el ticket se asigna igual y queda en el historial', async (t) => {
  const { db, Slack, call } = await setup(t);
  slack.lookupError = 'users_not_found';
  assert.strictEqual(await call('PUT', '/1', { assigned_to: 'Ana' }), 200);
  await Slack.flushAll();
  assert.strictEqual(db.tables.tickets[0].assigned_to, 'Ana');
  const log = db.tables.audit_logs.find((l) => l.action === 'AVISO_SLACK_FALLIDO');
  assert.match(log.details, /Ana.*no existe en Slack/);
});

test('sin SLACK_BOT_TOKEN no hace nada', async (t) => {
  const { Slack, call } = await setup(t, null);
  await call('PUT', '/1', { assigned_to: 'Ana' });
  await Slack.flushAll();
  assert.strictEqual(sent.length, 0);
});
