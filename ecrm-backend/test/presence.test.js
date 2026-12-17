const test = require('node:test');
const assert = require('node:assert');
const jwt = require('jsonwebtoken');
const { createFakeDb, mockModule, resetSrcCache } = require('./helpers/fakeDb');

process.env.JWT_SECRET = 'x';
process.env.API_KEY = 'k';

function load() {
  resetSrcCache();
  mockModule('config/db.js', createFakeDb({
    users: [
      { id: 2, name: 'Marleny', email: 'm@enova.agency', password: 'hash', role: 'admin' },
      { id: 1, name: 'Ana', email: 'a@enova.agency', password: 'hash', role: 'Super Admin' },
      { id: 3, name: 'Cliente', email: 'c@x.com', password: 'hash', role: 'client' }
    ]
  }));
  return require('../src/realtime/presenceSocket');
}
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

test('presencia: varias pestañas, recarga sin parpadeo y desconexión', async () => {
  const { createPresence } = load();
  const sent = [];
  const p = createPresence({ publish: (u) => sent.push(u), graceMs: 30 });
  const state = () => Object.fromEntries(sent.at(-1).map((u) => [u.name, u.online]));

  await p.join(2);
  await p.join(2); // segunda pestaña
  assert.deepStrictEqual(state(), { Ana: false, Marleny: true });

  p.leave(2);
  await wait(60);
  assert.strictEqual(state().Marleny, true, 'sigue con una pestaña abierta');

  p.leave(2); // recarga: sale y vuelve enseguida
  await p.join(2);
  await wait(60);
  assert.ok(sent.every((u) => u.find((x) => x.name === 'Marleny').online));

  p.leave(2);
  await wait(60);
  assert.strictEqual(state().Marleny, false);
});

test('presencia: solo equipo, y solo viajan id, nombre y estado', async () => {
  const { createPresence, staffFromToken } = load();
  let users;
  await createPresence({ publish: (u) => { users = u; } }).join(1);
  assert.deepStrictEqual(users, [{ id: '1', name: 'Ana', online: true }, { id: '2', name: 'Marleny', online: false }]);

  const sign = (data, key = 'x') => jwt.sign(data, key);
  assert.strictEqual(staffFromToken(sign({ id: 2, role: 'admin' })).id, 2);
  assert.throws(() => staffFromToken(sign({ id: 3, role: 'client' })));
  assert.throws(() => staffFromToken(sign({ id: 2, role: 'admin' }, 'otra')));
  assert.throws(() => staffFromToken(undefined));
});
