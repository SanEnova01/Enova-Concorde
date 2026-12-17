const jwt = require('jsonwebtoken');
const db = require('../config/db');
const { JWT_SECRET, isStaffRole } = require('../config/security');

// ==========================================
// USUARIOS EN LÍNEA (panel de luces de Inicio)
// - Está en línea quien tiene Concorde abierto en al menos una pestaña, en cualquier página.
// - Solo equipo (admin y super admin). Los clientes ni aparecen ni pueden conectarse.
// - Vive en memoria: no guarda nada en la base de datos.
// ==========================================
const GRACE_MS = 5000; // recargar la página no debe apagar y prender la luz

async function loadStaff() {
  const users = await db('users').select('id', 'name', 'role');
  return users
    .filter((u) => isStaffRole(u.role))
    .map((u) => ({ id: String(u.id), name: String(u.name || '').trim() || 'Sin nombre' }))
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));
}

function createPresence({ publish, loadUsers = loadStaff, graceMs = GRACE_MS }) {
  const online = new Map(); // id -> { tabs, timer }

  const broadcast = async () => {
    try {
      const users = await loadUsers();
      publish(users.map((u) => ({ ...u, online: online.has(u.id) })));
    } catch (err) {
      console.error('[PRESENCIA] No se pudo actualizar:', err.message);
    }
  };

  const join = (userId) => {
    const id = String(userId);
    const entry = online.get(id) || { tabs: 0, timer: null };
    clearTimeout(entry.timer);
    entry.timer = null;
    entry.tabs += 1;
    online.set(id, entry);
    return broadcast();
  };

  const leave = (userId) => {
    const id = String(userId);
    const entry = online.get(id);
    if (!entry) return;
    entry.tabs -= 1;
    if (entry.tabs > 0) return;
    clearTimeout(entry.timer);
    entry.timer = setTimeout(() => {
      online.delete(id);
      broadcast();
    }, graceMs);
    entry.timer.unref?.();
  };

  return { join, leave, ids: () => new Set(online.keys()) };
}

// Valida el token de la conexión. Devuelve el usuario o lanza un error.
function staffFromToken(token) {
  const user = jwt.verify(String(token || ''), JWT_SECRET);
  if (!isStaffRole(user.role) || user.id === undefined) throw new Error('Sin permiso');
  return user;
}

let presence = null;
const onlineIds = () => (presence ? presence.ids() : new Set());

function attachPresence(io) {
  const channel = io.of('/presence');
  presence = createPresence({ publish: (users) => channel.emit('presence', users) });

  channel.use((socket, next) => {
    try {
      socket.data.user = staffFromToken(socket.handshake.auth?.token);
      next();
    } catch (err) {
      next(new Error('No autorizado'));
    }
  });

  channel.on('connection', (socket) => {
    const { id, exp } = socket.data.user;
    // Al vencer la sesión deja de contar como en línea
    const expiry = exp ? setTimeout(() => socket.disconnect(true), Math.max(0, exp * 1000 - Date.now())) : null;
    expiry?.unref?.();
    presence.join(id);
    socket.on('disconnect', () => {
      clearTimeout(expiry);
      presence.leave(id);
    });
  });
}

module.exports = { attachPresence, createPresence, staffFromToken, loadStaff, onlineIds };
