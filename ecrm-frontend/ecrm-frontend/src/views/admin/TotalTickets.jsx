import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import crmApi from '../../api/crmApi';

// Subcomponentes de la pantalla (antes en este mismo archivo) → ./TotalTickets/
import TicketsToolbar from './TotalTickets/TicketsToolbar';
import BulkActionsBar from './TotalTickets/BulkActionsBar';
import TicketsListView from './TotalTickets/TicketsListView';
import TicketsKanbanView from './TotalTickets/TicketsKanbanView';
import TicketsCalendarView from './TotalTickets/TicketsCalendarView';
import CreateTicketModal from './TotalTickets/CreateTicketModal';
import DayTicketsModal from './TotalTickets/DayTicketsModal';
import HistoryPdfModal from './TotalTickets/HistoryPdfModal';
import useTicketFilters from './TotalTickets/useTicketFilters';

const LIST_ITEMS_PER_PAGE = 20;
const SEARCH_DEBOUNCE_MS = 300;

// Lo que devuelve la API puede venir como arreglo plano o dentro de { data }
const unwrapList = (res) => (Array.isArray(res.data) ? res.data : (res.data?.data || []));

const readCurrentUser = () => {
  try {
    const payload = JSON.parse(window.atob(localStorage.getItem('crm_token').split('.')[1]));
    return payload.name || payload.email || '';
  } catch {
    return '';
  }
};

function TotalTickets() {
  const navigate = useNavigate();

  // 1. ESTADOS PRINCIPALES
  // En la vista Lista `tickets` es solo la página actual (el servidor filtra, ordena y pagina).
  // En Kanban y Calendario es el conjunto completo, que se filtra aquí como antes.
  const [tickets, setTickets] = useState([]);
  const [stores, setStores] = useState([]);
  const [adminUsers, setAdminUsers] = useState([]); // Usuarios reales de la BD
  const [selectedDayTickets, setSelectedDayTickets] = useState(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [initDone, setInitDone] = useState(false);
  const [ticketsLoaded, setTicketsLoaded] = useState(false);
  const [listLoading, setListLoading] = useState(false);
  const [calendarDate, setCalendarDate] = useState(new Date());

  // Totales de Activos / Cerrados de cada pestaña (de toda la tabla, no de la página)
  const [counts, setCounts] = useState({ B2B: { active: 0, closed: 0 }, B2C: { active: 0, closed: 0 } });
  const [pageInfo, setPageInfo] = useState({ total: 0, totalPages: 1 });

  // ESTADOS DE SELECCIÓN Y BÚSQUEDA
  const [selectedIds, setSelectedIds] = useState([]);

  // Filtro de asignación y ordenamiento
  const [currentUser] = useState(readCurrentUser);

  // FILTROS, ORDEN Y PÁGINA: viven en la dirección de la página (useTicketFilters)
  const { filters, page: listPage, updateFilters } = useTicketFilters();
  const viewMode = filters.vista;
  const ticketView = filters.canal;       // 'B2B' | 'B2C'
  const statusTab = filters.tab;          // 'ACTIVE' | 'CLOSED'
  const assigneeFilter = filters.responsable; // '' = Todos, 'ME' = Mis Tickets, 'UNASSIGNED' = Sin Asignar
  const apoloOnly = filters.apolo === '1';
  const statusFilter = statusTab === 'CLOSED' ? '' : filters.estado;
  const debouncedSearch = filters.q;      // Lo que se envía al servidor
  const sortConfig = { key: filters.orden, direction: filters.dir };
  const setListPage = (value) => updateFilters({ pagina: typeof value === 'function' ? value(listPage) : value });

  const [searchTerm, setSearchTerm] = useState(filters.q); // Lo que escribe el usuario
  const sentSearch = useRef(filters.q);

  // PAGINACIÓN KANBAN (6 por columna)
  const [kanbanPages, setKanbanPages] = useState({
    OPEN: 1,
    IN_PROGRESS: 1,
    RESOLVED: 1,
    CLOSED: 1
  });

  // Formulario de nuevo ticket
  const [formData, setFormData] = useState({
    name: '',
    description: '',
    store_id: '',
    priority: 'MEDIUM',
    task_type: 'CONSULTA',
    assigned_to: ''
  });

  const isList = viewMode === 'LIST';

  // Los filtros del servidor y la página forman la "llave" de la consulta de la lista
  const assignedParam = assigneeFilter === 'ME' ? currentUser
    : (assigneeFilter === 'UNASSIGNED' ? '__UNASSIGNED__' : assigneeFilter);
  const listParams = {
    fields: 'list', // descripción recortada a 300 caracteres (conserva [GMAIL_ID: ...])
    page: listPage,
    limit: LIST_ITEMS_PER_PAGE,
    status: statusFilter || statusTab,
    is_b2c: ticketView === 'B2C',
    sort: sortConfig.key,
    order: sortConfig.direction,
    ...(debouncedSearch.trim() ? { search: debouncedSearch.trim() } : {}),
    ...(assignedParam ? { assigned_to: assignedParam } : {}),
    ...(apoloOnly ? { is_apolo_sync: true } : {}),
    ...(filters.tienda ? { store_id: filters.tienda } : {}),
    ...(filters.prioridad ? { priority: filters.prioridad } : {})
  };
  const queryKey = isList ? JSON.stringify(listParams) : 'ALL';

  // Descarta respuestas viejas si el usuario cambió de filtro mientras llegaban
  const requestSeq = useRef(0);
  const latestQuery = useRef({ isList, listParams, setListPage });
  // Se actualiza en un efecto declarado antes del que pide los tickets, así siempre lee la consulta vigente
  useEffect(() => {
    latestQuery.current = { isList, listParams, setListPage };
  });

  const fetchTickets = useCallback(async () => {
    const seq = ++requestSeq.current;
    const { isList: listMode, listParams: params } = latestQuery.current;
    setListLoading(true);
    try {
      const res = listMode
        ? await crmApi.get('/tickets', { params })
        : await crmApi.get('/tickets?fields=list');
      if (seq !== requestSeq.current) return;

      const rows = unwrapList(res);
      setTickets(rows);

      if (listMode) {
        const pagination = res.data?.pagination;
        if (pagination) {
          setPageInfo({ total: pagination.total, totalPages: pagination.totalPages });
          // Si se borró la última página, vuelve a la última que exista
          if (rows.length === 0 && pagination.page > 1 && pagination.totalPages < pagination.page) {
            latestQuery.current.setListPage(pagination.totalPages);
          }
        } else {
          setPageInfo({ total: rows.length, totalPages: 1 });
        }
      }
    } catch (error) {
      console.error(error);
    } finally {
      if (seq === requestSeq.current) {
        setListLoading(false);
        setTicketsLoaded(true);
      }
    }
  }, []);

  const fetchCounts = useCallback(async () => {
    try {
      const res = await crmApi.get('/tickets/stats');
      const stats = res.data?.data;
      if (stats) {
        const closed = Number(stats.by_status?.CLOSED || 0);
        const totals = { active: Math.max(Number(stats.total || 0) - closed, 0), closed };
        setCounts({ B2B: stats.by_channel?.b2b || totals, B2C: stats.by_channel?.b2c || totals });
      }
    } catch (error) {
      console.error(error);
    }
  }, []);

  // Recarga lo que depende de los datos (después de crear, editar o borrar)
  const refreshData = useCallback(() => {
    fetchTickets();
    fetchCounts();
  }, [fetchTickets, fetchCounts]);

  // Carga inicial: tiendas, responsables y totales (los tickets los pide el efecto de abajo)
  useEffect(() => {
    const loadStatic = async () => {
      try {
        const [storesRes, usersRes] = await Promise.all([
          crmApi.get('/stores'),
          crmApi.get('/users/admins')
        ]);

        if (storesRes.data) {
          const parsedStores = Array.isArray(storesRes.data) ? storesRes.data : (storesRes.data.data || []);
          setStores(parsedStores);
          if (parsedStores.length > 0) {
            setFormData(prev => ({ ...prev, store_id: parsedStores[0].id }));
          }
        }

        if (usersRes.data && usersRes.data.success) {
          setAdminUsers(usersRes.data.data || []);
        }
      } catch (error) {
        console.error(error);
      } finally {
        setInitDone(true);
      }
    };

    loadStatic();
    fetchCounts();
  }, [fetchCounts]);

  // Pide los tickets cada vez que cambia algo de la consulta (filtros, orden, página o vista)
  useEffect(() => {
    fetchTickets();
  }, [queryKey, fetchTickets]);

  // El buscador espera a que el usuario deje de escribir antes de consultar
  useEffect(() => {
    if (searchTerm === sentSearch.current) return undefined;
    const timer = setTimeout(() => {
      sentSearch.current = searchTerm;
      updateFilters({ q: searchTerm });
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchTerm]);

  // Si la búsqueda cambió desde fuera (ej. clic en "Tickets Totales" del menú), se refleja en el campo
  useEffect(() => {
    if (filters.q !== sentSearch.current) {
      sentSearch.current = filters.q;
      setSearchTerm(filters.q);
    }
  }, [filters.q]);

  // Limpiar seleccionados al cambiar filtros, página o vista
  useEffect(() => {
    setSelectedIds([]);
  }, [queryKey]);

  // 2. FILTRADO LOCAL (solo Kanban y Calendario; la Lista ya llega filtrada y ordenada del servidor)
  const searchedTickets = isList ? tickets : tickets
    .filter(t => (ticketView === 'B2B' ? !t.is_b2c : t.is_b2c))
    .filter(t => !apoloOnly || t.is_apolo_sync)
    .filter(t => !filters.tienda || String(t.store_id) === filters.tienda)
    .filter(t => !filters.prioridad || t.priority === filters.prioridad)
    .filter(t => !statusFilter || t.status === statusFilter)
    .filter(t => (statusTab === 'CLOSED' ? t.status === 'CLOSED' : t.status !== 'CLOSED'))
    .filter(t => {
      if (assigneeFilter === '') return true;

      const hasAssignee = t.assigned_to && t.assigned_to.trim() !== '';
      if (assigneeFilter === 'UNASSIGNED') return !hasAssignee;
      if (!hasAssignee) return false;

      const asignados = t.assigned_to.split(',').map(n => n.trim().toLowerCase());

      if (assigneeFilter === 'ME') {
        return asignados.some(a => a.includes(currentUser.toLowerCase()) || currentUser.toLowerCase().includes(a));
      }

      // Compara el nombre exacto extraído de la BD con lo que haya tipeado el usuario en el ticket
      return asignados.some(a => a.includes(assigneeFilter.toLowerCase()) || assigneeFilter.toLowerCase().includes(a));
    })
    .filter(t => {
      if (!searchTerm.trim()) return true;
      const term = searchTerm.toLowerCase().trim();
      return (
        String(t.serial_number || t.id || '').toLowerCase().includes(term) ||
        String(t.name || '').toLowerCase().includes(term) ||
        String(t.store_id || '').toLowerCase().includes(term)
      );
    });

  const handleSort = (key) => {
    let direction = 'asc';
    if (sortConfig.key === key && sortConfig.direction === 'asc') direction = 'desc';
    updateFilters({ orden: key, dir: direction });
  };

  // EDICIÓN INDIVIDUAL EN LÍNEA
  const handleSingleFieldChange = async (ticketId, field, value) => {
    try {
      if (field === 'status') {
        await crmApi.patch(`/tickets/${ticketId}/status`, { status: value });
      } else {
        await crmApi.put(`/tickets/${ticketId}`, { [field]: value });
      }
      setTickets(prev => prev.map(t => t.id === ticketId ? { ...t, [field]: value } : t));
      // En la lista un cambio de estado (o de tienda) puede sacar el ticket de la vista actual
      if (isList) fetchTickets();
      if (field === 'status') fetchCounts();
    } catch (error) {
      console.error(`Error actualizando ${field}:`, error);
      alert(`No se pudo guardar el cambio de ${field} en la base de datos.`);
      refreshData(); // Recarga los datos reales si falló
    }
  };

  // SELECCIÓN MASIVA (la página visible en la lista; todo lo filtrado en las otras vistas)
  const handleSelectAll = (e) => {
    if (e.target.checked) {
      setSelectedIds(searchedTickets.map(t => t.id));
    } else {
      setSelectedIds([]);
    }
  };

  const handleSelectOne = (e, ticketId) => {
    e.stopPropagation();
    if (selectedIds.includes(ticketId)) {
      setSelectedIds(selectedIds.filter(id => id !== ticketId));
    } else {
      setSelectedIds([...selectedIds, ticketId]);
    }
  };

  // ACTUALIZACIÓN MASIVA (ESTADO, PRIORIDAD, TIPO TAREA, STORE ID)
  const handleBulkUpdate = async (field, value) => {
    if (value === '' || value === undefined || selectedIds.length === 0) return;
    try {
      await Promise.all(
        selectedIds.map(id => {
          if (field === 'status') {
            return crmApi.patch(`/tickets/${id}/status`, { status: value });
          }
          return crmApi.put(`/tickets/${id}`, { [field]: value });
        })
      );
      setTickets(prev => prev.map(t => selectedIds.includes(t.id) ? { ...t, [field]: value } : t));
      setSelectedIds([]);
      alert(`Se actualizó ${field} en ${selectedIds.length} ticket(s) seleccionado(s).`);
      refreshData();
    } catch (error) {
      console.error('Error en actualización masiva:', error);
      alert('Ocurrió un error al guardar los cambios masivos.');
      refreshData();
    }
  };

  // ASIGNACIÓN MASIVA: agregar a alguien, dejarlo como único responsable o quitar a todos
  const handleBulkAssign = async (mode, name) => {
    const changes = tickets
      .filter(t => selectedIds.includes(t.id))
      .map(t => {
        const current = String(t.assigned_to || '').split(',').map(n => n.trim()).filter(Boolean);
        const next = mode === 'clear' ? [] : mode === 'only' ? [name] : [...new Set([...current, name])];
        return { id: t.id, before: current.join(', '), after: next.join(', ') };
      })
      .filter(c => c.before !== c.after);
    if (changes.length === 0) {
      alert('Los tickets seleccionados ya estaban así.');
      return;
    }
    const results = await Promise.allSettled(changes.map(c => crmApi.put(`/tickets/${c.id}`, { assigned_to: c.after })));
    const failed = results.filter(r => r.status === 'rejected').length;
    setSelectedIds([]);
    alert(failed
      ? `Se actualizaron ${changes.length - failed} ticket(s); ${failed} no se pudieron guardar.`
      : `Responsable actualizado en ${changes.length} ticket(s).`);
    refreshData();
  };

  // ELIMINACIÓN MASIVA DE TICKETS
  const handleBulkDelete = async () => {
    if (selectedIds.length === 0) return;
    const confirmDelete = window.confirm(`¿Estás seguro de que deseas ELIMINAR PERMANENTEMENTE ${selectedIds.length} ticket(s) seleccionado(s)?`);
    if (!confirmDelete) return;

    try {
      await Promise.all(
        selectedIds.map(id => crmApi.delete(`/tickets/${id}`))
      );
      setTickets(prev => prev.filter(t => !selectedIds.includes(t.id)));
      setSelectedIds([]);
      alert(`Se eliminaron ${selectedIds.length} ticket(s) correctamente.`);
      refreshData();
    } catch (error) {
      console.error('Error en eliminación masiva:', error);
      alert('Ocurrió un error al intentar eliminar algunos tickets.');
      refreshData();
    }
  };

  // Drag and Drop Kanban
  const handleDragStart = (e, ticketId) => { e.dataTransfer.setData('text/plain', ticketId); };

  const handleDrop = (e, newStatus) => {
    e.preventDefault();
    const ticketId = e.dataTransfer.getData('text/plain');
    if (ticketId) handleSingleFieldChange(ticketId, 'status', newStatus);
  };

  const handleCreateTicket = async (e) => {
    e.preventDefault();
    if (!formData.store_id) {
      alert("Selecciona una tienda válida.");
      return;
    }

    try {
      const { extra_store_ids: extraStores = [], ...ticketPayload } = formData;
      const response = await crmApi.post('/tickets', ticketPayload);
      if (response.data.success || response.status === 201) {
        const created = response.data?.data;
        // Mismo pedido para otras tiendas: se clona como SOP-…A, B, C…
        let clonedMsg = '';
        if (created?.id && extraStores.length > 0) {
          try {
            const cloneRes = await crmApi.post(`/tickets/${created.id}/clone`, { store_ids: extraStores });
            const copies = cloneRes.data?.data?.created || [];
            clonedMsg = `\nTambién se creó para ${copies.length} tienda(s): ${copies.map((t) => t.serial_number).join(', ')}`;
          } catch {
            clonedMsg = '\n⚠️ El ticket principal se creó, pero no se pudo clonar a las otras tiendas.';
          }
        }
        alert(`Ticket ${created?.serial_number || ''} creado exitosamente${clonedMsg}`);
        setShowCreateModal(false);
        setFormData(prev => ({
          ...prev,
          name: '',
          description: '',
          priority: 'MEDIUM',
          task_type: 'CONSULTA',
          assigned_to: '',
          extra_store_ids: []
        }));
        refreshData();
      }
    } catch (error) {
      console.error(error);
      alert("Error al registrar el ticket.");
    }
  };

  if (!initDone || !ticketsLoaded) return <div className="crm-text-loading">Cargando operaciones...</div>;

  return (
    <div>
      {/* CABECERA Y CONTROLES */}
      <TicketsToolbar
        filters={filters}
        updateFilters={updateFilters}
        searchTerm={searchTerm}
        setSearchTerm={setSearchTerm}
        onClear={() => {
          sentSearch.current = '';
          setSearchTerm('');
          updateFilters({ responsable: '', tienda: '', prioridad: '', estado: '', apolo: '', q: '' });
        }}
        adminUsers={adminUsers}
        stores={stores}
        counts={counts[ticketView]}
        onNewTicket={() => setShowCreateModal(true)}
        onHistory={() => setShowHistory(true)}
      />

      {showHistory && <HistoryPdfModal stores={stores} onClose={() => setShowHistory(false)} />}

      {/* BARRA DE ACCIONES MASIVAS (EDICIÓN Y ELIMINACIÓN) */}
      {isList && selectedIds.length > 0 && (
        <BulkActionsBar
          selectedIds={selectedIds}
          setSelectedIds={setSelectedIds}
          stores={stores}
          adminUsers={adminUsers}
          handleBulkUpdate={handleBulkUpdate}
          handleBulkAssign={handleBulkAssign}
          handleBulkDelete={handleBulkDelete}
        />
      )}

      {/* VISTA 1: LISTA (paginada desde el servidor) */}
      {isList && (
        <TicketsListView
          tickets={tickets}
          total={pageInfo.total}
          listPage={listPage}
          setListPage={setListPage}
          listItemsPerPage={LIST_ITEMS_PER_PAGE}
          totalListPages={pageInfo.totalPages}
          listLoading={listLoading}
          sortConfig={sortConfig}
          handleSort={handleSort}
          selectedIds={selectedIds}
          handleSelectAll={handleSelectAll}
          handleSelectOne={handleSelectOne}
          stores={stores}
          adminUsers={adminUsers}
          handleSingleFieldChange={handleSingleFieldChange}
          navigate={navigate}
        />
      )}

      {/* VISTA 2: KANBAN */}
      {viewMode === 'KANBAN' && (
        <TicketsKanbanView
          tickets={searchedTickets}
          statusTab={statusTab}
          kanbanPages={kanbanPages}
          setKanbanPages={setKanbanPages}
          handleDrop={handleDrop}
          handleDragStart={handleDragStart}
          handleSingleFieldChange={handleSingleFieldChange}
        />
      )}

      {/* VISTA 3: CALENDARIO */}
      {viewMode === 'CALENDAR' && (
        <TicketsCalendarView
          tickets={searchedTickets}
          calendarDate={calendarDate}
          setCalendarDate={setCalendarDate}
          onSelectDay={setSelectedDayTickets}
        />
      )}

      {/* MODAL CREAR TICKET */}
      {showCreateModal && (
        <CreateTicketModal
          formData={formData}
          setFormData={setFormData}
          stores={stores}
          adminUsers={adminUsers}
          onSubmit={handleCreateTicket}
          onClose={() => setShowCreateModal(false)}
        />
      )}

      {/* MODAL CALENDARIO DIA */}
      {selectedDayTickets && (
        <DayTicketsModal
          selectedDayTickets={selectedDayTickets}
          onClose={() => setSelectedDayTickets(null)}
        />
      )}
    </div>
  );
}

export default TotalTickets;
