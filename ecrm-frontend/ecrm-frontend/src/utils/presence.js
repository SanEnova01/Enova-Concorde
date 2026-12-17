import { io } from 'socket.io-client';
import crmApi from '../api/crmApi';

// Usuarios en línea: una sola conexión para toda la app (no se corta al cambiar de página).
let socket = null;
let socketToken = null;
let state = { users: [], connected: false };
const listeners = new Set();

const update = (change) => {
  state = { ...state, ...change };
  listeners.forEach((fn) => fn());
};

export function syncPresence(active) {
  const token = active ? localStorage.getItem('crm_token') : null;
  if (token === socketToken) return;
  socket?.disconnect();
  socket = null;
  socketToken = token;
  if (!token) {
    update({ users: [], connected: false });
    return;
  }
  const backendUrl = (crmApi.defaults.baseURL || '').replace(/\/api\/?$/, '') || window.location.origin;
  socket = io(`${backendUrl}/presence`, { auth: { token } });
  socket.on('presence', (users) => update({ users, connected: true }));
  socket.on('disconnect', () => update({ connected: false }));
}

// Para useSyncExternalStore
export const subscribePresence = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
export const getPresence = () => state;
