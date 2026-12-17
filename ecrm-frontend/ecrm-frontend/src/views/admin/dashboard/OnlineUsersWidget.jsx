import React, { useSyncExternalStore } from 'react';
import { getPresence, subscribePresence } from '../../../utils/presence';
import './onlineUsers.css';

// Tablero de luces: por cada persona del equipo, luz roja OFF y luz verde ON. Cambia en tiempo real.
const OnlineUsersWidget = () => {
  const { users, connected } = useSyncExternalStore(subscribePresence, getPresence);
  const online = users.filter((u) => u.online).length;

  return (
    <div className="online-win">
      <div className="online-win__title">
        <span>USUARIOS_ONLINE</span>
        <span>{connected ? `${online}/${users.length}` : '--'}</span>
      </div>
      {users.length === 0 ? (
        <div className="online-board is-empty">Conectando...</div>
      ) : (
        <ul className={`online-board${connected ? '' : ' is-lost'}`}>
          {users.map((u) => {
            const on = connected && u.online;
            const off = connected && !u.online;
            const label = connected ? (on ? 'en línea' : 'desconectado') : 'sin datos';
            return (
              <li key={u.id} title={`${u.name}: ${label}`} aria-label={`${u.name}: ${label}`}>
                <span className="online-plate is-name">{u.name}</span>
                <span className="online-plate">OFF</span>
                <span className={`online-lamp is-red${off ? ' is-lit' : ''}`} />
                <span className="online-plate">ON</span>
                <span className={`online-lamp is-green${on ? ' is-lit' : ''}`} />
              </li>
            );
          })}
        </ul>
      )}
      {!connected && users.length > 0 && <div className="online-win__lost">Sin conexión con el servidor. Reintentando...</div>}
    </div>
  );
};

export default OnlineUsersWidget;
