// PDF del histórico de atenciones, con el mismo diseño del Informe de Soporte y Mantenimiento
// (ReportGenerator.jsx y #document-to-print en index.css). Es un documento PARA EL CLIENTE: no lleva responsables ni datos internos.
// Se genera como texto (no como imagen): se puede buscar y copiar,
// y soporta miles de filas. jsPDF se descarga solo al usarlo (import dinámico en HistoryPdfModal).
import { jsPDF } from 'jspdf';
import { autoTable } from 'jspdf-autotable';

const STATUS = { OPEN: 'Abierto', IN_PROGRESS: 'En progreso', RESOLVED: 'Resuelto', CLOSED: 'Cerrado' };
const TYPE = { CONSULTA: 'Consulta', CAMBIO: 'Cambio', BUG_FIX: 'Corrección', TASK_INTERNA: 'Tarea' };
const dateFormat = new Intl.DateTimeFormat('es-PE', { timeZone: 'America/Lima', day: '2-digit', month: '2-digit', year: 'numeric' });
const day = (v) => (v ? dateFormat.format(new Date(v)) : '-');
const ymd = (v) => v.split('-').reverse().join('/');

// La fuente del PDF solo tiene caracteres latinos: se normalizan comillas y guiones, y se quitan emojis
const plain = (v) => String(v ?? '').normalize('NFC')
  .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/…/g, '...')
  .replace(/[^\u0020-\u007e\u00a1-\u00ff]/g, ' ').replace(/\s+/g, ' ').trim();

const topOf = (values, max = 8) => {
  const counts = new Map();
  values.forEach((v) => counts.set(v, (counts.get(v) || 0) + 1));
  const sorted = [...counts].sort((a, b) => b[1] - a[1]);
  const rest = sorted.slice(max).reduce((n, [, c]) => n + c, 0);
  return [...sorted.slice(0, max), ...(rest ? [['Otros', rest]] : [])];
};

// Medidas y colores del informe mensual (mm)
const LEFT = 15;
const TOP = 16;
const BOTTOM = 18; // margen inferior: pie y sombra
const BORDER = 0.8;
const SHADOW = 1.3;
const PAD = 4;
const BLACK = [0, 0, 0];
const INK = [17, 17, 17];
const CREAM = [241, 240, 234];
const GREEN = [16, 185, 129];
const AMBER = [245, 158, 11];

export function buildHistoryPdf(rows, { from, to, clientName, named = true, scope, reports = [] }) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const width = pageW - LEFT * 2;
  const storeOf = (t) => plain(t.store_name || t.store_id) || 'Sin tienda';
  const typeOf = (t) => TYPE[t.task_type] || plain(t.task_type).replace(/_/g, ' ') || '-';
  const client = plain(clientName);

  const font = (size, style = 'normal', color = INK) => doc.setFont('helvetica', style).setFontSize(size).setTextColor(...color);
  const painted = new Set();
  const paintPage = () => {
    const n = doc.getCurrentPageInfo().pageNumber;
    if (painted.has(n)) return;
    painted.add(n);
    doc.setFillColor(...CREAM).rect(0, 0, pageW, pageH, 'F');
  };
  const card = (y, h, title) => {
    doc.setFillColor(...BLACK).rect(LEFT + SHADOW, y + SHADOW, width, h, 'F');
    doc.setFillColor(255, 255, 255).setDrawColor(...BLACK).setLineWidth(BORDER).rect(LEFT, y, width, h, 'FD');
    font(12, 'bold').text(title.toUpperCase(), LEFT + PAD, y + 7.5);
    doc.setLineWidth(0.5).line(LEFT + PAD, y + 9.5, LEFT + width - PAD, y + 9.5);
  };
  const chip = (label, x, y) => {
    font(9, 'bold');
    doc.setFillColor(...BLACK).rect(x, y, doc.getTextWidth(label) + 4, 5.4, 'F');
    font(9, 'bold', [255, 255, 255]).text(label, x + 2, y + 3.9);
  };

  // Cabecera
  paintPage();
  font(14, 'bold').text('ENOVA AGENCY', LEFT, TOP + 4);
  font(8, 'normal', [85, 85, 85]).text('CONCORDE RADAR // SOPORTE WEB', LEFT, TOP + 8.5, { charSpace: 0.2 });
  font(9, 'bold').text('HISTÓRICO DE ATENCIONES', pageW - LEFT, TOP + 6, { align: 'right' });
  doc.setDrawColor(...BLACK).setLineWidth(BORDER).line(LEFT, TOP + 12, pageW - LEFT, TOP + 12);
  let y = TOP + 18;

  font(8, 'bold');
  const tag = doc.splitTextToSize(`CLIENTE: ${client.toUpperCase()}`, width - 6);
  const tagW = Math.max(...tag.map((l) => doc.getTextWidth(l))) + 5;
  const tagH = 2.6 + tag.length * 3.4;
  doc.setFillColor(255, 255, 255).setLineWidth(0.5).rect(LEFT, y, tagW, tagH, 'FD');
  doc.text(tag, LEFT + 2.5, y + 4.2);
  y += tagH + 9;

  font(22, 'bold').text(scope === 'all' ? 'ATENCIONES REGISTRADAS' : 'ATENCIONES REALIZADAS', LEFT, y);
  y += 7;
  font(10);
  const intro = doc.splitTextToSize(
    `Te compartimos el detalle de las atenciones de soporte y mantenimiento ${scope === 'all' ? 'registradas' : 'realizadas'} para el e-commerce entre el ${ymd(from)} y el ${ymd(to)}.`, width);
  doc.text([!named || client.length > 60 ? 'Hola equipo,' : `Hola equipo de ${client},`, ...intro], LEFT, y);
  y += (intro.length + 1) * 4.2 + 3;

  // 1. Resumen
  const byStore = topOf(rows.map(storeOf));
  const columns = [
    ['POR ESTADO', topOf(rows.map((t) => STATUS[t.status] || t.status))],
    ['POR TIPO', topOf(rows.map(typeOf))],
    ...(byStore.length > 1 ? [['POR TIENDA', byStore]] : [])
  ];
  const totalW = 36;
  const gap = 6;
  const colW = (width - PAD * 2 - totalW - gap * columns.length) / columns.length;
  const summaryH = Math.max(34, 21 + Math.max(...columns.map(([, body]) => body.length)) * 5.4);
  card(y, summaryH, '1. Resumen de atenciones');
  font(30, 'bold').text(String(rows.length), LEFT + PAD, y + 23);
  font(8, 'bold', [85, 85, 85]).text(rows.length === 1 ? 'ATENCIÓN' : 'ATENCIONES', LEFT + PAD, y + 28);
  columns.forEach(([title, body], i) => {
    const x = LEFT + PAD + totalW + gap + i * (colW + gap);
    chip(title, x, y + 12);
    body.forEach(([label, n], k) => {
      const rowY = y + 21.8 + k * 5.4;
      font(8.5);
      let name = label;
      while (name.length > 3 && doc.getTextWidth(name) > colW - 11) name = `${name.replace(/\.\.\.$/, '').slice(0, -1)}...`;
      doc.text(name, x, rowY);
      font(8.5, 'bold').text(String(n), x + colW, rowY, { align: 'right' });
      doc.setDrawColor(204, 204, 204).setLineWidth(0.15).line(x, rowY + 1.5, x + colW, rowY + 1.5);
    });
  });
  y += summaryH + 7;

  // 2. Informes mensuales enviados: un sello verde con check por mes
  if (reports.length) {
    const perRow = 4;
    const cellW = (width - PAD * 2) / perRow;
    const h = 23 + Math.ceil(reports.length / perRow) * 7;
    if (y + h > pageH - BOTTOM) { doc.addPage(); paintPage(); y = TOP; }
    card(y, h, '2. Informes mensuales enviados');
    font(9.5).text(reports.length === 1 ? '1 informe de mantenimiento enviado.' : `${reports.length} informes de mantenimiento enviados, uno por mes.`, LEFT + PAD, y + 15);
    reports.forEach((label, i) => {
      const x = LEFT + PAD + (i % perRow) * cellW;
      const cy = y + 19.5 + Math.floor(i / perRow) * 7;
      doc.setFillColor(...GREEN).setDrawColor(...BLACK).setLineWidth(0.5).rect(x, cy, 5, 5, 'FD');
      doc.setLineWidth(0.7).line(x + 1.1, cy + 2.6, x + 2.1, cy + 3.7).line(x + 2.1, cy + 3.7, x + 3.9, cy + 1.3);
      font(9, 'bold').text(label, x + 7, cy + 3.7);
    });
    y += h + 7;
  }

  // 3. Detalle: tabla con borde y sombra de tarjeta en cada página
  if (y > pageH - 70) { doc.addPage(); paintPage(); y = TOP; }
  const multi = byStore.length > 1;
  const head = ['Ticket', 'Creado', 'Cerrado', ...(multi ? ['Tienda'] : []), 'Atención', 'Tipo', 'Estado'];
  const widths = [27, 18, 18, ...(multi ? [28] : []), 'auto', 19, 22];
  const statusCol = head.length - 1;
  let startY = y;
  autoTable(doc, {
    startY: y,
    margin: { left: LEFT, right: LEFT, top: TOP, bottom: BOTTOM },
    theme: 'plain',
    rowPageBreak: 'avoid',
    styles: { font: 'helvetica', fontSize: 7.5, cellPadding: { top: 1.8, bottom: 1.8, left: 2, right: 1.5 }, textColor: INK, fillColor: [255, 255, 255], lineColor: [204, 204, 204], lineWidth: { bottom: 0.15 }, overflow: 'linebreak', valign: 'middle' },
    head: [
      [{ content: `${reports.length ? 3 : 2}. DETALLE DE ATENCIONES`, colSpan: head.length, styles: { fontSize: 12, fontStyle: 'bold', textColor: INK, cellPadding: { top: 3, bottom: 2.5, left: PAD }, lineWidth: 0 } }],
      head.map((h) => ({ content: h.toUpperCase(), styles: { fillColor: BLACK, textColor: [255, 255, 255], fontStyle: 'bold', lineWidth: 0 } }))
    ],
    body: rows.map((t) => [plain(t.serial_number) || '-', day(t.created_at), day(t.closed_at), ...(multi ? [storeOf(t)] : []), plain(t.name), typeOf(t), STATUS[t.status] || t.status]),
    columnStyles: Object.fromEntries(widths.map((w, i) => [i, { cellWidth: w, ...(i === 0 ? { fontStyle: 'bold' } : {}) }])),
    willDrawPage: () => { paintPage(); },
    // El estado va como sello de color, igual que en el informe mensual
    willDrawCell: ({ section, column, cell }) => { if (section === 'body' && column.index === statusCol) cell.text = []; },
    didDrawCell: ({ section, column, cell }) => {
      if (section !== 'body' || column.index !== statusCol) return;
      const label = String(cell.raw).toUpperCase();
      const done = cell.raw === STATUS.CLOSED || cell.raw === STATUS.RESOLVED;
      font(6, 'bold');
      const w = doc.getTextWidth(label) + 2.4;
      const cy = cell.y + cell.height / 2;
      doc.setFillColor(...(done ? GREEN : AMBER)).setDrawColor(...BLACK).setLineWidth(0.4).rect(cell.x + 1, cy - 1.9, w, 3.8, 'FD');
      doc.text(label, cell.x + 2.2, cy + 0.8);
    },
    didDrawPage: ({ cursor }) => {
      const h = cursor.y - startY;
      doc.setFillColor(...BLACK)
        .rect(LEFT + width, startY + SHADOW, SHADOW + BORDER / 2, h, 'F')
        .rect(LEFT + SHADOW, startY + h, width, SHADOW + BORDER / 2, 'F');
      doc.setDrawColor(...BLACK).setLineWidth(BORDER).rect(LEFT, startY, width, h, 'S');
      startY = TOP;
    }
  });

  // Cierre y pie de página
  y = doc.lastAutoTable.finalY + 10;
  if (y + 14 > pageH - BOTTOM) { doc.addPage(); paintPage(); y = TOP + 4; }
  doc.setDrawColor(...BLACK).setLineWidth(BORDER).line(LEFT, y, pageW - LEFT, y);
  font(9, 'bold').text('Gracias por confiar en Enova Agency.', pageW / 2, y + 6, { align: 'center' });
  font(8.5).text('Si tienen dudas sobre alguna atención, pueden responder a este correo. Saludos cordiales.', pageW / 2, y + 10.5, { align: 'center' });

  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i += 1) {
    doc.setPage(i);
    font(8, 'normal', [85, 85, 85]).text(`Generado el ${day(new Date())}`, LEFT, pageH - 7).text(`Página ${i} de ${pages}`, pageW - LEFT, pageH - 7, { align: 'right' });
  }
  return doc;
}
