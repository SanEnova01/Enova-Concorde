import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, Minus, Printer, TrendingDown, TrendingUp } from 'lucide-react';
import crmApi from '../../../api/crmApi';
import { UNASSIGNED, UNASSIGNED_DISPLAY, displayName, limaToday, fmtHours, card, input } from './shared';
import { Section, Table } from './ui';

// Comparador de períodos (mes, semestre, año) para reportes de mejora y crecimiento.
// Todos los números y porcentajes vienen calculados del backend (GET /api/productivity/compare).

const COLOR_A = '#2a78d6';
const COLOR_B = '#eb6834';
const GOOD = '#1a7f37';
const BAD = '#c62828';
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const MONTHS_LONG = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const TYPES = [
  { id: 'month', label: 'Mes' },
  { id: 'semester', label: 'Semestre' },
  { id: 'year', label: 'Año' }
];

// ── Períodos (las mismas claves que entiende el backend) ─────────────────
const pad = (n) => String(n).padStart(2, '0');
function currentKey(type) {
  const t = limaToday();
  const y = Number(t.slice(0, 4));
  const m = Number(t.slice(5, 7));
  if (type === 'month') return `${y}-${pad(m)}`;
  if (type === 'semester') return `${y}-S${m <= 6 ? 1 : 2}`;
  return String(y);
}
function prevKey(type, key) {
  if (type === 'month') {
    const [y, m] = key.split('-').map(Number);
    return m === 1 ? `${y - 1}-12` : `${y}-${pad(m - 1)}`;
  }
  if (type === 'semester') {
    const [y, s] = key.split('-S').map(Number);
    return s === 1 ? `${y - 1}-S2` : `${y}-S1`;
  }
  return String(Number(key) - 1);
}
function lastYearKey(type, key) {
  if (type === 'month') { const [y, m] = key.split('-'); return `${Number(y) - 1}-${m}`; }
  if (type === 'semester') { const [y, s] = key.split('-S'); return `${Number(y) - 1}-S${s}`; }
  return String(Number(key) - 1);
}
// Nombre corto para encabezados de columna: "dic 2026", "S2 2026", "2026"
function shortKey(type, key) {
  if (type === 'month') { const [y, m] = key.split('-').map(Number); return `${MONTHS[m - 1]} ${y}`; }
  if (type === 'semester') { const [y, s] = key.split('-S'); return `S${s} ${y}`; }
  return String(key);
}
function keyLabel(type, key) {
  if (type === 'month') { const [y, m] = key.split('-').map(Number); return `${MONTHS_LONG[m - 1]} ${y}`; }
  if (type === 'semester') { const [y, s] = key.split('-S'); return `${s === '1' ? '1.er' : '2.º'} semestre ${y}`; }
  return `Año ${key}`;
}
// Opciones hacia atrás desde el período actual
function periodOptions(type) {
  const n = type === 'month' ? 36 : type === 'semester' ? 8 : 5;
  const out = [];
  let k = currentKey(type);
  for (let i = 0; i < n; i++) { out.push(k); k = prevKey(type, k); }
  return out;
}

// ── Formatos ────────────────────────────────────────────────────────────
const fmtNum = (v, unit) => {
  if (v === null || v === undefined) return '—';
  if (unit === 'h') return fmtHours(v);
  if (unit === '%') return `${v}%`;
  return Number(v).toLocaleString('es-PE');
};
const fmtDiff = (v, unit) => {
  if (v === null || v === undefined) return '—';
  const sign = v > 0 ? '+' : v < 0 ? '−' : '';
  const abs = Math.abs(v);
  if (unit === 'h') return `${sign}${abs} h`;
  if (unit === '%') return `${sign}${abs} pts`;
  return `${sign}${abs.toLocaleString('es-PE')}`;
};
const fmtPct = (v) => (v === null || v === undefined ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v)}%`);
const shortDate = (ymd) => `${Number(ymd.slice(8, 10))} ${MONTHS[Number(ymd.slice(5, 7)) - 1]} ${ymd.slice(0, 4)}`;

// Tendencia: ícono + palabra (nunca solo color)
function Trend({ value }) {
  if (!value) return <span style={{ color: '#888', fontSize: '12px' }}>informativo</span>;
  const map = {
    mejora: { Icon: TrendingUp, color: GOOD, label: 'Mejora' },
    empeora: { Icon: TrendingDown, color: BAD, label: 'Empeora' },
    igual: { Icon: Minus, color: '#666', label: 'Igual' }
  };
  const { Icon, color, label } = map[value];
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontWeight: 700, fontSize: '12px', color: '#222', whiteSpace: 'nowrap' }}>
      <Icon size={15} color={color} strokeWidth={2.5} aria-hidden="true" />{label}
    </span>
  );
}

// Diferencia con color solo cuando la métrica tiene dirección (mejor si sube / baja)
function Delta({ d, pct, dir, unit }) {
  let color = '#333';
  if (dir && d) color = (d > 0) === (dir === 'up') ? GOOD : BAD;
  return (
    <span style={{ fontVariantNumeric: 'tabular-nums', color, fontWeight: 700 }}>
      {fmtDiff(d, unit)}{pct !== null && pct !== undefined && unit !== '%' ? <span style={{ fontWeight: 400, color: '#555' }}> ({fmtPct(pct)})</span> : null}
    </span>
  );
}

// Barras A vs B alineadas por posición (día 1 con día 1 / mes 1 con mes 1)
function PairChart({ serie, field, labelA, labelB, names }) {
  const [hover, setHover] = useState(null);
  const n = Math.max(serie.a.length, serie.b.length);
  if (!n) return null;
  const rows = Array.from({ length: n }, (_, i) => ({ i, a: serie.a[i] || null, b: serie.b[i] || null }));
  const max = Math.max(1, ...rows.map((r) => Math.max(r.a?.[field] ?? 0, r.b?.[field] ?? 0)));
  const height = 150;
  const tick = (r) => (serie.unidad === 'día' ? `Día ${r.i + 1}` : (r.a?.mes ? `${MONTHS[Number(r.a.mes.slice(5, 7)) - 1]}` : `Mes ${r.i + 1}`));
  const fullLabel = (row) => (serie.unidad === 'día' ? row?.dia : row?.mes);
  const active = hover !== null ? rows[hover] : null;
  const dot = (c) => ({ display: 'inline-block', width: 10, height: 10, borderRadius: 2, background: c, marginRight: 6 });
  return (
    <div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 16px', fontSize: '12px', color: '#333', marginBottom: '8px' }}>
        <span><span style={dot(COLOR_A)} />A · {labelA}</span>
        <span><span style={dot(COLOR_B)} />B · {labelB}</span>
        <span style={{ marginLeft: 'auto', color: '#666', minHeight: '16px' }}>
          {active
            ? `${tick(active)}: A ${active.a?.[field] ?? '—'}${active.a ? ` (${fullLabel(active.a)})` : ''} · B ${active.b?.[field] ?? '—'}${active.b ? ` (${fullLabel(active.b)})` : ''}`
            : `Máximo por ${serie.unidad}: ${max}`}
        </span>
      </div>
      <div style={{ display: 'flex', alignItems: 'flex-end', height, borderBottom: '1px solid #bbb', gap: n > 40 ? 0 : 2 }} onMouseLeave={() => setHover(null)}>
        {rows.map((r) => (
          <div
            key={r.i}
            onMouseEnter={() => setHover(r.i)}
            title={`${tick(r)} · A ${r.a?.[field] ?? '—'} · B ${r.b?.[field] ?? '—'}`}
            style={{ flex: 1, height: '100%', display: 'flex', alignItems: 'flex-end', justifyContent: 'center', gap: 2, background: hover === r.i ? '#f2f2f2' : 'transparent', minWidth: 0 }}
          >
            {[[r.a, COLOR_A], [r.b, COLOR_B]].map(([row, color], k) => (
              <div key={k} style={{ width: '40%', maxWidth: 14, height: row && row[field] ? `${Math.max(2, (row[field] / max) * (height - 4))}px` : 0, background: color, borderRadius: '4px 4px 0 0' }} />
            ))}
          </div>
        ))}
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: '#666', marginTop: '4px' }}>
        <span>{tick(rows[0])}</span>
        <span>{tick(rows[rows.length - 1])}</span>
      </div>
      <details style={{ marginTop: '8px' }}>
        <summary className="no-print" style={{ fontSize: '12px', cursor: 'pointer', color: '#333' }}>Ver como tabla</summary>
        <Table
          columns={[
            { key: 'p', label: serie.unidad === 'día' ? 'Día' : 'Mes', render: (r) => tick(r) },
            { key: 'a', label: names.a, num: true, render: (r) => r.a?.[field] ?? '—' },
            { key: 'b', label: names.b, num: true, render: (r) => r.b?.[field] ?? '—' }
          ]}
          rows={rows}
        />
      </details>
    </div>
  );
}

// ── CSV ─────────────────────────────────────────────────────────────────
const csvCell = (v) => {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
function buildCsv(d) {
  const A = d.periodos.a; const B = d.periodos.b;
  const lines = [];
  const row = (...cells) => lines.push(cells.map(csvCell).join(','));
  row('Comparador de productividad', `A: ${A.label} (${A.from} a ${A.to})`, `B: ${B.label} (${B.from} a ${B.to})`);
  row('Responsable', d.filtros.assignee ? displayName(d.filtros.assignee) : 'Todo el equipo', d.filtros.excluir_enova_team ? `Sin ${UNASSIGNED_DISPLAY}` : '');
  row('');
  row('Métrica', 'A', 'B', 'Diferencia', '% cambio', 'Tendencia');
  d.metricas.forEach((m) => row(m.label, m.a, m.b, m.diferencia, m.porcentaje, m.tendencia || 'informativo'));
  row('');
  row('Responsable', 'Resueltos A', 'Resueltos B', 'Diferencia', '% cambio', 'Prom. h hábiles A', 'Prom. h hábiles B');
  d.por_responsable.forEach((r) => row(displayName(r.responsable), r.resueltos.a, r.resueltos.b, r.resueltos.diferencia, r.resueltos.porcentaje, r.horas_promedio.a, r.horas_promedio.b));
  row('');
  row('Tienda', 'Creados A', 'Creados B', '% cambio', 'Cerrados A', 'Cerrados B', '% cambio');
  d.por_tienda.forEach((t) => row(t.store_id, t.creados.a, t.creados.b, t.creados.porcentaje, t.cerrados.a, t.cerrados.b, t.cerrados.porcentaje));
  if (d.por_revisor) {
    row('');
    row('Revisor', 'Revisiones A', 'Revisiones B', '% cambio');
    d.por_revisor.forEach((r) => row(displayName(r.revisor), r.revisiones.a, r.revisiones.b, r.revisiones.porcentaje));
  }
  row('');
  row(d.serie.unidad === 'día' ? 'Día' : 'Mes', 'Creados A', 'Resueltos A', 'Creados B', 'Resueltos B');
  const n = Math.max(d.serie.a.length, d.serie.b.length);
  for (let i = 0; i < n; i++) {
    const a = d.serie.a[i] || {}; const b = d.serie.b[i] || {};
    row(i + 1, a.creados, a.cerrados, b.creados, b.cerrados);
  }
  return '﻿' + lines.join('\r\n'); // BOM para que Excel respete las tildes
}

// Celdas "A · B · Δ" para los desgloses
const pairCols = (key, label, unit, names) => [
  { key: `${key}_a`, label: `${label} ${names.a}`, num: true, render: (r) => fmtNum(r[key].a, unit) },
  { key: `${key}_b`, label: `${label} ${names.b}`, num: true, render: (r) => fmtNum(r[key].b, unit) },
  { key: `${key}_d`, label: 'Cambio', num: true, render: (r) => <Delta d={r[key].diferencia} pct={r[key].porcentaje} dir={unit === 'h' ? 'down' : 'up'} unit={unit} /> }
];

export default function ProductivityCompare({ people }) {
  const [type, setType] = useState('month');
  const [a, setA] = useState(() => currentKey('month'));
  const [b, setB] = useState(() => prevKey('month', currentKey('month')));
  const [aLaFecha, setALaFecha] = useState(true);
  const [assignee, setAssignee] = useState('');
  const [excludeTeam, setExcludeTeam] = useState(false);
  const [field, setField] = useState('cerrados');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const options = useMemo(() => periodOptions(type), [type]);
  const aIsCurrent = a === currentKey(type);

  const fetchCompare = useCallback((params) => crmApi.get('/productivity/compare', { params })
    .then((res) => { setData(res.data?.data || null); setError(''); })
    .catch((err) => setError(err.response?.data?.error || 'No se pudo comparar los períodos.'))
    .finally(() => setLoading(false)), []);

  const params = (o = {}) => {
    const p = { type, a, b, aLaFecha, assignee, excludeTeam, ...o };
    return {
      type: p.type, a: p.a, b: p.b, a_la_fecha: p.aLaFecha ? 1 : 0,
      ...(p.assignee ? { assignee: p.assignee } : {}),
      ...(p.excludeTeam ? { exclude_team: 1 } : {})
    };
  };
  const run = (o) => { setLoading(true); setError(''); fetchCompare(params(o)); };

  // Carga inicial: mes actual contra el anterior, a la fecha
  useEffect(() => {
    const k = currentKey('month');
    fetchCompare({ type: 'month', a: k, b: prevKey('month', k), a_la_fecha: 1 });
  }, [fetchCompare]);

  const changeType = (t) => {
    const k = currentKey(t);
    const pk = prevKey(t, k);
    setType(t); setA(k); setB(pk);
    run({ type: t, a: k, b: pk });
  };
  const changeA = (k) => { const pk = prevKey(type, k); setA(k); setB(pk); run({ a: k, b: pk }); };
  const changeB = (k) => { setB(k); run({ b: k }); };

  const downloadCsv = () => {
    if (!data) return;
    const blob = new Blob([buildCsv(data)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `productividad_${data.periodos.a.key}_vs_${data.periodos.b.key}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const A = data?.periodos.a;
  const B = data?.periodos.b;
  const names = data ? { a: shortKey(data.tipo, A.key), b: shortKey(data.tipo, B.key) } : { a: 'A', b: 'B' };
  const highlights = useMemo(() => {
    if (!data) return { up: [], down: [] };
    const withDir = data.metricas.filter((m) => m.tendencia === 'mejora' || m.tendencia === 'empeora');
    const text = (m) => `${m.label}: ${fmtNum(m.a, m.unidad)} vs ${fmtNum(m.b, m.unidad)} (${m.unidad === '%' ? fmtDiff(m.diferencia, '%') : fmtPct(m.porcentaje) !== '—' ? fmtPct(m.porcentaje) : fmtDiff(m.diferencia, m.unidad)})`;
    return { up: withDir.filter((m) => m.tendencia === 'mejora').map(text), down: withDir.filter((m) => m.tendencia === 'empeora').map(text) };
  }, [data]);

  const btn = (active) => ({ ...input, cursor: 'pointer', fontWeight: 700, background: active ? '#111' : '#fff', color: active ? '#FFD700' : '#111' });

  return (
    <div className="pc-root">
      <style>{`
        @media print {
          @page { size: A4 portrait; margin: 12mm 10mm; }
          .no-print, .crm-sidebar, .crm-mobile-header, .crm-sidebar-overlay, .crm-bottom-nav { display: none !important; }
          .crm-main-content { margin-left: 0 !important; padding: 0 !important; width: 100% !important; max-width: 100% !important; }
          .crm-layout { display: block !important; }
          .pc-root section { break-inside: avoid; box-shadow: none !important; }
          .pc-root details { display: none !important; }
        }
      `}</style>

      {/* Controles en una fila */}
      <div className="pv-filters no-print" style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'flex-end', marginBottom: '16px' }}>
        <div style={{ display: 'flex', gap: '6px' }} role="group" aria-label="Tipo de período">
          {TYPES.map((t) => (
            <button key={t.id} type="button" disabled={loading} onClick={() => changeType(t.id)} style={btn(type === t.id)} aria-pressed={type === t.id}>{t.label}</button>
          ))}
        </div>
        <label style={{ fontSize: '12px', fontWeight: 700 }}>
          Período A<br />
          <select value={a} disabled={loading} onChange={(e) => changeA(e.target.value)} style={{ ...input, minWidth: '170px' }}>
            {options.map((k) => <option key={k} value={k}>{keyLabel(type, k)}{k === currentKey(type) ? ' (en curso)' : ''}</option>)}
          </select>
        </label>
        <label style={{ fontSize: '12px', fontWeight: 700 }}>
          Período B<br />
          <select value={b} disabled={loading} onChange={(e) => changeB(e.target.value)} style={{ ...input, minWidth: '170px' }}>
            {options.filter((k) => k !== a).map((k) => <option key={k} value={k}>{keyLabel(type, k)}</option>)}
          </select>
        </label>
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          <button type="button" disabled={loading} onClick={() => changeB(prevKey(type, a))} style={btn(false)}>Período anterior</button>
          {type !== 'year' && (
            <button type="button" disabled={loading} onClick={() => changeB(lastYearKey(type, a))} style={btn(false)}>Mismo período año pasado</button>
          )}
        </div>
        <label style={{ fontSize: '12px', fontWeight: 700 }}>
          Responsable<br />
          <select value={assignee} disabled={loading} onChange={(e) => { setAssignee(e.target.value); run({ assignee: e.target.value }); }} style={{ ...input, minWidth: '170px' }}>
            <option value="">Todo el equipo</option>
            {people.map((p) => <option key={p} value={p}>{p}</option>)}
            <option value={UNASSIGNED}>{UNASSIGNED_DISPLAY}</option>
          </select>
        </label>
        <label style={{ ...input, display: 'inline-flex', alignItems: 'center', gap: '6px', fontWeight: 700, cursor: 'pointer', userSelect: 'none' }}>
          <input type="checkbox" checked={excludeTeam} disabled={loading} onChange={(e) => { setExcludeTeam(e.target.checked); run({ excludeTeam: e.target.checked }); }} />
          Excluir {UNASSIGNED_DISPLAY}
        </label>
        {aIsCurrent && (
          <label style={{ ...input, display: 'inline-flex', alignItems: 'center', gap: '6px', fontWeight: 700, cursor: 'pointer', userSelect: 'none' }} title="Corta B en el mismo número de días que lleva A, para comparar justo">
            <input type="checkbox" checked={aLaFecha} disabled={loading} onChange={(e) => { setALaFecha(e.target.checked); run({ aLaFecha: e.target.checked }); }} />
            Comparar a la fecha
          </label>
        )}
        <div style={{ display: 'flex', gap: '6px', marginLeft: 'auto' }}>
          <button type="button" disabled={!data || loading} onClick={downloadCsv} style={{ ...btn(false), display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            <Download size={15} aria-hidden="true" /> CSV
          </button>
          <button type="button" disabled={!data || loading} onClick={() => window.print()} style={{ ...btn(false), display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            <Printer size={15} aria-hidden="true" /> Imprimir / PDF
          </button>
        </div>
      </div>

      {error && (
        <div style={{ ...card, borderColor: '#b00020', boxShadow: '3px 3px 0px #b00020', color: '#b00020', marginBottom: '16px', fontSize: '13px' }}>{error}</div>
      )}

      {data && (
        <div style={{ display: 'grid', gap: '20px', opacity: loading ? 0.6 : 1 }}>
          {/* Encabezado del reporte */}
          <div style={{ ...card, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '12px' }}>
            {[[A, 'A', COLOR_A], [B, 'B', COLOR_B]].map(([P, name, color]) => (
              <div key={name} style={{ borderLeft: `6px solid ${color}`, paddingLeft: '12px' }}>
                <div style={{ fontSize: '11px', fontWeight: 900, letterSpacing: '0.5px', color: '#555' }}>PERÍODO {name}</div>
                <div style={{ fontSize: '20px', fontWeight: 900, textTransform: 'capitalize' }}>{P.label}</div>
                <div style={{ fontSize: '12px', color: '#555' }}>
                  {shortDate(P.from)} → {shortDate(P.to)} · {P.dias} días{P.completo ? '' : name === 'A' ? ' · en curso' : ' · cortado a la fecha'}
                </div>
              </div>
            ))}
            <div style={{ fontSize: '12px', color: '#555', alignSelf: 'center' }}>
              {data.filtros.assignee ? <>Responsable: <strong>{displayName(data.filtros.assignee)}</strong><br /></> : 'Todo el equipo'}
              {data.filtros.excluir_enova_team ? <><br />Sin {UNASSIGNED_DISPLAY}</> : null}
              <br />Tiempos en horas corridas, sin automáticos.
            </div>
          </div>

          {data.warnings?.length > 0 && (
            <div style={{ ...card, fontSize: '12px', color: '#7a5600' }}>Algunas secciones no se pudieron calcular: {data.warnings.join(' · ')}</div>
          )}

          {/* Lo más destacado (texto listo para reportes) */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '20px' }}>
            <Section title="Mejoras">
              {highlights.up.length ? (
                <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '13px', lineHeight: 1.6 }}>
                  {highlights.up.map((t) => <li key={t}><TrendingUp size={13} color={GOOD} aria-hidden="true" /> {t}</li>)}
                </ul>
              ) : <p style={{ margin: 0, fontSize: '13px', color: '#666' }}>Sin mejoras frente a B.</p>}
            </Section>
            <Section title="A mejorar">
              {highlights.down.length ? (
                <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '13px', lineHeight: 1.6 }}>
                  {highlights.down.map((t) => <li key={t}><TrendingDown size={13} color={BAD} aria-hidden="true" /> {t}</li>)}
                </ul>
              ) : <p style={{ margin: 0, fontSize: '13px', color: '#666' }}>Nada empeoró frente a B.</p>}
            </Section>
          </div>

          <Section title="Todas las métricas" hint={`A es ${A.label}, B es ${B.label}. Cambio = A − B (el porcentaje es respecto a B). En tiempo de resolución y tickets largos, bajar es mejora; en resueltos, cumplimiento y revisiones, subir es mejora. Las métricas sin flecha son informativas.`}>
            <Table
              columns={[
                { key: 'label', label: 'Métrica' },
                { key: 'a', label: `A · ${names.a}`, num: true, render: (m) => fmtNum(m.a, m.unidad) },
                { key: 'b', label: `B · ${names.b}`, num: true, render: (m) => fmtNum(m.b, m.unidad) },
                { key: 'diferencia', label: `Cambio vs ${names.b}`, num: true, render: (m) => <Delta d={m.diferencia} pct={m.porcentaje} dir={m.mejor_si} unit={m.unidad} /> },
                { key: 'tendencia', label: 'Tendencia', render: (m) => <Trend value={m.tendencia} /> }
              ]}
              rows={data.metricas}
            />
          </Section>

          <Section title={`Evolución por ${data.serie.unidad}`} hint={data.serie.unidad === 'día' ? 'Día 1 de A contra día 1 de B, y así sucesivamente.' : 'Mes 1 de A contra mes 1 de B, y así sucesivamente.'}>
            <div className="no-print" style={{ display: 'flex', gap: '6px', marginBottom: '10px' }}>
              <button type="button" onClick={() => setField('cerrados')} style={btn(field === 'cerrados')} aria-pressed={field === 'cerrados'}>Resueltos</button>
              <button type="button" onClick={() => setField('creados')} style={btn(field === 'creados')} aria-pressed={field === 'creados'}>Creados</button>
            </div>
            <PairChart serie={data.serie} field={field} labelA={A.label} labelB={B.label} names={names} />
          </Section>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(420px, 1fr))', gap: '20px' }}>
            <Section title="Por responsable" hint="Resueltos y tiempo promedio (horas corridas, sin automáticos ni tickets de más de 3 días). Un ticket con varios responsables cuenta para cada uno.">
              <Table
                columns={[
                  { key: 'responsable', label: 'Responsable', render: (r) => displayName(r.responsable) },
                  ...pairCols('resueltos', 'Resueltos', '', names),
                  ...pairCols('horas_promedio', 'Prom.', 'h', names)
                ]}
                rows={data.por_responsable}
              />
            </Section>

            <Section title="Por tienda" hint="Tickets creados y cerrados en cada período.">
              <Table
                columns={[
                  { key: 'store_id', label: 'Tienda' },
                  ...pairCols('creados', 'Creados', '', names),
                  ...pairCols('cerrados', 'Cerrados', '', names)
                ]}
                rows={data.por_tienda}
              />
            </Section>

            <Section title="Revisiones diarias por revisor">
              {data.por_revisor === null ? <p style={{ fontSize: '13px', color: '#666', margin: 0 }}>No disponible.</p> : (
                <Table
                  columns={[
                    { key: 'revisor', label: 'Revisor', render: (r) => displayName(r.revisor) },
                    ...pairCols('revisiones', 'Revisiones', '', names),
                    ...pairCols('tiendas', 'Tiendas', '', names)
                  ]}
                  rows={data.por_revisor}
                />
              )}
            </Section>
          </div>
        </div>
      )}
    </div>
  );
}
