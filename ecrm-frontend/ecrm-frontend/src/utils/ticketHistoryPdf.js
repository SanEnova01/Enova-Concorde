// PDF del histórico de atenciones. Se genera como texto (no como imagen): se puede buscar y copiar,
// y soporta miles de filas. jsPDF se descarga solo al usarlo (import dinámico en HistoryPdfModal).
import { jsPDF } from 'jspdf';
import { autoTable } from 'jspdf-autotable';

const STATUS = { OPEN: 'Abierto', IN_PROGRESS: 'En progreso', RESOLVED: 'Resuelto', CLOSED: 'Cerrado' };
const MARGIN = 10;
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

export function buildHistoryPdf(rows, { from, to, scopeLabel, storeName }) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true });
  const width = doc.internal.pageSize.getWidth();
  const height = doc.internal.pageSize.getHeight();
  const storeOf = (t) => plain(t.store_name || t.store_id) || 'Sin tienda';
  const people = (t) => plain(t.assigned_to).split(',').map((n) => n.trim()).filter(Boolean);

  doc.setFillColor(17, 17, 17).rect(0, 0, width, 22, 'F');
  doc.setFont('helvetica', 'bold').setFontSize(15).setTextColor(255, 215, 0).text('HISTÓRICO DE ATENCIONES', MARGIN, 10);
  doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(255, 255, 255)
    .text(`Del ${ymd(from)} al ${ymd(to)}  |  ${plain(storeName)}  |  ${scopeLabel}`, MARGIN, 16.5)
    .text('Enova Concorde', width - MARGIN, 10, { align: 'right' })
    .text(`Generado el ${day(new Date())}`, width - MARGIN, 16.5, { align: 'right' });
  doc.setTextColor(17, 17, 17).setFont('helvetica', 'bold').setFontSize(12).text(`Total: ${rows.length} atenciones`, MARGIN, 31);

  const headStyles = { fillColor: [17, 17, 17], textColor: [255, 215, 0], fontStyle: 'bold' };
  const styles = { font: 'helvetica', fontSize: 8, cellPadding: 1.6, textColor: [17, 17, 17], lineColor: [209, 213, 219], lineWidth: 0.1, overflow: 'linebreak' };
  // Resumen: tres tablas lado a lado
  const third = (width - MARGIN * 2 - 12) / 3;
  const summary = [
    ['Por estado', topOf(rows.map((t) => STATUS[t.status] || t.status))],
    ['Por responsable *', topOf(rows.flatMap((t) => { const p = people(t); return p.length ? p : ['Sin asignar']; }))],
    ['Por tienda', topOf(rows.map(storeOf))]
  ];
  let bottom = 35;
  summary.forEach(([title, body], i) => {
    const left = MARGIN + i * (third + 6);
    autoTable(doc, {
      startY: 35, margin: { left, right: width - left - third }, tableWidth: third, theme: 'grid', styles, headStyles,
      head: [[title, 'Atenciones']], body, columnStyles: { 1: { cellWidth: 24, halign: 'right' } }
    });
    bottom = Math.max(bottom, doc.lastAutoTable.finalY);
  });
  doc.setFont('helvetica', 'normal').setFontSize(7).setTextColor(90, 90, 90)
    .text('* Una atención compartida cuenta para cada responsable.', MARGIN, bottom + 4);

  autoTable(doc, {
    startY: bottom + 8, margin: { left: MARGIN, right: MARGIN, top: 10, bottom: 12 }, theme: 'striped', styles, headStyles, rowPageBreak: 'avoid',
    head: [['Ticket', 'Creado', 'Cerrado', 'Tienda', 'Atención', 'Tipo', 'Responsable', 'Estado']],
    body: rows.map((t) => [plain(t.serial_number) || '-', day(t.created_at), day(t.closed_at), storeOf(t), plain(t.name), plain(t.task_type).replace(/_/g, ' ') || '-', people(t).join(', ') || 'Sin asignar', STATUS[t.status] || t.status]),
    columnStyles: { 0: { cellWidth: 29 }, 1: { cellWidth: 20 }, 2: { cellWidth: 20 }, 3: { cellWidth: 40 }, 5: { cellWidth: 26 }, 6: { cellWidth: 38 }, 7: { cellWidth: 22 } }
  });

  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i += 1) {
    doc.setPage(i).setFont('helvetica', 'normal').setFontSize(8).setTextColor(90, 90, 90)
      .text(`Página ${i} de ${pages}`, width - MARGIN, height - 5, { align: 'right' });
  }
  return doc;
}
