import { useSearchParams } from 'react-router-dom';

// Filtros de la pantalla de tickets guardados en la dirección (?tienda=...&pagina=2):
// al volver del detalle, recargar o compartir el enlace se conservan.
const DEFAULTS = {
  vista: 'LIST',        // LIST | KANBAN | CALENDAR
  canal: 'B2B',         // B2B | B2C
  tab: 'ACTIVE',        // ACTIVE | CLOSED
  responsable: '',      // '' = todos, ME, UNASSIGNED o un nombre
  tienda: '',
  prioridad: '',
  estado: '',
  apolo: '',            // '1' = solo Apolo
  q: '',
  orden: 'created_at',
  dir: 'desc',
  pagina: '1'
};

export default function useTicketFilters() {
  const [params, setParams] = useSearchParams();
  const filters = Object.fromEntries(Object.entries(DEFAULTS).map(([k, def]) => [k, params.get(k) ?? def]));
  const page = Math.max(parseInt(filters.pagina, 10) || 1, 1);

  // Cambia varios filtros a la vez. Salvo que se indique la página, vuelve a la primera.
  const updateFilters = (patch) => {
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      Object.entries({ pagina: '1', ...patch }).forEach(([k, v]) => {
        const value = String(v ?? '');
        if (value === DEFAULTS[k]) next.delete(k);
        else next.set(k, value);
      });
      return next;
    }, { replace: true });
  };

  return { filters, page, updateFilters };
}
