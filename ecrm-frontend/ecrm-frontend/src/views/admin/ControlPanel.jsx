import React, { useEffect, useState } from 'react';
import crmApi from '../../api/crmApi';

// Panel de Control (solo super admin, dentro del modal de Configuración): botones que cambian
// lo que ve el equipo. Para sumar uno nuevo: su ruta en ecrm-backend/src/routes/control.js y una tarjeta aquí.

const MAX_DAYS = 31; // mismo tope que el backend

const limaToday = () => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit'
}).format(new Date());

const addDays = (iso, days) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

const formatDay = (iso) => {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
};

function MaintenanceCard({ maintenance, busy, onSave }) {
  const today = limaToday();
  const [until, setUntil] = useState(maintenance.until || today);
  const active = maintenance.active;
  const changed = active && until !== maintenance.until;
  const valid = until >= today && until <= addDays(today, MAX_DAYS);

  return (
    <div style={{
      border: '2px solid #111', borderRadius: '8px', padding: '18px', backgroundColor: '#fff',
      display: 'flex', flexDirection: 'column', gap: '14px',
      boxShadow: active ? '5px 5px 0 #FFD700' : 'none'
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
        <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 900 }}>🛠️ Día de Mantenimiento</h3>
        <span style={{
          fontSize: '11px', fontWeight: 900, padding: '3px 8px', borderRadius: '999px', border: '2px solid #111',
          backgroundColor: active ? '#FFD700' : '#fff', flexShrink: 0
        }}>{active ? `HASTA EL ${formatDay(maintenance.until)}` : 'APAGADO'}</span>
      </div>
      <p style={{ margin: 0, fontSize: '13px', color: '#555' }}>
        Reporte y mantenimiento quincenal de las webs. En Inicio, el recuadro de tickets asignados queda tachado
        con el aviso. Es solo visual: los tickets se siguen viendo y abriendo.
      </p>

      <label style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '12px', fontWeight: 700 }}>
        Activo hasta el día (inclusive)
        <input
          type="date" className="crm-input-text" value={until} min={today} max={addDays(today, MAX_DAYS)}
          disabled={busy} onChange={(e) => setUntil(e.target.value)} style={{ maxWidth: '200px' }}
        />
        <span style={{ fontWeight: 400, color: '#888' }}>
          Se apaga solo al terminar ese día (hora de Lima). Máximo {MAX_DAYS} días.
        </span>
      </label>

      <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
        {!active && (
          <button type="button" className="crm-btn-black" disabled={busy || !valid}
            onClick={() => onSave({ active: true, until })}
            style={{ padding: '12px 18px', fontWeight: 900, color: '#FFD700', opacity: valid ? 1 : 0.5 }}>
            {busy ? 'Guardando…' : `Activar hasta el ${formatDay(until)}`}
          </button>
        )}
        {active && (
          <>
            <button type="button" className="crm-btn-black" disabled={busy || !changed || !valid}
              onClick={() => onSave({ active: true, until })}
              style={{ padding: '12px 18px', fontWeight: 900, opacity: changed && valid ? 1 : 0.4 }}>
              Cambiar fecha límite
            </button>
            <button type="button" className="crm-btn-border" disabled={busy}
              onClick={() => onSave({ active: false })}
              style={{ padding: '12px 18px', fontWeight: 900 }}>
              {busy ? 'Guardando…' : 'Desactivar ahora'}
            </button>
          </>
        )}
      </div>

      {active && maintenance.updated_by && (
        <div style={{ fontSize: '11px', color: '#888' }}>Último cambio: {maintenance.updated_by}</div>
      )}
    </div>
  );
}

function ControlPanel() {
  const [maintenance, setMaintenance] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    crmApi.get('/control/status')
      .then(res => setMaintenance(res.data?.data?.maintenance || { active: false }))
      .catch(err => setError(err.response?.data?.error || 'No se pudo cargar el Panel de Control.'))
      .finally(() => setLoading(false));
  }, []);

  const saveMaintenance = async (body) => {
    setBusy(true);
    setError('');
    try {
      const res = await crmApi.put('/control/maintenance', body);
      setMaintenance(res.data?.data?.maintenance || { active: false });
    } catch (err) {
      setError(err.response?.data?.error || 'No se pudo guardar el cambio.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      <p style={{ margin: 0, color: '#666', fontSize: '13px' }}>
        Botones que cambian lo que ve el equipo. Cada cambio queda en la auditoría.
      </p>
      {loading && <div>Cargando…</div>}
      {error && <div style={{ color: '#dc2626', fontSize: '13px', fontWeight: 700 }}>{error}</div>}
      {!loading && maintenance && (
        <MaintenanceCard
          key={`${maintenance.active}-${maintenance.until}`}
          maintenance={maintenance} busy={busy} onSave={saveMaintenance}
        />
      )}
    </div>
  );
}

export default ControlPanel;
