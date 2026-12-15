import React, { useEffect, useState } from 'react';
import crmApi from '../../api/crmApi';

// Panel de Control (solo super admin): botones que cambian cómo ve el CRM el resto del equipo.
// Para sumar un botón nuevo: agregar su ruta en ecrm-backend/src/routes/control.js y una tarjeta aquí.

const formatDate = (iso) => {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
};

function ControlCard({ title, description, active, busy, onLabel, offLabel, onToggle, footer }) {
  return (
    <div className="crm-card-paper" style={{
      display: 'flex', flexDirection: 'column', gap: '14px', width: '340px', maxWidth: '100%',
      borderColor: active ? '#111' : undefined, boxShadow: active ? '6px 6px 0 #FFD700' : undefined
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
        <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 900 }}>{title}</h2>
        <span style={{
          fontSize: '11px', fontWeight: 900, padding: '3px 8px', borderRadius: '999px', border: '2px solid #111',
          backgroundColor: active ? '#FFD700' : '#fff'
        }}>{active ? 'ACTIVO' : 'APAGADO'}</span>
      </div>
      <p style={{ margin: 0, fontSize: '13px', color: '#555' }}>{description}</p>
      <button
        type="button" disabled={busy} onClick={onToggle} aria-pressed={active}
        className="crm-btn-black"
        style={{
          padding: '14px', fontSize: '15px', fontWeight: 900, cursor: busy ? 'wait' : 'pointer',
          backgroundColor: active ? '#fff' : '#111', color: active ? '#111' : '#FFD700', border: '2px solid #111'
        }}
      >
        {busy ? 'Guardando…' : active ? offLabel : onLabel}
      </button>
      {footer && <div style={{ fontSize: '11px', color: '#888' }}>{footer}</div>}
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

  const toggleMaintenance = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await crmApi.put('/control/maintenance', { active: !maintenance?.active });
      setMaintenance(res.data?.data?.maintenance || { active: false });
    } catch (err) {
      setError(err.response?.data?.error || 'No se pudo guardar el cambio.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <div>
        <h1 className="crm-main-title" style={{ margin: 0, border: 'none' }}>Panel de Control</h1>
        <p style={{ margin: '6px 0 0', color: '#666', fontSize: '13px' }}>
          Botones que cambian lo que ve el equipo. Solo visible para super admin. Cada cambio queda en la auditoría.
        </p>
      </div>

      {loading && <div className="crm-card-paper">Cargando…</div>}
      {error && <div className="crm-card-paper" style={{ color: '#dc2626' }}>{error}</div>}

      {!loading && maintenance && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '20px' }}>
          <ControlCard
            title="🛠️ Día de Mantenimiento"
            description="Reporte y mantenimiento quincenal de las webs. En Inicio, el recuadro de tickets asignados del equipo pasa a segundo plano. Es solo visual: los tickets se siguen viendo y abriendo."
            active={maintenance.active}
            busy={busy}
            onLabel="Activar por hoy"
            offLabel="Desactivar"
            onToggle={toggleMaintenance}
            footer={maintenance.active
              ? `Activo el ${formatDate(maintenance.date)}${maintenance.updated_by ? ` por ${maintenance.updated_by}` : ''}. Se apaga solo a medianoche (hora de Lima).`
              : 'Se apaga solo a medianoche (hora de Lima).'}
          />
        </div>
      )}
    </div>
  );
}

export default ControlPanel;
