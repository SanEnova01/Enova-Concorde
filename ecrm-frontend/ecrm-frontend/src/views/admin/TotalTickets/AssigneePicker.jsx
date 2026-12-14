import React, { useEffect, useRef, useState } from 'react';

const toNames = (value) => String(value || '').split(',').map(s => s.trim()).filter(Boolean);
const PANEL_WIDTH = 230;
const PANEL_HEIGHT = 300;

// Responsables de un ticket, editables desde la lista. Nada se guarda hasta pulsar "Guardar".
// El panel usa position: fixed porque la tabla tiene scroll propio y lo recortaría.
function AssigneePicker({ value, adminUsers, label, onSave }) {
  const [panel, setPanel] = useState(null); // { top, left } cuando está abierto
  const [draft, setDraft] = useState([]);
  const buttonRef = useRef(null);
  const panelRef = useRef(null);
  const names = toNames(value);

  useEffect(() => {
    if (!panel) return undefined;
    const close = (e) => {
      if (panelRef.current?.contains(e.target) || buttonRef.current?.contains(e.target)) return;
      setPanel(null);
    };
    const onKey = (e) => { if (e.key === 'Escape') setPanel(null); };
    document.addEventListener('mousedown', close);
    document.addEventListener('scroll', close, true);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('scroll', close, true);
      document.removeEventListener('keydown', onKey);
    };
  }, [panel]);

  const toggle = () => {
    if (panel) { setPanel(null); return; }
    const box = buttonRef.current.getBoundingClientRect();
    const below = box.bottom + 4;
    setDraft(names);
    setPanel({
      top: below + PANEL_HEIGHT > window.innerHeight ? Math.max(8, box.top - PANEL_HEIGHT - 4) : below,
      left: Math.max(8, Math.min(box.left, document.documentElement.clientWidth - PANEL_WIDTH - 12))
    });
  };

  // Incluye a quien ya estaba asignado aunque hoy no figure entre los administradores
  const options = [...new Set([...adminUsers.map(u => u.name), ...names])];

  const save = () => {
    setPanel(null);
    if (draft.join(', ') !== names.join(', ')) onSave(draft.join(', '));
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={toggle}
        aria-expanded={!!panel}
        aria-label={`Responsables de ${label}: ${names.join(', ') || 'sin asignar'}`}
        title="Cambiar responsables"
        style={{ background: 'none', border: '1px dashed #d1d5db', borderRadius: '6px', padding: '4px 8px', cursor: 'pointer', textAlign: 'left', font: 'inherit', color: names.length ? '#4b5563' : '#9ca3af', display: 'flex', flexDirection: 'column', gap: '2px', maxWidth: '100%' }}
      >
        {names.length ? names.map(n => <span key={n}>{n}</span>) : <span style={{ fontStyle: 'italic' }}>Sin asignar</span>}
      </button>

      {panel && (
        <div ref={panelRef} style={{ position: 'fixed', top: panel.top, left: panel.left, width: PANEL_WIDTH, maxHeight: PANEL_HEIGHT, boxSizing: 'border-box', zIndex: 1200, display: 'flex', flexDirection: 'column', backgroundColor: '#fff', border: '2px solid #111', borderRadius: '8px', boxShadow: '0 8px 20px rgba(0,0,0,0.2)', overflow: 'hidden', textAlign: 'left' }}>
          <div style={{ overflowY: 'auto', flex: 1 }}>
            {options.map(name => {
              const checked = draft.includes(name);
              return (
                <label key={name} style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '9px 12px', cursor: 'pointer', borderBottom: '1px solid #f0f0f0', fontSize: '13px', color: '#111', fontWeight: checked ? 'bold' : 'normal', backgroundColor: checked ? '#fefce8' : '#fff' }}>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => setDraft(prev => (checked ? prev.filter(n => n !== name) : [...prev, name]))}
                    style={{ cursor: 'pointer' }}
                  />
                  {name}
                </label>
              );
            })}
          </div>
          <div style={{ display: 'flex', gap: '8px', padding: '8px', borderTop: '1px solid #e5e7eb' }}>
            <button type="button" onClick={() => setPanel(null)} className="crm-btn-border" style={{ flex: 1, padding: '6px', fontSize: '12px' }}>Cancelar</button>
            <button type="button" onClick={save} className="crm-btn-black" style={{ flex: 1, padding: '6px', fontSize: '12px' }}>Guardar</button>
          </div>
        </div>
      )}
    </>
  );
}

export default AssigneePicker;
