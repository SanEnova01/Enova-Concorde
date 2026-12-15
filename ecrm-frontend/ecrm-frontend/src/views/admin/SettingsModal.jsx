import React, { useEffect, useState } from 'react';
import ControlPanel from './ControlPanel';
import SettingsView from './SettingsView';

// Configuración (solo super admin): un modal con dos pestañas, Panel de Control y Ajustes del sistema.
const TABS = [
  { id: 'panel', label: 'Panel de Control' },
  { id: 'ajustes', label: 'Ajustes' }
];

function SettingsModal({ onClose }) {
  const [tab, setTab] = useState('panel');

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [onClose]);

  return (
    <div className="crm-modal-mask" onClick={onClose}>
      <div
        className="crm-modal-content" role="dialog" aria-modal="true" aria-label="Configuración"
        onClick={(e) => e.stopPropagation()}
        style={{ width: '760px', maxWidth: 'calc(100vw - 32px)', maxHeight: 'calc(100vh - 48px)', display: 'flex', flexDirection: 'column', padding: 0 }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', padding: '18px 22px 0' }}>
          <h2 style={{ margin: 0, fontSize: '20px', fontWeight: 900 }}>Configuración</h2>
          <button type="button" onClick={onClose} aria-label="Cerrar"
            style={{ border: '2px solid #111', background: '#fff', borderRadius: '6px', width: '32px', height: '32px', fontWeight: 900, cursor: 'pointer' }}>
            ✕
          </button>
        </div>
        <div role="tablist" style={{ display: 'flex', gap: '6px', padding: '14px 22px 0', borderBottom: '2px solid #111' }}>
          {TABS.map((t) => (
            <button
              key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
              style={{
                padding: '8px 14px', fontWeight: 800, fontSize: '13px', cursor: 'pointer',
                border: '2px solid #111', borderBottom: 'none', borderRadius: '6px 6px 0 0', marginBottom: '-2px',
                backgroundColor: tab === t.id ? '#111' : '#fff', color: tab === t.id ? '#FFD700' : '#111'
              }}
            >{t.label}</button>
          ))}
        </div>
        <div style={{ padding: '18px 22px 22px', overflowY: 'auto' }}>
          {tab === 'panel' ? <ControlPanel /> : <SettingsView embedded />}
        </div>
      </div>
    </div>
  );
}

export default SettingsModal;
