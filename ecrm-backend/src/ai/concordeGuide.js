// Guía de uso de Concorde para M.A.C.H.2. Si cambia un módulo, se actualiza aquí.
const GUIDE = {
  tickets: `TICKETS (menú Tickets Totales)
- Numeración: SOP-AAAA-NNNN (B2B) y HUB-AAAA-NNNN (B2C). Las copias clonadas a otras tiendas llevan letra: SOP-2026-2008A, B, C.
- Estados: OPEN (abierto) → IN_PROGRESS (en progreso) → RESOLVED (resuelto) → CLOSED (cerrado). Prioridades: LOW, MEDIUM, HIGH, CRITICAL.
- Vistas de lista, Kanban y calendario. Filtros por tienda, prioridad, estado y responsable; quedan en la URL.
- Responsables: se asignan desde la lista (uno por uno o en bloque) o desde el detalle. Un ticket puede tener varios.
- Al asignar, el bot Concorde avisa por mensaje directo de Slack a cada persona agregada.
- El tiempo de resolución se mide desde que pasa a En progreso: conviene mover el ticket a ese estado al empezar.`,
  correos: `CORREOS → TICKETS
- Un correo de Gmail con la etiqueta "CONCORDE - TICKETS" se convierte en ticket en menos de un minuto: la IA identifica la tienda, la prioridad, el tipo y un resumen.
- Después el correo pasa a "CONCORDE - PROCESADOS" y se responde en el mismo hilo con el número de ticket.
- Hoy la etiqueta se pone a mano.`,
  tiendas: `TIENDAS (menú Tiendas)
- Ficha con web, correos, teléfono, plan, tecnología, responsable y módulos del cliente.
- El plan WARRANTY lleva fecha de vencimiento; al día siguiente pasa solo a OUT_OF_WARRANTY.
- Un usuario con rol cliente solo ve las tiendas cuyo campo de correos contiene el suyo.`,
  reportes: `REPORTES Y REVISIONES
- Reportes diarios: revisión manual por tienda, con historial mensual.
- Cada tienda genera como máximo un ticket "Revisión técnica Status diario" por día, a partir del escaneo del bot.
- Concorde Tools: Radar (auditorías), Analyzer, Reporte Técnico Mensual, Reporte Analytics, Extractor de Imágenes, Base de Conocimiento IA y Productividad del Equipo.`,
  metricas: `MÉTRICAS Y PRODUCTIVIDAD
- El bot escanea las tiendas a las 9:00 (con radiografía HTML) y a las 18:00 (solo métricas), hora de Lima.
- Productividad: tickets creados y resueltos, tiempo promedio en horas corridas desde En progreso (sin automáticos ni tickets de más de 3 días), carga por persona y comparador de períodos.`,
  administracion: `ADMINISTRACIÓN (solo super admin)
- Configuración: pestaña Panel de Control (Día de Mantenimiento con fecha límite) y pestaña Ajustes (métricas de respaldo y M.A.C.H.2).
- Día de Mantenimiento: es un aviso visual para postergar tickets; no bloquea nada.
- Gestionar Usuarios: cuentas, roles y tiendas asignadas. El correo debe ser el mismo de Slack para recibir avisos.`
};

module.exports = { GUIDE, TOPICS: Object.keys(GUIDE) };
