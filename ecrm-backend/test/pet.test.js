const test = require('node:test');
const assert = require('node:assert');
const { createFakeDb, mockModule } = require('./helpers/fakeDb');

process.env.JWT_SECRET = 'x';
process.env.API_KEY = 'k';

const db = createFakeDb({ app_settings: [], tickets: [], system_alerts: [] });
const aiCalls = [];
let aiResponse = { reply: 'Hola equipo, todo en orden ✈️', mood: 'celebrate', action: 'none' };
let aiFails = false;
mockModule('config/db.js', db);
mockModule('ai/models.js', {
  hasAiKey: () => true,
  generateJSON: async (opts) => {
    aiCalls.push(opts);
    if (aiFails) throw new Error('429 rate limit');
    return { data: opts.validate(aiResponse) };
  },
  generateWithTools: async (opts) => {
    aiCalls.push(opts);
    if (aiFails) throw new Error('429 rate limit');
    return { data: opts.validate(aiResponse), toolCalls: [] };
  }
});
const SettingsService = require('../src/services/SettingsService');
const PetService = require('../src/services/PetService');

const user = { id: 7, name: 'Ana Pérez', email: 'ana@enova', role: 'admin' };
const setSetting = async (key, value) => { await SettingsService.set(key, value, 'test'); };

test('configuración por defecto: asistente e IA encendidos', async () => {
  const cfg = await PetService.getConfig();
  assert.strictEqual(cfg.enabled, true);
  assert.strictEqual(cfg.ai_enabled, true);
  assert.deepStrictEqual(cfg.actions, { alerts: true, chat: true });
});

test('ajustes: valida tipos, opciones y rangos', async () => {
  await assert.rejects(() => SettingsService.set('pet_ai_model', 'modelo/inventado', 't'), /Opción no válida/);
  await assert.rejects(() => SettingsService.set('pet_ai_daily_limit', 9999, 't'), /máximo/i);
  await assert.rejects(() => SettingsService.set('pet_custom_instructions', 'x'.repeat(3001), 't'), /3000/);
  await assert.rejects(() => SettingsService.set('pet_enabled', 'si', 't'), /true o false/);
  assert.strictEqual(await SettingsService.set('pet_proactive_minutes', '15', 't'), 15);
});

test('chat con IA: usa el modelo y la personalidad de Configuración y los datos reales', async () => {
  await setSetting('pet_ai_model', 'anthropic/claude-haiku-5.5');
  await setSetting('pet_personality', 'directo');
  await setSetting('pet_custom_instructions', 'Habla como piloto');
  const r = await PetService.talk({ user, message: '¿cómo vamos?', mode: 'chat' });
  assert.strictEqual(r.source, 'ai');
  assert.strictEqual(r.mood, 'celebrate');
  const call = aiCalls.at(-1);
  assert.strictEqual(call.model, 'anthropic/claude-haiku-5.5');
  assert.match(call.system, /M\.A\.C\.H\.2[\s\S]*directo/);
  assert.match(call.system, /Habla como piloto/);
  assert.match(call.system, /contacto con Santiago por Slack/, 'las instrucciones salen de src/ai/mach2.md');
  assert.match(call.prompt, /tickets_abiertos/);
  assert.match(call.prompt, /¿cómo vamos\?/);
});

test('respuesta de la IA fuera de formato se corrige (mood desconocido, texto largo)', () => {
  const r = PetService.validateReply({ reply: 'x'.repeat(5000), mood: 'enojado' });
  assert.strictEqual(r.reply.length, 1600);
  assert.strictEqual(r.mood, 'talking');
  assert.throws(() => PetService.validateReply({ reply: '  ' }));
});

test('chat: recuerda la conversación previa, recortada', async () => {
  const history = Array.from({ length: 20 }, (_, i) => ({ from: i % 2 ? 'pet' : 'user', text: `mensaje-${i}-` + 'x'.repeat(2000) }));
  await PetService.talk({ user, message: '¿y ese ticket?', mode: 'chat', history });
  const { prompt } = aiCalls.at(-1);
  assert.match(prompt, /mensaje-19-/);
  assert.doesNotMatch(prompt, /mensaje-11-/);
  assert.ok(prompt.length < 8000);
  await PetService.talk({ user, message: 'hola', mode: 'chat', history: 'no es una lista' });
  assert.doesNotMatch(aiCalls.at(-1).prompt, /CONVERSACIÓN PREVIA/);
});

test('enlaza solo los tickets mencionados que existen', async () => {
  db.tables.tickets.push({ id: 'uuid-1', serial_number: 'SOP-2026-0042' });
  aiResponse = { reply: 'Mira SOP-2026-0042 y SOP-2026-9999', mood: 'talking' };
  const r = await PetService.talk({ user, message: 'tickets', mode: 'chat' });
  assert.deepStrictEqual(r.tickets, { 'SOP-2026-0042': 'uuid-1' });
  db.tables.tickets.pop();
});

test('personalidad antigua guardada en la base ("divertido") usa la nueva por defecto', async () => {
  db.tables.app_settings = db.tables.app_settings.filter((r) => r.key !== 'pet_personality').concat({ key: 'pet_personality', value: 'divertido' });
  await setSetting('pet_proactive_minutes', 20); // limpia el caché
  assert.strictEqual((await PetService.getConfig()).personality, 'copiloto');
});

test('si la IA falla, responde con frases fijas en vez de romperse', async () => {
  aiFails = true;
  const r = await PetService.talk({ user, message: 'hola', mode: 'chat' });
  aiFails = false;
  assert.strictEqual(r.source, 'fallback');
  assert.ok(r.reply.length > 0);
});

test('IA apagada en Configuración: no llama a la IA', async () => {
  await setSetting('pet_ai_enabled', false);
  const antes = aiCalls.length;
  const r = await PetService.talk({ user, message: 'hola', mode: 'chat' });
  assert.strictEqual(r.source, 'fallback');
  assert.strictEqual(aiCalls.length, antes);
  await setSetting('pet_ai_enabled', true);
});

test('límite diario por persona: al llegar al tope deja de usar IA', async () => {
  await setSetting('pet_ai_daily_limit', 2);
  PetService._usage.clear();
  const otro = { id: 99, name: 'Luis' };
  const a = await PetService.talk({ user: otro, message: '1' });
  const b = await PetService.talk({ user: otro, message: '2' });
  const c = await PetService.talk({ user: otro, message: '3' });
  assert.deepStrictEqual([a.source, b.source, c.source], ['ai', 'ai', 'fallback']);
  assert.strictEqual(c.limit_reached, true);
});

test('chat desactivado o asistente apagado → error claro', async () => {
  await setSetting('pet_action_chat', false);
  assert.strictEqual((await PetService.talk({ user, message: 'hola', mode: 'chat' })).status, 403);
  await setSetting('pet_action_chat', true);
  await setSetting('pet_enabled', false);
  assert.strictEqual((await PetService.talk({ user, message: '', mode: 'tip' })).status, 403);
  await setSetting('pet_enabled', true);
  assert.strictEqual((await PetService.talk({ user, message: '   ', mode: 'chat' })).status, 400);
});
