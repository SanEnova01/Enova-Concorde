import React, { useEffect, useState } from 'react';
import crmApi from '../../../api/crmApi';

// Descarga en PDF el histórico de atenciones desde una fecha. El navegador recuerda la última fecha elegida.
const SAVED_FROM = 'crm_historico_desde';
const limaToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date());
const SCOPES = {
  done: 'Atendidas (resueltas y cerradas)',
  all: 'Todas las registradas (incluye pendientes)'
};
const field = { display: 'flex', flexDirection: 'column', gap: '4px', flex: '1 1 160px', minWidth: 0, fontSize: '13px', fontWeight: 'bold' };
const control = { width: '100%', boxSizing: 'border-box' };

const HistoryPdfModal = ({ stores, onClose }) => {
  const [today] = useState(limaToday);
  const [from, setFrom] = useState(() => {
    const saved = localStorage.getItem(SAVED_FROM);
    return saved && saved <= today ? saved : `${today.slice(0, 8)}01`;
  });
  const [to, setTo] = useState(today);
  const [scope, setScope] = useState('done');
  const [picked, setPicked] = useState([]); // ids de tiendas; vacío = todas
  const [search, setSearch] = useState('');
  const [daily, setDaily] = useState(true);
  const [preview, setPreview] = useState({ key: '', total: null, error: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const query = new URLSearchParams({ from, to, scope, ...(daily ? {} : { daily: '0' }) });
  picked.forEach((id) => query.append('store_id', id));
  const params = query.toString();

  const nameOf = (s) => s.name || s.id;
  const chosen = stores.filter((s) => picked.includes(String(s.id)));
  const text = search.trim().toLowerCase();
  const visible = stores.filter((s) => `${nameOf(s)} ${s.id}`.toLowerCase().includes(text));
  const toggle = (id) => {
    setError('');
    setPicked((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  // Cuántas atenciones entran, antes de descargar
  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      crmApi.get(`/tickets/history?${params}&count=1`)
        .then((res) => { if (active) setPreview({ key: params, total: res.data.data.total, error: '' }); })
        .catch((err) => { if (active) setPreview({ key: params, total: null, error: err.response?.data?.error || 'No se pudo consultar el histórico.' }); });
    }, 300);
    return () => { active = false; clearTimeout(timer); };
  }, [params]);

  const ready = preview.key === params;
  const message = error || (ready && preview.error);

  const download = async () => {
    setBusy(true);
    setError('');
    try {
      const [res, { buildHistoryPdf }] = await Promise.all([
        crmApi.get(`/tickets/history?${params}`),
        import('../../../utils/ticketHistoryPdf')
      ]);
      const names = chosen.map(nameOf).join(', ');
      const storeName = !chosen.length ? 'Todas las tiendas' : names.length <= 80 ? names : `${chosen.length} tiendas`;
      buildHistoryPdf(res.data.data, { from, to, scopeLabel: SCOPES[scope], storeName })
        .save(`Historico_atenciones_${from}_a_${to}.pdf`);
      localStorage.setItem(SAVED_FROM, from);
      onClose();
    } catch (err) {
      setError(err.response?.data?.error || 'No se pudo generar el PDF. Recarga la página e inténtalo de nuevo.');
      setBusy(false);
    }
  };

  const change = (set) => (e) => { setError(''); set(e.target.type === 'checkbox' ? e.target.checked : e.target.value); };

  return (
    <div className="crm-modal-mask" onClick={() => !busy && onClose()}>
      <div className="crm-modal-content" role="dialog" aria-label="Histórico de atenciones" onClick={(e) => e.stopPropagation()}>
        <h3 className="crm-section-title" style={{ marginTop: 0 }}>Histórico de atenciones</h3>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '14px' }}>
          <label style={field}>Desde
            <input type="date" className="crm-input-text" style={control} value={from} max={to || today} onChange={change(setFrom)} />
          </label>
          <label style={field}>Hasta
            <input type="date" className="crm-input-text" style={control} value={to} min={from} max={today} onChange={change(setTo)} />
          </label>
          <label style={{ ...field, flexBasis: '100%' }}>Qué incluir
            <select className="crm-select-dropdown" style={control} value={scope} onChange={change(setScope)}>
              {Object.entries(SCOPES).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
            </select>
          </label>
          <div role="group" aria-label="Tiendas" style={{ ...field, flexBasis: '100%' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
              <span>Tiendas: {chosen.length ? chosen.map(nameOf).join(', ') : 'todas'}</span>
              {chosen.length > 0 && (
                <button type="button" onClick={() => setPicked([])} style={{ flexShrink: 0, padding: 0, border: 0, background: 'none', font: 'inherit', color: '#b91c1c', textDecoration: 'underline', cursor: 'pointer' }}>Quitar</button>
              )}
            </div>
            <input type="search" className="crm-input-text" style={control} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar y marcar una o varias tiendas" aria-label="Buscar tienda" />
            <div style={{ height: '132px', overflowY: 'auto', border: '1px solid #d1d5db', borderRadius: '8px', padding: '4px 10px', fontWeight: 'normal' }}>
              {visible.map((s) => (
                <label key={s.id} style={{ display: 'flex', gap: '8px', alignItems: 'center', padding: '5px 0', cursor: 'pointer' }}>
                  <input type="checkbox" checked={picked.includes(String(s.id))} onChange={() => toggle(String(s.id))} />
                  {nameOf(s)}
                </label>
              ))}
              {visible.length === 0 && <div style={{ padding: '5px 0' }}>No hay tiendas con ese nombre.</div>}
            </div>
          </div>
          <label style={{ display: 'flex', gap: '8px', alignItems: 'center', fontSize: '13px', cursor: 'pointer' }}>
            <input type="checkbox" checked={daily} onChange={change(setDaily)} />
            Incluir las revisiones diarias (Status diario)
          </label>
        </div>
        <p role="status" style={{ margin: '16px 0', fontSize: '13px', color: message ? '#b91c1c' : 'inherit' }}>
          {message || (!ready ? 'Contando atenciones...' : preview.total === 0 ? 'No hay atenciones en ese período.' : `Se descargarán ${preview.total} atenciones${chosen.length ? '.' : ' de TODOS los clientes. Si es para un cliente, marca sus tiendas.'}`)}
        </p>
        <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
          <button type="button" className="crm-btn-border" onClick={onClose} disabled={busy}>Cancelar</button>
          <button type="button" className="crm-btn-black" onClick={download} disabled={busy || !ready || !preview.total} style={busy || !ready || !preview.total ? { opacity: 0.5, cursor: 'not-allowed' } : undefined}>
            {busy ? 'Generando...' : 'Descargar PDF'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default HistoryPdfModal;
