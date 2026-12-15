import React, { useEffect, useState } from 'react';
import crmApi from '../api/crmApi';
import { startVisiblePolling } from '../utils/visiblePolling';

// Franja amarilla y negra del Día de Mantenimiento (se prende en Configuración → Panel de Control).
// Solo visual: avisa al equipo hasta qué fecha se postergan los tickets.
const formatDay = (iso) => iso.split('-').reverse().join('/');

function MaintenanceBanner() {
  const [maintenance, setMaintenance] = useState(null);

  useEffect(() => {
    const load = () => crmApi.get('/control/status')
      .then(res => setMaintenance(res.data?.data?.maintenance || null))
      .catch(() => {});
    load();
    return startVisiblePolling(load, 60000);
  }, []);

  if (!maintenance?.active) return null;

  return (
    <div role="status" style={{
      width: '100%', boxSizing: 'border-box', border: '3px solid #111', padding: '6px',
      background: 'repeating-linear-gradient(45deg, #FFD700 0 14px, #111 14px 28px)'
    }}>
      <div style={{
        backgroundColor: '#FFD700', border: '3px solid #111', padding: '10px 16px', color: '#111',
        display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px', flexWrap: 'wrap', textAlign: 'center'
      }}>
        <span style={{ fontWeight: 900, fontSize: '17px', letterSpacing: '1px' }}>🛠️ DÍA DE MANTENIMIENTO</span>
        <span style={{ fontWeight: 800, fontSize: '14px' }}>
          Postergar tickets hasta el {formatDay(maintenance.until)}
        </span>
      </div>
    </div>
  );
}

export default MaintenanceBanner;
