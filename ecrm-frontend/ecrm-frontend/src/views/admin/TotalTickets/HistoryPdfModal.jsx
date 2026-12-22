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
  const [storeId, setStoreId] = useState('');
  const [daily, setDaily] = useState(true);
  const [preview, setPreview] = useState({ key: '', total: null, error: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const params = new URLSearchParams({ from, to, scope, ...(storeId ? { store_id: storeId } : {}), ...(daily ? {} : { daily: '0' }) }).toString();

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
      const store = stores.find((s) => String(s.id) === storeId);
      buildHistoryPdf(res.data.data, { from, to, scopeLabel: SCOPES[scope], storeName: store ? store.name || store.id : 'Todas las tiendas' })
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
          <label style={{ ...field, flexBasis: '100%' }}>Tienda
            <select className="crm-select-dropdown" style={control} value={storeId} onChange={change(setStoreId)}>
              <option value="">Todas las tiendas</option>
              {stores.map((s) => <option key={s.id} value={s.id}>{s.name || s.id}</option>)}
            </select>
          </label>
          <label style={{ display: 'flex', gap: '8px', alignItems: 'center', fontSize: '13px', cursor: 'pointer' }}>
            <input type="checkbox" checked={daily} onChange={change(setDaily)} />
            Incluir las revisiones diarias (Status diario)
          </label>
        </div>
        <p role="status" style={{ margin: '16px 0', fontSize: '13px', color: message ? '#b91c1c' : 'inherit' }}>
          {message || (!ready ? 'Contando atenciones...' : preview.total === 0 ? 'No hay atenciones en ese período.' : `Se descargarán ${preview.total} atenciones.`)}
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
