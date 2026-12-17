import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Link, useLocation } from 'react-router-dom';
import crmApi from '../../../api/crmApi';
import { startVisiblePolling } from '../../../utils/visiblePolling';
import { useWindowDrag } from '../../../utils/useWindowDrag';
import Hologram from './Hologram';
import './mach2.css';

/**
 * M.A.C.H.2 — Módulo Autónomo de Concorde para Helpdesk.
 * Asistente para admin y super admin en todas las vistas de /admin (se monta una sola vez en App.jsx,
 * así la conversación y el panel abierto se mantienen al cambiar de página). Solo consulta datos: no modifica nada.
 * La IA corre en el backend (/api/pet/talk → Vercel AI Gateway); la llave nunca llega al navegador.
 * Se controla desde Configuración → Ajustes.
 */
const CRITICAL_OPEN = 50;
const MAX_MESSAGES = 30;
const FALLBACK_CONFIG = { enabled: true, ai_enabled: false, ai_available: false, proactive_minutes: 0, actions: { alerts: true, chat: true } };

const SUGGESTIONS = [
  { label: '¿Qué debería atender primero hoy?' },
  { label: 'Buscar los datos de una tienda', fill: 'Dame los datos de contacto y la tecnología de ' },
  { label: 'Diagnosticar un problema en Shopify', fill: 'En una tienda Shopify, ' },
  { label: 'Diagnosticar un problema en WooCommerce', fill: 'En una tienda WooCommerce, ' },
  { label: '¿Cómo se crea un ticket desde un correo?' },
];

const TOOL_LABELS = {
  buscar_tienda: 'tiendas', ver_ticket: 'ticket', buscar_tickets: 'tickets', tickets_de_tienda: 'tickets de la tienda',
  metricas_tienda: 'métricas', alertas_tienda: 'alertas', conocimiento_tienda: 'base de conocimiento',
  guia_plataforma: 'guía de la plataforma', guia_concorde: 'guía de Concorde', productividad_equipo: 'productividad',
};

const isMobileViewport = () => window.matchMedia('(max-width: 820px)').matches;
const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const orbSize = (mobile) => (mobile ? 64 : 96); // lado del holograma cerrado
// beside = detalle del ticket: deja libre la esquina, donde está el botón del chat del ticket
const defaultPos = (mobile, beside) => (mobile ? { right: beside ? 82 : 14, bottom: 84 } : { right: beside ? 108 : 24, bottom: 24 });
const EMPTY_STATS = { by_status: {}, mine: [] };

// Sesión actual (el backend vuelve a exigir el rol en /api/pet)
const readSession = () => {
  try {
    const payload = JSON.parse(window.atob(window.localStorage.getItem('crm_token').split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    const staff = ['admin', 'super admin'].includes(String(payload.role || '').toLowerCase().trim());
    return staff ? { key: `mach2-chat:${payload.id || payload.email}` } : null;
  } catch {
    return null;
  }
};

// La conversación dura lo que dure la pestaña, separada por usuario
const readChat = (key) => {
  try { return JSON.parse(window.sessionStorage.getItem(key)) || []; } catch { return []; }
};

// **negrita** y enlaces a los tickets que el backend confirmó que existen. Nunca se inserta HTML de la IA.
const renderText = (text, tickets = {}, onOpen) => String(text).split(/(\*\*[^*\n]+\*\*|\b(?:SOP|HUB)-\d{4}-\d{4,}[A-Z]*\b)/g).map((part, i) => {
  if (/^\*\*/.test(part)) return <strong key={i}>{part.slice(2, -2)}</strong>;
  if (tickets?.[part]) return <Link key={i} to={`/admin/tickets/${tickets[part]}`} onClick={onOpen}>{part}</Link>;
  return part;
});

const Mach2 = () => {
  const { pathname } = useLocation();
  const beside = /^\/admin\/tickets\/[^/]+/.test(pathname);
  const [session] = useState(readSession);
  const [config, setConfig] = useState(null);
  const [ticketStats, setTicketStats] = useState(EMPTY_STATS);
  const [mobile, setMobile] = useState(isMobileViewport);
  const [still] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [criticalSeen, setCriticalSeen] = useState(false); // aviso de carga crítica ya cerrado
  const [chat, setChat] = useState(() => (session ? readChat(session.key) : []));
  const [input, setInput] = useState('');
  const [thinking, setThinking] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [pos, setPos] = useState(null); // null = esquina por defecto; cambia al arrastrarlo
  const [dragging, setDragging] = useState(false);

  const { windowRef, windowStyle, barProps, bringToFront } = useWindowDrag();
  const drag = useRef(null);
  const logRef = useRef(null);
  const inputRef = useRef(null);
  const speakTimer = useRef(null);
  const busy = useRef(false);

  const stats = ticketStats.by_status || {};
  const openTickets = Number(stats.OPEN || 0) + Number(stats.IN_PROGRESS || 0);
  const mine = (ticketStats.mine || []).length;
  const actions = config?.actions || FALLBACK_CONFIG.actions;
  const critical = actions.alerts && openTickets >= CRITICAL_OPEN;

  useEffect(() => {
    if (!session) return undefined;
    try { window.localStorage.removeItem('concorde-pixel-pet-v2'); } catch { /* progreso de la antigua mascota */ }
    const load = () => crmApi.get('/pet/config')
      .then((res) => setConfig(res.data?.data?.actions ? res.data.data : FALLBACK_CONFIG))
      .catch(() => setConfig((prev) => prev || FALLBACK_CONFIG));
    load();
    return startVisiblePolling(load, 5 * 60 * 1000);
  }, [session]);

  // Números de tickets: solo si está encendido, cada minuto y con la pestaña visible
  const enabled = !!config?.enabled;
  useEffect(() => {
    if (!session || !enabled) return undefined;
    const load = () => crmApi.get('/tickets/stats')
      .then((res) => { if (res.data?.data) setTicketStats(res.data.data); })
      .catch(() => { /* se mantienen los últimos números */ });
    load();
    return startVisiblePolling(load, 60 * 1000);
  }, [session, enabled]);

  useEffect(() => {
    if (!session) return;
    try { window.sessionStorage.setItem(session.key, JSON.stringify(chat)); } catch { /* sin almacenamiento */ }
  }, [chat, session]);

  useEffect(() => {
    const onResize = () => {
      setMobile(isMobileViewport());
      setPos(null);
    };
    window.addEventListener('resize', onResize);
    return () => { window.removeEventListener('resize', onResize); window.clearTimeout(speakTimer.current); };
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    if (!isMobileViewport()) inputRef.current?.focus();
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [chat, thinking, open]);

  const speak = useCallback((text) => {
    setSpeaking(true);
    window.clearTimeout(speakTimer.current);
    speakTimer.current = window.setTimeout(() => setSpeaking(false), clamp(text.length * 35, 1500, 7000));
  }, []);

  const send = async (message) => {
    const text = message.trim();
    if (!text || busy.current) return;
    busy.current = true;
    const history = chat.filter((m) => m.source !== 'error').slice(-8).map(({ from, text: t }) => ({ from, text: t }));
    const add = (m) => setChat((prev) => [...prev, m].slice(-MAX_MESSAGES));
    setInput('');
    setThinking(true);
    add({ from: 'user', text });
    try {
      const res = await crmApi.post('/pet/talk', { message: text, mode: 'chat', history });
      const data = res.data?.data;
      if (!data?.reply) throw new Error('sin respuesta');
      add({ from: 'mach', text: data.reply, consultas: data.consultas, tickets: data.tickets });
      speak(data.reply);
    } catch (err) {
      add({ from: 'mach', text: err.response?.data?.error || 'No pude conectarme con Concorde. Vuelve a intentarlo en un momento.', source: 'error' });
    } finally {
      busy.current = false;
      setThinking(false);
    }
  };

  // Avisos espontáneos cada N minutos (Configuración), con la pestaña visible y el panel cerrado
  useEffect(() => {
    const minutes = config?.proactive_minutes || 0;
    if (!config?.enabled || minutes <= 0 || open) return undefined;
    return startVisiblePolling(async () => {
      if (busy.current) return;
      try {
        const { data } = await crmApi.post('/pet/talk', { mode: 'tip' });
        if (data?.data?.reply) { setNote(data.data.reply); speak(data.data.reply); }
      } catch { /* un aviso perdido no molesta a nadie */ }
    }, minutes * 60 * 1000);
  }, [config, open, speak]);

  if (!session || !config?.enabled) return null;

  const state = thinking ? 'thinking' : speaking ? 'speaking' : critical ? 'alert' : 'idle';
  const size = orbSize(mobile);
  const place = pos || defaultPos(mobile, beside);
  const openPanel = () => { setNote(''); setOpen(true); };
  const visibleNote = note || (critical && !criticalSeen ? `Carga crítica: ${openTickets} tickets activos.` : '');

  const onPointerDown = (e) => {
    drag.current = { x: e.clientX, y: e.clientY, pos: place, moved: false };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.moved && Math.abs(dx) + Math.abs(dy) < 6) return;
    d.moved = true;
    setDragging(true);
    setPos({
      right: clamp(d.pos.right - dx, 6, window.innerWidth - size - 20),
      bottom: clamp(d.pos.bottom - dy, mobile ? 72 : 6, window.innerHeight - size - 42),
    });
  };
  const onPointerEnd = () => { window.setTimeout(() => { drag.current = null; }, 0); setDragging(false); };

  if (!open) {
    return (
      <div className="mach mach-orb" style={place}>
        {visibleNote && !dragging && (
          <div className="mach-note" role="status">
            <button type="button" className="mach-note__text" onClick={openPanel}>{visibleNote.replace(/\*\*/g, "")}</button>
            <button type="button" className="mach-note__close" onClick={() => { if (note) setNote(''); else setCriticalSeen(true); }} aria-label="Cerrar aviso">✕</button>
          </div>
        )}
        <button
          type="button"
          className={`mach-window mach-orb__button${dragging ? ' is-dragging' : ''}`}
          aria-label="Abrir M.A.C.H.2, el asistente de Concorde"
          title="M.A.C.H.2"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
          onClick={() => { if (!drag.current?.moved) openPanel(); }}
        >
          <span className="mach-orb__label">M.A.C.H.2</span>
          <span className="mach-screen"><Hologram size={size} state={state} still={still} /></span>
        </button>
      </div>
    );
  }

  const status = thinking ? 'Consultando…' : critical ? 'Carga crítica' : 'En línea';

  return (
    <section className={`mach mach-window mach-panel${beside ? ' is-beside' : ''}`} ref={windowRef} style={windowStyle} onPointerDownCapture={bringToFront} role="dialog" aria-label="M.A.C.H.2">
      <div className="mach-title" {...barProps}>
        <span>M.A.C.H.2</span>
        <button type="button" onClick={() => setOpen(false)} aria-label="Cerrar">X</button>
      </div>
      <div className="mach-screen">
        <div className={`mach-status${critical ? ' is-alert' : ''}`}>{status}</div>
        <Hologram size={mobile ? 174 : 210} cell={3} state={state} still={still} />
        <div className="mach-stats">
          <div><b>{openTickets}</b> activos</div>
          <div><b>{Number(stats.RESOLVED || 0)}</b> resueltos</div>
          <div><b>{mine}</b> tuyos</div>
        </div>
      </div>

      <div className="mach-log" ref={logRef} aria-live="polite">
        {!config.ai_enabled && (
          <div className="mach-warn">
            {config.ai_available ? 'La IA está apagada en Configuración.' : 'La IA no está disponible.'} Solo puedo darte los números actuales.
          </div>
        )}
        {chat.length === 0 && (
          <>
            <div className="mach-intro">Pregúntame por un ticket, una tienda, cómo usar Concorde o un problema en Shopify o WooCommerce. Solo consulto: no modifico nada.</div>
            {actions.chat && (
              <div className="mach-suggest">
                {SUGGESTIONS.map((s) => (
                  <button key={s.label} type="button" className="mach-btn" onClick={() => {
                    if (!s.fill) { send(s.label); return; }
                    setInput(s.fill);
                    inputRef.current?.focus();
                  }}>{s.label}</button>
                ))}
              </div>
            )}
          </>
        )}
        {chat.map((m, i) => (
          <div key={i} className={`mach-msg ${m.from === 'user' ? 'is-user' : 'is-mach'}${m.source === 'error' ? ' is-error' : ''}`}>
            {m.from === 'user' ? m.text : renderText(m.text, m.tickets, () => { if (mobile) setOpen(false); })}
            {m.consultas?.length > 0 && <small>Consultó: {[...new Set(m.consultas)].map((c) => TOOL_LABELS[c] || c).join(', ')}</small>}
          </div>
        ))}
        {thinking && <div className="mach-msg is-mach mach-intro">Consultando…</div>}
      </div>

      {actions.chat && (
        <form className="mach-form" onSubmit={(e) => { e.preventDefault(); send(input); }}>
          <textarea
            ref={inputRef}
            rows={1}
            value={input}
            maxLength={1000}
            placeholder="Escribe tu consulta"
            aria-label="Tu consulta para M.A.C.H.2"
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(input); } }}
          />
          <button type="submit" className="mach-btn" disabled={thinking || !input.trim()}>Enviar</button>
          {chat.length > 0 && <button type="button" className="mach-btn" onClick={() => setChat([])} disabled={thinking}>Limpiar</button>}
        </form>
      )}
    </section>
  );
};

export default Mach2;
