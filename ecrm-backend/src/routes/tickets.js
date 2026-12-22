const express = require('express');
const router = express.Router();
const db = require('../config/db');
const TicketRepository = require('../repositories/TicketRepository');
const { registrarTicketEnHub } = require('../services/HubSyncService');
const SlackService = require('../services/SlackService');
const TicketHistory = require('../repositories/TicketHistoryRepository');
const { FilterError } = require('../repositories/ProductivityRepository');
const { requireStaff } = require('../middleware/auth');

// Responsables antes de un cambio (solo si la petición toca ese campo), para avisar por Slack a los nuevos
async function assigneesBefore(id, body = {}) {
  if (body.assigned_to === undefined && body.assignee === undefined) return null;
  const ticket = await db('tickets').where({ id }).first('assigned_to');
  return ticket?.assigned_to || '';
}

// POST: Crear un nuevo ticket (Con Auditoría)
router.post('/', async (req, res) => {
  try {
    const ticketData = req.body;

    if (!ticketData.name || !ticketData.store_id || !ticketData.task_type) {
      return res.status(400).json({ 
        success: false, 
        error: 'Faltan campos obligatorios: name, store_id o task_type.' 
      });
    }

    // Solo el equipo puede crear tickets ya cerrados o en progreso; un cliente siempre crea OPEN
    const role = String(req.adminUser?.role || '').toLowerCase().trim();
    if (role !== 'admin' && role !== 'super admin') delete ticketData.status;

    const result = await TicketRepository.create(ticketData);

    if (req.logActivity) {
      req.logActivity(
        'CREAR_TICKET', 
        `Ticket "${result.serial_number || result.id}" (${ticketData.name}) creado para la tienda "${ticketData.store_id}"`
      );
    }

    SlackService.notifyAssignment(req, result);

    // El envío al Hub ya lo hace TicketRepository.create (antes se enviaba dos veces)

    res.status(201).json({ success: true, data: result });
  } catch (error) {
    console.error("Error capturado en backend:", error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// GET: Listar todos los tickets
router.get('/', async (req, res) => {
  try {
    const filters = {};
    if (req.query.is_apolo_sync === 'true' || req.query.is_apolo_sync === true) {
      filters.is_apolo_sync = true;
    }
    if (req.query.store_id) filters.store_id = String(req.query.store_id);

    // Filtros opcionales del listado (sin ellos se devuelve todo, como antes)
    if (req.query.status) filters.status = String(req.query.status);
    if (req.query.priority) filters.priority = String(req.query.priority);
    if (req.query.search) filters.search = String(req.query.search);
    if (req.query.assigned_to) filters.assigned_to = String(req.query.assigned_to);
    if (req.query.is_b2c === 'true' || req.query.is_b2c === 'false') filters.is_b2c = req.query.is_b2c === 'true';

    // Rol cliente: las tiendas permitidas se aplican en la consulta, antes de paginar
    // (si no, los totales y las páginas revelarían o mezclarían tickets de otras tiendas).
    if (Array.isArray(req.clientStoreIds)) filters.store_ids = req.clientStoreIds;

    const paginated = req.query.page !== undefined || req.query.limit !== undefined;
    let results;
    let pagination;
    if (paginated) {
      const pageData = await TicketRepository.getPage(filters, {
        page: req.query.page,
        limit: req.query.limit,
        sort: req.query.sort,
        order: req.query.order
      });
      results = pageData.rows;
      pagination = { page: pageData.page, limit: pageData.limit, total: pageData.total, totalPages: pageData.totalPages };
    } else {
      results = await TicketRepository.getAll(filters);
    }

    // ?fields=summary: sin la descripción (texto largo). Lo usa el dashboard, que solo cuenta tickets.
    if (req.query.fields === 'summary') {
      results = results.map(({ description, ...rest }) => rest);
    }
    // ?fields=list: descripción recortada a 300 caracteres (lo que muestra la tabla de Tickets
    // Totales como tooltip) conservando la marca [GMAIL_ID: ...] que usa para enlazar el correo.
    if (req.query.fields === 'list') {
      results = results.map((t) => {
        const d = t.description || '';
        if (d.length <= 300) return t;
        const gmailTag = d.match(/\[GMAIL_ID:\s*[a-zA-Z0-9]+\]/);
        return { ...t, description: d.slice(0, 300) + '…' + (gmailTag ? ` ${gmailTag[0]}` : ''), description_truncated: true };
      });
    }
    res.status(200).json(pagination ? { success: true, data: results, pagination } : { success: true, data: results });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, error: 'Error interno del servidor.' });
  }
});

// GET: Conteos del dashboard (totales, por estado, por tienda y los pendientes del usuario)
router.get('/stats', async (req, res) => {
  try {
    const assignee = req.adminUser?.name || req.adminUser?.email || null;
    res.status(200).json({ success: true, data: await TicketRepository.getStats(assignee) });
  } catch (error) {
    console.error('[TICKETS] Error en stats:', error.message);
    res.status(500).json({ success: false, error: 'Error interno del servidor.' });
  }
});

// GET: Histórico de atenciones para el PDF. ?from=AAAA-MM-DD&to=&scope=done|all&store_id=&daily=0 (store_id se puede repetir)
// Con ?count=1 devuelve solo la cantidad (vista previa del modal).
router.get('/history', requireStaff, async (req, res) => {
  try {
    const filters = TicketHistory.parseFilters(req.query);
    if (req.query.count === '1') return res.json({ success: true, data: { total: await TicketHistory.count(filters) } });
    const data = await TicketHistory.list(filters);
    req.logActivity?.('DESCARGAR_HISTORICO', `Histórico de atenciones del ${filters.from} al ${filters.to}${filters.storeIds.length ? ` (${filters.storeIds.join(', ')})` : ''}: ${data.length} tickets`);
    res.json({ success: true, data });
  } catch (error) {
    if (error instanceof FilterError) return res.status(400).json({ success: false, error: error.message });
    console.error('[TICKETS] Error en el histórico:', error.message);
    res.status(500).json({ success: false, error: 'No se pudo preparar el histórico.' });
  }
});

// GET: Un solo ticket (antes el detalle descargaba todos los tickets para buscar uno)
router.get('/:id', async (req, res) => {
  try {
    const ticket = await db('tickets').where({ id: req.params.id }).first();
    if (!ticket) return res.status(404).json({ success: false, error: 'Ticket no encontrado.' });
    res.status(200).json({ success: true, data: ticket });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, error: 'Error interno del servidor.' });
  }
});

// PATCH: Actualizar el estado de un ticket en Kanban (Con Auditoría)
router.patch('/:id/status', async (req, res) => {
  try {
    const { id } = req.params;
    const { status, assigned_to, assignee } = req.body;

    const validStatuses = ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'];
    
    if (!status || !validStatuses.includes(status)) {
      return res.status(400).json({ 
        success: false, 
        error: 'Estado inválido o ausente.' 
      });
    }

    const finalAssignee = assigned_to !== undefined ? assigned_to : assignee;
    const before = await assigneesBefore(id, req.body);
    const result = await TicketRepository.updateStatus(id, status, finalAssignee);
    
    if (!result) {
      return res.status(404).json({ success: false, error: 'Ticket no encontrado.' });
    }
    if (before !== null) SlackService.notifyAssignment(req, result, before);

    if (req.logActivity) {
      req.logActivity(
        'CAMBIAR_ESTADO_TICKET', 
        `Ticket ID ${id} (${result.serial_number || ''}) cambió a estado [${status}]${finalAssignee ? ` - Asignado a: ${finalAssignee}` : ''}`
      );
    }

    res.status(200).json({ success: true, data: result });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, error: 'Error interno del servidor.' });
  }
});

// PUT: Actualizar datos de un ticket (Con Auditoría)
router.put('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const before = await assigneesBefore(id, req.body);
    const updatedTicket = await TicketRepository.update(id, req.body);
    if (!updatedTicket) {
      return res.status(404).json({ success: false, error: 'Ticket no encontrado.' });
    }
    if (before !== null) SlackService.notifyAssignment(req, updatedTicket, before);

    if (req.logActivity) {
      req.logActivity(
        'EDITAR_TICKET', 
        `Ticket ID ${id} (${updatedTicket.serial_number || ''}) actualizado. Responsable: ${updatedTicket.assigned_to || 'Sin asignar'}`
      );
    }

    res.status(200).json({ success: true, data: updatedTicket });
  } catch (error) {
    console.error('Error al actualizar ticket:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

router.patch('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const before = await assigneesBefore(id, req.body);
    const updatedTicket = await TicketRepository.update(id, req.body);
    if (!updatedTicket) {
      return res.status(404).json({ success: false, error: 'Ticket no encontrado.' });
    }
    if (before !== null) SlackService.notifyAssignment(req, updatedTicket, before);

    if (req.logActivity) {
      req.logActivity(
        'EDITAR_TICKET', 
        `Ticket ID ${id} (${updatedTicket.serial_number || ''}) actualizado`
      );
    }

    res.status(200).json({ success: true, data: updatedTicket });
  } catch (error) {
    console.error('Error al actualizar ticket:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// POST: Clonar un ticket a otras tiendas (un ticket independiente por tienda)
router.post('/:id/clone', async (req, res) => {
  try {
    const storeIds = Array.isArray(req.body?.store_ids) ? req.body.store_ids : [];
    if (storeIds.length === 0) {
      return res.status(400).json({ success: false, error: 'Elige al menos una tienda.' });
    }
    if (storeIds.length > 30) {
      return res.status(400).json({ success: false, error: 'Máximo 30 tiendas por clonación.' });
    }

    const { source, created, skipped } = await TicketRepository.cloneToStores(req.params.id, storeIds);

    created.forEach((t) => SlackService.notifyAssignment(req, t));

    if (req.logActivity && created.length) {
      req.logActivity(
        'CLONAR_TICKET',
        `Ticket ${source.serial_number || source.id} clonado a: ${created.map((t) => `${t.store_id} (${t.serial_number})`).join(', ')}`
      );
    }
    res.status(201).json({ success: true, data: { created, skipped } });
  } catch (error) {
    if (error.status === 404) return res.status(404).json({ success: false, error: error.message });
    console.error('[TICKETS] Error clonando:', error.message);
    res.status(500).json({ success: false, error: 'No se pudo clonar el ticket.' });
  }
});

// DELETE: Borrar ticket (Con Auditoría)
router.delete('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const ticket = await db('tickets').where({ id }).first();

    if (ticket && ticket.description) {
      const match = ticket.description.match(/\[HUBSPOT_ID:\s*(\d+)\]/);
      if (match && match[1]) {
        const hsId = match[1];
        const token = process.env.HUBSPOT_ACCESS_TOKEN;

        if (token) {
          await fetch(`https://api.hubapi.com/crm/v3/objects/tickets/${hsId}`, {
            method: 'DELETE',
            headers: { 'Authorization': `Bearer ${token}` }
          });
        }
      }
    }

    await db('tickets').where({ id }).del();

    if (req.logActivity) {
      req.logActivity(
        'ELIMINAR_TICKET', 
        `Ticket ID ${id} (${ticket?.serial_number || ticket?.name || ''}) fue eliminado permanentemente`
      );
    }

    return res.json({ 
      success: true, 
      message: 'Ticket eliminado correctamente de Concorde y HubSpot.' 
    });
  } catch (error) {
    console.error('Error al eliminar ticket:', error);
    return res.status(500).json({ success: false, error: error.message });
  }
});

router.get('/:id/messages', async (req, res) => {
  try {
    const { id } = req.params;
    const messages = await db('ticket_messages')
      .where({ ticket_id: id })
      .orderBy('created_at', 'asc');
    
    res.json({ success: true, data: messages });
  } catch (error) {
    console.error('Error al obtener mensajes:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

router.post('/:id/messages', async (req, res) => {
  try {
    const { id } = req.params;
    const { sender, body } = req.body;
    
    if (!body) {
      return res.status(400).json({ success: false, error: 'El cuerpo del mensaje es requerido' });
    }

    const [newMessage] = await db('ticket_messages').insert({
      ticket_id: id,
      sender: sender || 'Usuario Desconocido',
      body: body
    }).returning('*');

    res.json({ success: true, data: newMessage });
  } catch (error) {
    console.error('Error al guardar mensaje:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

module.exports = router;