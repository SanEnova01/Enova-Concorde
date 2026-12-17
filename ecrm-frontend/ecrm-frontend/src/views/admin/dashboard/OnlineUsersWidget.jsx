import React, { useSyncExternalStore } from 'react';
import { getPresence, subscribePresence } from '../../../utils/presence';
import './onlineUsers.css';

// Solo el primer nombre; si dos personas lo comparten, se agrega la inicial del apellido ("Ana L.")
const shortNames = (users) => {
  const parts = users.map((u) => u.name.trim().split(/\s+/));
  const count = {};
  parts.forEach(([first]) => { count[first.toLowerCase()] = (count[first.toLowerCase()] || 0) + 1; });
  return parts.map(([first, second]) => (count[first.toLowerCase()] > 1 && second ? `${first} ${second[0].toUpperCase()}.` : first));
};

// Tablero de luces: por cada persona del equipo, luz roja OFF y luz verde ON. Cambia en tiempo real.
const OnlineUsersWidget = () => {
  const { users, connected } = useSyncExternalStore(subscribePresence, getPresence);
  const online = users.filter((u) => u.online).length;
  const names = shortNames(users);

  return (
    <div className="online-win">
      <div className="online-win__title">
        <span>USUARIOS_ONLINE</span>
        <span>{connected ? `${online}/${users.length}` : '--'}</span>
      </div>
      <div className="online-win__body">
      {users.length === 0 ? (
        <div className="online-board is-empty">Conectando...</div>
      ) : (
        <ul className={`online-board${connected ? '' : ' is-lost'}`}>
          {users.map((u, i) => {
            const on = connected && u.online;
            const off = connected && !u.online;
            const label = connected ? (on ? 'en línea' : 'desconectado') : 'sin datos';
            return (
              <li key={u.id} title={`${u.name}: ${label}`} aria-label={`${u.name}: ${label}`}>
                <span className="online-name">{names[i]}</span>
                <span className="online-plate">OFF</span>
                <span className={`online-lamp is-red${off ? ' is-lit' : ''}`} />
                <span className="online-plate">ON</span>
                <span className={`online-lamp is-green${on ? ' is-lit' : ''}`} />
              </li>
            );
          })}
        </ul>
      )}
      </div>
      {!connected && users.length > 0 && <div className="online-win__lost">Sin conexión con el servidor. Reintentando...</div>}
    </div>
  );
};

export default OnlineUsersWidget;
