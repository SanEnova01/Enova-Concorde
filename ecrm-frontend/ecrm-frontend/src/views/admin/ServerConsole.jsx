import React, { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { io } from 'socket.io-client';
import crmApi from '../../api/crmApi';
import { useWindowDrag } from '../../utils/useWindowDrag';
import './serverConsole.css';

/**
 * Terminal del super admin: registro en vivo del servidor y comandos de consulta.
 * Los comandos viven en el backend (services/ConsoleCommands.js) y son de solo lectura.
 * App.jsx la monta con una clave por sesión, así conecta apenas se inicia sesión.
 */
const MAX_ENTRIES = 200;
const MAX_HISTORY = 30;

const isSuperAdmin = () => {
  try {
    return JSON.parse(window.atob(localStorage.getItem('crm_token').split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).role === 'super admin';
  } catch {
    return false;
  }
};

const Cell = ({ value }) => (value && typeof value === 'object' ? <Link to={value.to}>{value.text}</Link> : String(value ?? '-'));

const Block = ({ block, error }) => (
  <div className={`sc-block${error ? ' is-error' : ''}`}>
    {block.title && <h4>{block.title}</h4>}
    {block.text}
    {block.columns && (block.rows.length === 0 ? <div>Sin resultados.</div> : (
      <div className="sc-table">
        <table className={block.columns.length === 2 ? 'is-pair' : undefined}>
          <thead><tr>{block.columns.map((c) => <th key={c}>{c}</th>)}</tr></thead>
          <tbody>{block.rows.map((row, i) => <tr key={i}>{row.map((v, j) => <td key={j}><Cell value={v} /></td>)}</tr>)}</tbody>
        </table>
      </div>
    ))}
    {block.note && <p>{block.note}</p>}
  </div>
);

const ServerConsole = () => {
  const [allowed] = useState(isSuperAdmin);
  const [isOpen, setIsOpen] = useState(false);
  const [entries, setEntries] = useState([]);
  const [input, setInput] = useState('');
  const [running, setRunning] = useState(false);
  const { windowRef, windowStyle, barProps, bringToFront } = useWindowDrag();
  const outRef = useRef(null);
  const inputRef = useRef(null);
  const follow = useRef(true); // seguir el final, salvo que se haya subido a leer
  const nextId = useRef(0);
  const history = useRef([]);
  const historyAt = useRef(0);
  const names = useRef(null);

  const add = (entry) => {
    nextId.current += 1;
    const item = { id: nextId.current, time: new Date().toLocaleTimeString(), ...entry };
    setEntries((prev) => [...prev, item].slice(-MAX_ENTRIES));
  };

  useEffect(() => {
    if (!allowed) return undefined;
    const addLog = (source, type, message) => add({ source, type, message });
    const backendUrl = (crmApi.defaults.baseURL || '').replace(/\/api$/, '') || window.location.origin;
    const socket = io(backendUrl, { auth: { token: localStorage.getItem('crm_token') } });
    socket.on('connect', () => addLog('SYSTEM', 'info', 'Conexión segura establecida con el núcleo de Concorde.'));
    socket.on('server-log', (data) => addLog(data.source, data.type, data.message));
    socket.on('connect_error', (err) => addLog('SYSTEM', 'error', `Fallo de conexión WebSocket: ${err.message}`));

    const originalConsole = { log: console.log, warn: console.warn, error: console.error };
    ['log', 'warn', 'error'].forEach((method) => {
      console[method] = (...args) => {
        originalConsole[method].apply(console, args);
        addLog('FRONTEND', method, args.map((a) => (typeof a === 'object' ? JSON.stringify(a) : String(a))).join(' '));
      };
    });

    const toggle = () => setIsOpen((prev) => !prev);
    // Ctrl + \ o Cmd + \
    const handleKeyDown = (e) => { if ((e.ctrlKey || e.metaKey) && e.key === '\\') toggle(); };
    window.addEventListener('toggle-terminal', toggle);
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      socket.disconnect();
      Object.assign(console, originalConsole);
      window.removeEventListener('toggle-terminal', toggle);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [allowed]);

  useEffect(() => {
    if (!isOpen) return;
    follow.current = true;
    bringToFront();
    inputRef.current?.focus();
    if (!names.current) {
      names.current = [];
      crmApi.get('/console').then((res) => { names.current = res.data?.data || []; }).catch(() => { names.current = null; });
    }
  }, [isOpen, bringToFront]);

  useEffect(() => {
    if (isOpen && follow.current && outRef.current) outRef.current.scrollTop = outRef.current.scrollHeight;
  }, [entries, isOpen]);

  if (!allowed || !isOpen) return null;

  const run = async (e) => {
    e.preventDefault();
    const command = input.trim();
    if (!command || running) return;
    setInput('');
    history.current = [...history.current.filter((c) => c !== command), command].slice(-MAX_HISTORY);
    historyAt.current = history.current.length;
    follow.current = true;
    if (/^\/?(clear|limpiar)$/i.test(command)) { setEntries([]); return; }
    add({ command });
    setRunning(true);
    try {
      const { data } = await crmApi.post('/console', { command });
      add({ blocks: data.data.blocks, failed: !data.data.ok });
    } catch (err) {
      add({ blocks: [{ text: err.response?.data?.error || 'No se pudo conectar con Concorde.' }], failed: true });
    } finally {
      setRunning(false);
    }
  };

  const onKeyDown = (e) => {
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const at = Math.min(Math.max(historyAt.current + (e.key === 'ArrowUp' ? -1 : 1), 0), history.current.length);
      historyAt.current = at;
      setInput(history.current[at] || '');
    } else if (e.key === 'Tab' && input && !input.includes(' ')) {
      const typed = `/${input.replace(/^\/+/, '').toLowerCase()}`;
      const matches = (names.current || []).filter((n) => n.startsWith(typed));
      if (!matches.length) return;
      e.preventDefault();
      if (matches.length === 1) setInput(`${matches[0]} `);
      else { follow.current = true; add({ blocks: [{ text: matches.join('   ') }] }); }
    } else if (e.key === 'Escape') {
      setIsOpen(false);
    }
  };

  return (
    <section ref={windowRef} className="sc-win" style={windowStyle} role="dialog" aria-label="Terminal de Concorde" onPointerDownCapture={bringToFront}>
      <div className="sc-bar" {...barProps}>
        <span>CONCORDE DEVELOPER TERMINAL</span>
        <div>
          <button type="button" className="is-clear" onClick={() => setEntries([])}>CLEAR</button>
          <button type="button" onClick={() => setIsOpen(false)} aria-label="Cerrar terminal">X</button>
        </div>
      </div>
      <div className="sc-out" ref={outRef} onScroll={(e) => {
        const el = e.currentTarget;
        follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
      }}>
        {entries.length === 0 && <div className="sc-empty">Esperando eventos del sistema. Escribe /help para ver los comandos.</div>}
        {entries.map((entry) => {
          if (entry.command) return <div key={entry.id} className="sc-cmd">&gt; {entry.command}</div>;
          if (entry.blocks) return <div key={entry.id}>{entry.blocks.map((b, i) => <Block key={i} block={b} error={entry.failed} />)}</div>;
          return (
            <div key={entry.id} className={`sc-log is-${entry.type}${entry.source === 'FRONTEND' ? ' is-frontend' : ''}`}>
              <time>{entry.time}</time><b>{entry.source}</b>{entry.message}
            </div>
          );
        })}
      </div>
      <form className="sc-form" onSubmit={run}>
        <span aria-hidden="true">&gt;</span>
        <input ref={inputRef} value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={onKeyDown} maxLength={200}
          placeholder={running ? 'Consultando...' : 'Escribe /help para ver los comandos'} aria-label="Comando" autoComplete="off" autoCapitalize="none" spellCheck="false" />
      </form>
    </section>
  );
};

export default ServerConsole;
