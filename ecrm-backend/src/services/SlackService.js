const db = require('../config/db');
const { ALLOWED_ORIGINS, isAllowedOrigin, isStaffRole } = require('../config/security');
const { logActivity } = require('./AuditLogService');

// ==========================================
// AVISOS DE ASIGNACIÓN POR SLACK (mensaje directo del bot "Concorde")
// - Necesita la variable SLACK_BOT_TOKEN. Sin ella no hace nada.
// - A cada persona se la busca en Slack por su correo de Concorde (users.email).
// - Un mensaje por ticket. Se espera unos segundos antes de enviar, por si la asignación se deshace.
// - Nunca bloquea ni hace fallar la asignación.
// ==========================================
const API = 'https://slack.com/api';
const GROUP_MS = 8000;
const BETWEEN_MS = 1000; // Slack admite cerca de 1 mensaje por segundo por conversación
const DONE = ['CLOSED', 'RESOLVED'];
const PRIORITY = { LOW: '🟢 Baja', MEDIUM: '🟡 Media', HIGH: '🟠 Alta', CRITICAL: '🔴 Crítica' };

// En el registro de Railway se ve al arrancar si los avisos están activos (nunca el token)
console.log(process.env.SLACK_BOT_TOKEN
  ? '[SLACK] Avisos de asignación activos.'
  : '[SLACK] Avisos apagados: este servicio no tiene la variable SLACK_BOT_TOKEN.');

const pending = new Map(); // nombre -> { name, baseUrl, req, ids, timer }
const slackIds = new Map(); // correo -> id de Slack

const clean = (v) => String(v || '').trim();
const same = (a, b) => clean(a).toLowerCase() === clean(b).toLowerCase();
const names = (v) => String(v || '').split(',').map(clean).filter(Boolean);
const escape = (v) => String(v || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

async function callSlack(method, params, retry = true) {
  const r = await fetch(`${API}/${method}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.SLACK_BOT_TOKEN}`,
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: new URLSearchParams(params),
    signal: AbortSignal.timeout(10000)
  });
  if (r.status === 429 && retry) {
    const wait = Math.min(Number(r.headers.get('retry-after')) || 1, 30);
    await new Promise((done) => setTimeout(done, wait * 1000));
    return callSlack(method, params, false);
  }
  const json = await r.json().catch(() => ({}));
  if (!json.ok) throw new Error(json.error || `HTTP ${r.status}`);
  return json;
}

async function slackIdFor(email) {
  if (!slackIds.has(email)) {
    const { user } = await callSlack('users.lookupByEmail', { email });
    slackIds.set(email, user.id);
  }
  return slackIds.get(email);
}

// "Luis" · "Luis y Ana" · "Luis, Ana y Jefe"
const joinNames = (list) => (list.length > 1 ? `${list.slice(0, -1).join(', ')} y ${list[list.length - 1]}` : list[0] || '');

// Contenido del mensaje. Para cambiar qué datos se muestran, solo hay que tocar esta función.
function buildMessage(ticket, storeName, baseUrl, recipient) {
  const others = names(ticket.assigned_to).filter((n) => !same(n, recipient)).map(escape);
  const title = [ticket.serial_number || `#${ticket.id}`, ticket.name].filter(Boolean).map(escape).join(' · ');
  return [
    'Concorde te asignó un ticket:',
    `*${title}*`,
    `Tienda: ${escape(storeName || ticket.store_id || 'Sin tienda')}`,
    `Prioridad: ${PRIORITY[String(ticket.priority || '').toUpperCase()] || PRIORITY.MEDIUM}`,
    others.length ? `También está asignado a ${joinNames(others)} para el trabajo en conjunto.` : null,
    `Ver detalles: ${baseUrl}/admin/tickets/${ticket.id}`
  ].filter(Boolean).join('\n');
}

async function flush(key) {
  const item = pending.get(key);
  if (!item) return;
  pending.delete(key);
  clearTimeout(item.timer);
  try {
    // Se relee de la BD: si en esos segundos se quitó la asignación o se cerró el ticket, no se avisa
    const rows = await db('tickets').whereIn('id', [...item.ids]);
    const tickets = rows.filter((t) => names(t.assigned_to).some((n) => same(n, item.name))
      && !DONE.includes(String(t.status || '').toUpperCase()));
    if (!tickets.length) return;

    const user = (await db('users').select('name', 'email', 'role')).find((u) => same(u.name, item.name) && isStaffRole(u.role));
    if (!user?.email) throw new Error('no tiene correo en Concorde');

    const stores = await db('stores').whereIn('id', [...new Set(tickets.map((t) => t.store_id).filter(Boolean))]).select('id', 'name');
    const storeNames = Object.fromEntries(stores.map((s) => [s.id, s.name]));

    const channel = await slackIdFor(clean(user.email).toLowerCase());
    for (const [i, t] of tickets.entries()) {
      if (i) await new Promise((done) => setTimeout(done, BETWEEN_MS));
      await callSlack('chat.postMessage', {
        channel,
        text: buildMessage(t, storeNames[t.store_id], item.baseUrl, item.name),
        unfurl_links: 'false'
      });
      console.log(`[SLACK] Aviso enviado a ${item.name}: ${t.serial_number || t.id}`);
    }
  } catch (err) {
    const reason = err.message === 'users_not_found' ? 'su correo de Concorde no existe en Slack' : err.message;
    console.error(`[SLACK] No se pudo avisar a ${item.name}: ${reason}`);
    // Queda en el historial del super admin para saber a quién corregirle el correo
    await logActivity(item.req, 'AVISO_SLACK_FALLIDO', `No se pudo avisar a ${item.name} por Slack: ${reason}`);
  }
}

/**
 * Avisa a las personas que se acaban de AGREGAR a un ticket (no a quien ya estaba). Asignarse uno mismo también avisa.
 * @param {object} req petición (desde qué dominio se asigna)
 * @param {object} ticket ticket ya guardado
 * @param {string} before responsables antes del cambio
 */
function notifyAssignment(req, ticket, before = '') {
  if (!process.env.SLACK_BOT_TOKEN || !ticket) return;
  if (DONE.includes(String(ticket.status || '').toUpperCase())) return;
  const previous = names(before);
  const origin = req.headers?.origin;
  const baseUrl = (origin && isAllowedOrigin(origin) ? origin : ALLOWED_ORIGINS[0]).replace(/\/+$/, '');

  names(ticket.assigned_to)
    .filter((n) => !previous.some((p) => same(p, n)))
    .forEach((name) => {
      const key = name.toLowerCase();
      const item = pending.get(key) || { name, baseUrl, req, ids: new Set() };
      item.ids.add(ticket.id);
      clearTimeout(item.timer);
      item.timer = setTimeout(() => flush(key), GROUP_MS);
      item.timer.unref?.();
      pending.set(key, item);
    });
}

const flushAll = () => Promise.all([...pending.keys()].map(flush));

module.exports = { notifyAssignment, buildMessage, flushAll };
