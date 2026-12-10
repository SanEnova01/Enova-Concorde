import React from 'react';
import { card, th, thNum, td, tdNum } from './shared';

// Piezas visuales compartidas por las vistas de productividad.

export function Section({ title, hint, children }) {
  return (
    <section style={card}>
      <h2 style={{ margin: '0 0 4px 0', fontSize: '15px', fontWeight: 900 }}>{title}</h2>
      {hint && <p style={{ margin: '0 0 12px 0', fontSize: '12px', color: '#666' }}>{hint}</p>}
      {children}
    </section>
  );
}

export function Table({ columns, rows, empty = 'Sin datos en este período.' }) {
  if (!rows || rows.length === 0) return <p style={{ fontSize: '13px', color: '#666', margin: 0 }}>{empty}</p>;
  return (
    <div style={{ overflowX: 'auto' }}>
      <table className="crm-table-data m-cards pv-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead>
          <tr>{columns.map((c) => <th key={c.key} style={c.num ? thNum : th}>{c.label}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {columns.map((c, ci) => (
                // En mobile cada fila es una tarjeta: la primera columna es el título y los números van en dos columnas
                <td
                  key={c.key}
                  data-label={ci === 0 ? '' : c.label}
                  className={ci === 0 ? 'm-card-title' : (c.num ? 'm-card-half m-card-stacked' : '')}
                  style={c.num ? tdNum : td}
                >
                  {c.render ? c.render(r) : (r[c.key] ?? '—')}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
