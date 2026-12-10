// Constantes y formatos compartidos por las vistas de productividad (sin componentes).

export const COLOR_CREADOS = '#2a78d6';
export const COLOR_CERRADOS = '#eb6834';
// El backend usa 'Sin asignar' (también como valor del filtro); en pantalla se muestra como el equipo
export const UNASSIGNED = 'Sin asignar';
export const UNASSIGNED_DISPLAY = 'Enova Team';
export const displayName = (n) => (n === UNASSIGNED ? UNASSIGNED_DISPLAY : n);

export const limaToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date());
export const shiftDays = (ymd, n) => {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
// Tiempos de resolución en horas HÁBILES (L-V 9:00-19:00 Lima): 1 día hábil = 10 h
export const WORK_HOURS_PER_DAY = 10;
export const fmtHours = (h) => {
  if (h === null || h === undefined) return '—';
  if (h < 2 * WORK_HOURS_PER_DAY) return `${h} h`;
  return `${Math.round((h / WORK_HOURS_PER_DAY) * 10) / 10} d`;
};

export const card = {
  border: '2px solid #111',
  borderRadius: '6px',
  padding: '16px',
  backgroundColor: '#fff',
  boxShadow: '3px 3px 0px #111',
  minWidth: 0
};
export const th = { textAlign: 'left', padding: '6px 8px', borderBottom: '2px solid #111', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.5px', whiteSpace: 'nowrap' };
export const thNum = { ...th, textAlign: 'right' };
export const td = { padding: '6px 8px', borderBottom: '1px solid #eee', fontSize: '13px' };
export const tdNum = { ...td, textAlign: 'right', fontVariantNumeric: 'tabular-nums' };
export const input = { padding: '6px 8px', border: '2px solid #111', borderRadius: '4px', fontSize: '13px', background: '#fff' };
