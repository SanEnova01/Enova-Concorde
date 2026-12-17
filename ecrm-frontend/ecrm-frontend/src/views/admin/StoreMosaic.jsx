import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import './storeMosaic.css';

/**
 * Mosaico de tiendas: un cuadro por logo, todas a la vez y sin paginación.
 * El tamaño se calcula para que entren en pantalla; si son demasiadas, se respeta un mínimo y se hace scroll.
 * Con el mouse o el teclado se muestran los datos y el clic abre la tienda.
 * En pantallas táctiles el primer toque muestra los datos y el segundo (o "Abrir tienda") la abre.
 */
const GAP = 8;
const MIN_TILE = 76;
const MAX_TILE = 150;
const CARD_WIDTH = 270;
const PAGE_MARGIN = 48; // espacio superior e inferior de la página
const isMobile = () => window.innerWidth <= 820;

// El cuadro más grande con el que todas las tiendas entran en el espacio disponible
function fitTile(count, width, height) {
  let best = MIN_TILE;
  const maxCols = Math.max(1, Math.floor((width + GAP) / (MIN_TILE + GAP)));
  for (let cols = 1; cols <= maxCols; cols++) {
    const tile = (width + GAP) / cols - GAP;
    const rows = Math.ceil(count / cols);
    const size = Math.min(tile, (height + GAP) / rows - GAP);
    if (size > best) best = size;
  }
  return Math.floor(Math.min(MAX_TILE, best));
}

const Logo = ({ src, name }) => {
  const [failed, setFailed] = useState(false);
  if (!src || failed) return <span className="store-tile__name">{name || 'Sin nombre'}</span>;
  return <img src={src} alt="" draggable="false" onError={() => setFailed(true)} />;
};

const StoreMosaic = ({ clients, getLogoUrl, getTechBadgeStyle }) => {
  const gridRef = useRef(null);
  const cardRef = useRef(null);
  const pointerRef = useRef('mouse');
  const [tile, setTile] = useState(110);
  const [active, setActive] = useState(null); // { client, rect, touch }
  const count = clients.length;

  useLayoutEffect(() => {
    const grid = gridRef.current;
    if (!grid) return undefined;
    const page = grid.parentElement; // incluye el título y los filtros que van arriba
    const measure = () => {
      if (isMobile()) return;
      const used = grid.getBoundingClientRect().top - page.getBoundingClientRect().top;
      setTile(fitTile(count, grid.clientWidth, Math.max(320, window.innerHeight - used - PAGE_MARGIN)));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(grid);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [count]);

  // Ubica la ventanita al lado del cuadro, siempre dentro de la pantalla
  useLayoutEffect(() => {
    const card = cardRef.current;
    if (!card || !active) return;
    const { rect } = active;
    const { offsetWidth: w, offsetHeight: h } = card;
    const edge = 8;
    let left;
    let top;
    if (isMobile()) {
      left = rect.left + rect.width / 2 - w / 2;
      top = rect.bottom + edge + h < window.innerHeight - 76 ? rect.bottom + edge : rect.top - h - edge;
    } else {
      left = rect.right + edge + w < window.innerWidth ? rect.right + edge : rect.left - w - edge;
      top = rect.top + rect.height / 2 - h / 2;
    }
    card.style.left = `${Math.max(edge, Math.min(left, window.innerWidth - w - edge))}px`;
    card.style.top = `${Math.max(edge, Math.min(top, window.innerHeight - h - edge))}px`;
    card.style.visibility = 'visible';
  }, [active]);

  const isOpen = !!active;
  useEffect(() => {
    if (!isOpen) return undefined;
    const close = () => setActive(null);
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    const onDown = (e) => {
      if (!e.target.closest?.('.store-tile, .store-card')) close();
    };
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown);
    return () => {
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onDown);
    };
  }, [isOpen]);

  const show = (client, element, touch = false) => setActive({ client, touch, rect: element.getBoundingClientRect() });
  const selected = active?.client;

  return (
    <>
      <div ref={gridRef} className="store-mosaic" style={{ '--tile': `${tile}px`, '--gap': `${GAP}px` }}>
        {clients.map((client) => (
          // Enlace real: permite clic derecho, Ctrl+clic y botón central para abrir en otra pestaña
          <Link
            key={client.id}
            to={`/admin/clientes/${client.id}`}
            className={`store-tile${selected?.id === client.id ? ' is-active' : ''}`}
            aria-label={client.name}
            aria-describedby={selected?.id === client.id ? 'store-card' : undefined}
            onPointerEnter={(e) => { if (e.pointerType === 'mouse') show(client, e.currentTarget); }}
            onPointerLeave={(e) => { if (e.pointerType === 'mouse') setActive(null); }}
            onPointerDown={(e) => { pointerRef.current = e.pointerType; }}
            onFocus={(e) => { if (e.currentTarget.matches(':focus-visible')) show(client, e.currentTarget); }}
            onBlur={() => setActive((now) => (now?.touch ? now : null))}
            onClick={(e) => {
              if (pointerRef.current !== 'touch' || selected?.id === client.id) return;
              e.preventDefault();
              show(client, e.currentTarget, true);
            }}
          >
            <Logo src={getLogoUrl(client.logo_url)} name={client.name} />
          </Link>
        ))}
      </div>

      {selected && createPortal(
        <div ref={cardRef} id="store-card" role="tooltip" className={`store-card${active.touch ? ' is-touch' : ''}`} style={{ width: CARD_WIDTH }}>
          <div className="store-card__head">
            <strong>{selected.name}</strong>
            <span className="crm-badge">{selected.plan_type}</span>
          </div>
          <dl>
            <dt>ID</dt><dd>{selected.id}</dd>
            <dt>Asignado a</dt><dd>{selected.assigned_to || 'Sin asignar'}</dd>
            <dt>Tecnología</dt><dd><span style={{ ...getTechBadgeStyle(selected.tecnologia), marginLeft: 0 }}>{selected.tecnologia || 'No indicada'}</span></dd>
            <dt>Web</dt><dd>{selected.web || 'No indicada'}</dd>
            <dt>Tickets</dt><dd>{selected.ticket_count}</dd>
          </dl>
          {active.touch && <Link to={`/admin/clientes/${selected.id}`} className="store-card__open">Abrir tienda</Link>}
        </div>,
        document.body
      )}
    </>
  );
};

export default StoreMosaic;
