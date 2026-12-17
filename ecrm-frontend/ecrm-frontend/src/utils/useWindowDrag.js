import { useCallback, useEffect, useRef, useState } from 'react';

// Ventanas flotantes (M.A.C.H.2 y la terminal): se mueven arrastrando la barra de título
// y la última que se toca queda adelante. En celular ocupan su lugar fijo y no se arrastran.
let topLayer = 10000;
const EDGE = 4;
const BAR = 34; // alto de la barra que siempre debe quedar a la vista
const isMobile = () => window.innerWidth <= 820;

const limit = (left, top, width) => ({
  left: Math.min(Math.max(left, EDGE), Math.max(EDGE, window.innerWidth - width - EDGE)),
  top: Math.min(Math.max(top, EDGE), Math.max(EDGE, window.innerHeight - BAR - EDGE)),
});

export function useWindowDrag() {
  const windowRef = useRef(null);
  const start = useRef(null);
  const [pos, setPos] = useState(null); // null = lugar por defecto (CSS)
  const [layer, setLayer] = useState(null);
  const [mobile, setMobile] = useState(isMobile);

  useEffect(() => {
    const onResize = () => {
      setMobile(isMobile());
      setPos((p) => p && limit(p.left, p.top, windowRef.current?.offsetWidth || 300));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const bringToFront = useCallback(() => {
    topLayer += 1;
    setLayer(topLayer);
  }, []);

  const onPointerDown = (e) => {
    if (mobile || e.button !== 0 || e.target.closest('button')) return;
    const rect = windowRef.current.getBoundingClientRect();
    start.current = { x: e.clientX - rect.left, y: e.clientY - rect.top, width: rect.width };
    e.currentTarget.setPointerCapture?.(e.pointerId);
    e.preventDefault(); // no seleccionar el texto de la barra
  };
  const onPointerMove = (e) => {
    const s = start.current;
    if (s) setPos(limit(e.clientX - s.x, e.clientY - s.y, s.width));
  };
  const onPointerEnd = () => { start.current = null; };

  return {
    windowRef,
    bringToFront,
    windowStyle: {
      ...(pos && !mobile ? { left: pos.left, top: pos.top, right: 'auto', bottom: 'auto' } : {}),
      ...(layer ? { zIndex: layer } : {}),
    },
    barProps: {
      onPointerDown, onPointerMove, onPointerUp: onPointerEnd, onPointerCancel: onPointerEnd,
      onDoubleClick: (e) => { if (!e.target.closest('button')) setPos(null); }, // vuelve a su lugar
      style: mobile ? undefined : { cursor: 'move', touchAction: 'none', userSelect: 'none' },
    },
  };
}
