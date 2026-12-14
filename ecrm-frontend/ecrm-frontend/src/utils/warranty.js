// Garantía de una tienda: fecha de fin y estado (días calculados en hora de Lima)
export const todayLima = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

const aUtc = (fecha) => Date.parse(`${fecha}T00:00:00Z`);

// null si la tienda no tiene nada que mostrar sobre garantía
export function getWarrantyInfo(client) {
  const plan = String(client?.plan_type || '').toUpperCase().trim();
  const fecha = client?.warranty_end_date ? String(client.warranty_end_date).slice(0, 10) : '';
  if (plan !== 'WARRANTY' && plan !== 'OUT_OF_WARRANTY') return null;
  if (!fecha) return plan === 'WARRANTY' ? { fechaTexto: 'Sin fecha registrada', estado: '', color: '#92400e', fondo: '#fef3c7' } : null;

  const fechaTexto = new Date(aUtc(fecha)).toLocaleDateString('es-PE', { timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric' });
  const dias = Math.round((aUtc(fecha) - aUtc(todayLima())) / 86400000);
  if (plan === 'OUT_OF_WARRANTY' || dias < 0) return { fechaTexto, estado: 'Vencida', color: '#991b1b', fondo: '#fee2e2' };
  const estado = dias === 0 ? 'Vence hoy' : dias === 1 ? 'Queda 1 día' : `Quedan ${dias} días`;
  return dias <= 30
    ? { fechaTexto, estado, color: '#92400e', fondo: '#fef3c7' }
    : { fechaTexto, estado, color: '#166534', fondo: '#dcfce7' };
}
