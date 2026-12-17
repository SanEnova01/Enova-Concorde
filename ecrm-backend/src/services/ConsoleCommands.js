const db = require('../config/db');
const TicketRepository = require('../repositories/TicketRepository');
const { HANDLERS, clean } = require('./PetTools');
const { hasAiKey } = require('../ai/models');
const { isStaffRole } = require('../config/security');
const { onlineIds } = require('../realtime/presenceSocket');

// ==========================================
// COMANDOS DE LA TERMINAL (solo super admin, solo lectura)
// Cada comando ejecuta una consulta fija: aquí nunca se recibe SQL ni se modifica nada.
// Devuelven bloques { text } o { title, columns, rows, note }. Una celda puede ser texto o { text, to } (enlace).
// Para agregar uno: sumarlo a COMMANDS y aparece solo en /help.
// ==========================================
const MAX_ROWS = 20;
const DONE = ['CLOSED', 'RESOLVED'];
const PLANS = ['GO', 'GROWTH', 'ESCALE', 'WARRANTY', 'OUT_OF_WARRANTY', 'LEAD'];

const limaFormat = new Intl.DateTimeFormat('es-PE', { timeZone: 'America/Lima', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
const when = (v) => {
  const d = new Date(v);
  return v && !Number.isNaN(d.getTime()) ? limaFormat.format(d).replace(',', '') : '-';
};
// Medianoche de Lima (UTC-5, sin horario de verano), hace N días
const limaMidnight = (daysAgo = 0) => {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date());
  return new Date(new Date(`${today}T00:00:00-05:00`).getTime() - daysAgo * 86400000);
};
const cut = (v, n = 60) => { const s = String(v ?? '').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
const usd = (v) => `$${Number(v || 0).toFixed(4)}`;
const text = (t) => [{ text: t }];
const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

const ticketCell = (t) => ({ text: t.serial_number || `#${t.id}`, to: `/admin/tickets/${t.id}` });
const storeCell = (s) => ({ text: s.name || s.id, to: `/admin/clientes/${encodeURIComponent(s.id)}` });
const ticketTable = (title, rows, note) => ({
  title,
  columns: ['Ticket', 'Título', 'Tienda', 'Estado', 'Prioridad', 'Responsable'],
  rows: rows.map((t) => [ticketCell(t), cut(t.name), t.store_id || '-', t.status || 'OPEN', t.priority || '-', t.assigned_to || 'Sin asignar']),
  note
});
const detail = (title, pairs) => ({ title, columns: ['Dato', 'Valor'], rows: pairs.filter(([, v]) => v !== undefined && v !== null && v !== '') });

const STATUS = {
  abiertos: ['OPEN'], open: ['OPEN'],
  progreso: ['IN_PROGRESS'], in_progress: ['IN_PROGRESS'],
  resueltos: ['RESOLVED'], resolved: ['RESOLVED'],
  cerrados: ['CLOSED'], closed: ['CLOSED']
};

const COMMANDS = [
  {
    name: 'help', aliases: ['ayuda', '?'], usage: '/help', about: 'Muestra esta lista.',
    run: async () => [{
      title: 'Comandos disponibles',
      columns: ['Comando', 'Qué muestra'],
      rows: [...COMMANDS.map((c) => [c.usage, c.about]), ['/clear', 'Limpia la pantalla.']],
      note: 'Los datos son de solo lectura. Flecha arriba repite un comando y Tab lo completa.'
    }]
  },
  {
    name: 'stats', aliases: ['resumen'], usage: '/stats', about: 'Resumen de tickets por estado y tiendas con más carga.',
    run: async () => {
      const s = await TicketRepository.getStats(null);
      const top = Object.entries(s.by_store).filter(([, v]) => v.active > 0).sort((a, b) => b[1].active - a[1].active).slice(0, 5);
      return [
        { title: `Tickets: ${s.total}`, columns: ['Estado', 'Cantidad'], rows: Object.entries(s.by_status).map(([k, v]) => [k, v]) },
        { title: 'Tiendas con más carga', columns: ['Tienda', 'Activos'], rows: top.map(([id, v]) => [storeCell({ id }), v.active]) }
      ];
    }
  },
  {
    name: 'tickets', usage: '/tickets [abiertos|progreso|resueltos|cerrados]', about: `Últimos ${MAX_ROWS} tickets. Sin filtro: los activos.`,
    run: async (arg) => {
      const filter = arg.toLowerCase();
      if (filter && !STATUS[filter]) return text(`No conozco el filtro "${cut(arg, 30)}". Usa: abiertos, progreso, resueltos o cerrados.`);
      const base = () => (filter ? db('tickets').whereIn('status', STATUS[filter]) : db('tickets').whereNotIn('status', DONE));
      const [rows, total] = await Promise.all([base().orderBy('created_at', 'desc').limit(MAX_ROWS), base().count('* as n').first()]);
      const n = Number(total?.n || 0);
      return [ticketTable(`Tickets ${filter || 'activos'}: ${n}`, rows, n > rows.length ? `Se muestran los ${rows.length} más recientes.` : undefined)];
    }
  },
  {
    name: 'ticket', usage: '/ticket <número>', about: 'Detalle de un ticket. Ejemplo: /ticket SOP-2026-3365 o /ticket 3365.', needs: 'el número del ticket',
    run: async (arg) => {
      const { ticket: t, resultado } = await HANDLERS.ver_ticket({ numero: arg });
      if (!t) return text(resultado);
      const row = await db('tickets').where({ serial_number: t.serial_number }).first();
      return [detail(t.serial_number, [
        ['Abrir', row ? { text: 'Ver ticket', to: `/admin/tickets/${row.id}` } : ''],
        ['Título', t.name], ['Tienda', t.store_id], ['Estado', t.status], ['Prioridad', t.priority], ['Tipo', t.task_type],
        ['Responsable', t.assigned_to || 'Sin asignar'], ['Creado', when(t.created_at)], ['Cerrado', t.closed_at ? when(t.closed_at) : ''],
        ['Descripción', t.description]
      ])];
    }
  },
  {
    name: 'buscar', usage: '/buscar <texto>', about: 'Busca tickets por título o número.', needs: 'el texto a buscar',
    run: async (arg) => {
      const q = clean(arg);
      if (!q) return text('Escribe el texto a buscar.');
      const rows = await db('tickets').where((b) => b.where('name', 'ilike', `%${q}%`).orWhere('serial_number', 'ilike', `%${q}%`))
        .orderBy('created_at', 'desc').limit(MAX_ROWS);
      return [ticketTable(`Resultados para "${q}": ${rows.length}`, rows, rows.length === MAX_ROWS ? `Se muestran los ${MAX_ROWS} más recientes.` : undefined)];
    }
  },
  {
    name: 'tiendas', usage: '/tiendas [plan]', about: 'Lista de tiendas. Ejemplo: /tiendas growth.',
    run: async (arg) => {
      const plan = arg.toUpperCase().replace(/\s+/g, '_');
      if (plan && !PLANS.includes(plan)) return text(`No conozco el plan "${cut(arg, 30)}". Usa: ${PLANS.join(', ')}.`);
      let q = db('stores');
      if (plan) q = q.where({ plan_type: plan });
      const rows = await q.orderBy('name', 'asc');
      return [{
        title: `Tiendas${plan ? ` ${plan}` : ''}: ${rows.length}`,
        columns: ['Tienda', 'ID', 'Plan', 'Tecnología', 'Responsable'],
        rows: rows.map((s) => [storeCell(s), s.id, s.plan_type || '-', s.tecnologia || '-', s.assigned_to || 'Sin asignar'])
      }];
    }
  },
  {
    name: 'tienda', usage: '/tienda <nombre>', about: 'Datos de una tienda y sus tickets activos. Ejemplo: /tienda barker.', needs: 'el nombre de la tienda',
    run: async (arg) => {
      const { tiendas, resultado } = await HANDLERS.buscar_tienda({ texto: arg });
      if (!tiendas) return text(resultado);
      const s = tiendas.find((x) => same(x.id, arg) || same(x.name, arg)) || tiendas[0];
      const tickets = await db('tickets').where({ store_id: s.id }).whereNotIn('status', DONE).orderBy('created_at', 'desc').limit(MAX_ROWS);
      const others = tiendas.filter((x) => x.id !== s.id).map((x) => x.name || x.id);
      return [
        {
          ...detail(s.name || s.id, [
            ['Abrir', { text: 'Ver tienda', to: storeCell(s).to }], ['ID', s.id], ['Web', s.web], ['Correos', s.emails], ['Teléfono', s.phone], ['Plan', s.plan_type],
            ['Fin de garantía', s.warranty_end_date], ['Tecnología', s.tecnologia], ['Responsable', s.assigned_to || 'Sin asignar'], ['Tickets creados', s.ticket_count]
          ]),
          note: others.length ? `También coinciden: ${others.join(', ')}.` : undefined
        },
        ticketTable(`Tickets activos: ${tickets.length}`, tickets)
      ];
    }
  },
  {
    name: 'metricas', usage: '/metricas <tienda>', about: 'Últimas 3 mediciones de velocidad de una tienda.', needs: 'el nombre de la tienda',
    run: async (arg) => {
      const r = await HANDLERS.metricas_tienda({ tienda: arg });
      if (r.resultado) return text(r.resultado);
      return [{
        title: `Métricas de ${r.tienda}`,
        columns: ['Fecha', 'Carga (ms)', 'TTFB (ms)', 'DOM (ms)', 'Peso (MB)', 'Peticiones'],
        rows: r.ultimas_mediciones.map((m) => [when(m.date), m.load_ms ?? '-', m.ttfb_ms ?? '-', m.dom_ms ?? '-', m.total_weight_mb ?? '-', m.total_requests ?? '-'])
      }];
    }
  },
  {
    name: 'alertas', usage: '/alertas [tienda]', about: 'Alertas de la IA sin atender, de todas las tiendas o de una.',
    run: async (arg) => {
      if (arg) {
        const r = await HANDLERS.alertas_tienda({ tienda: arg });
        if (r.resultado) return text(r.resultado);
        return [{ title: `Alertas de ${r.tienda}: ${r.alertas_sin_atender.length}`, columns: ['Fecha', 'Gravedad', 'Mensaje'], rows: r.alertas_sin_atender.map((a) => [when(a.created_at), a.severity || '-', cut(a.message, 160)]) }];
      }
      const rows = await db('system_alerts').whereNull('resolved_at').orderBy('created_at', 'desc').limit(MAX_ROWS);
      return [{ title: 'Alertas sin atender', columns: ['Fecha', 'Tienda', 'Gravedad', 'Mensaje'], rows: rows.map((a) => [when(a.created_at), a.store_id || '-', a.severity || '-', cut(a.message, 120)]), note: rows.length === MAX_ROWS ? `Se muestran las ${MAX_ROWS} más recientes.` : undefined }];
    }
  },
  {
    name: 'usuarios', aliases: ['online'], usage: '/usuarios', about: 'Equipo: quién está en línea, último ingreso y tickets activos.',
    run: async () => {
      const [users, tickets] = await Promise.all([
        db('users').select('*'), // last_login es opcional; abajo solo salen los datos visibles
        db('tickets').whereNotIn('status', DONE).select('assigned_to')
      ]);
      const online = onlineIds();
      const staff = users.filter((u) => isStaffRole(u.role)).sort((a, b) => String(a.name).localeCompare(String(b.name), 'es'));
      const active = (name) => tickets.filter((t) => String(t.assigned_to || '').split(',').some((n) => same(n, name))).length;
      return [{
        title: `Equipo: ${staff.filter((u) => online.has(String(u.id))).length} de ${staff.length} en línea`,
        columns: ['Nombre', 'Estado', 'Rol', 'Correo', 'Último ingreso', 'Tickets activos'],
        rows: staff.map((u) => [u.name, online.has(String(u.id)) ? 'EN LÍNEA' : 'desconectado', u.role, u.email, when(u.last_login), active(u.name)])
      }];
    }
  },
  {
    name: 'actividad', aliases: ['logs'], usage: '/actividad [persona]', about: `Últimas ${MAX_ROWS} acciones registradas, de todos o de una persona.`,
    run: async (arg) => {
      const q = clean(arg);
      let query = db('audit_logs');
      if (q) query = query.where('user_name', 'ilike', `%${q}%`);
      const rows = await query.orderBy('created_at', 'desc').limit(MAX_ROWS);
      return [{ title: `Actividad${q ? ` de "${q}"` : ''}`, columns: ['Fecha', 'Persona', 'Acción', 'Detalle'], rows: rows.map((l) => [when(l.created_at), l.user_name || '-', l.action, cut(l.details, 120)]) }];
    }
  },
  {
    name: 'ia', usage: '/ia', about: 'Gasto de la IA: hoy, últimos 7 y últimos 30 días.',
    run: async () => {
      const { rows } = await db.raw(
        `SELECT module, COUNT(*)::int AS usos, COALESCE(SUM(total_tokens), 0)::bigint AS tokens,
           COALESCE(SUM(cost_usd) FILTER (WHERE created_at >= ?), 0)::float AS hoy,
           COALESCE(SUM(cost_usd) FILTER (WHERE created_at >= ?), 0)::float AS semana,
           COALESCE(SUM(cost_usd), 0)::float AS mes
         FROM ai_usage_logs WHERE created_at >= ? GROUP BY module ORDER BY mes DESC`,
        [limaMidnight(), limaMidnight(6), limaMidnight(29)]
      );
      const sum = (k) => rows.reduce((acc, r) => acc + Number(r[k] || 0), 0);
      return [{
        title: 'Gasto de IA (costo estimado en USD)',
        columns: ['Módulo', 'Hoy', '7 días', '30 días', 'Usos 30 d', 'Tokens 30 d'],
        rows: [...rows.map((r) => [r.module || '-', usd(r.hoy), usd(r.semana), usd(r.mes), r.usos, Number(r.tokens)]), ['TOTAL', usd(sum('hoy')), usd(sum('semana')), usd(sum('mes')), sum('usos'), sum('tokens')]]
      }];
    }
  },
  {
    name: 'sistema', aliases: ['status'], usage: '/sistema', about: 'Estado del servidor, la base de datos y las integraciones.',
    run: async () => {
      const start = Date.now();
      const database = await db.raw('SELECT 1').then(() => `Conectada (${Date.now() - start} ms)`).catch(() => 'SIN CONEXIÓN');
      const up = Math.floor(process.uptime());
      const set = (ok) => (ok ? 'Configurado' : 'Sin configurar'); // nunca se muestra el valor de una variable
      return [detail('Sistema', [
        ['Encendido hace', `${Math.floor(up / 86400)} d ${Math.floor((up % 86400) / 3600)} h ${Math.floor((up % 3600) / 60)} min`],
        ['Versión (commit)', (process.env.RAILWAY_GIT_COMMIT_SHA || '').slice(0, 7)],
        ['Memoria', `${Math.round(process.memoryUsage().rss / 1048576)} MB`],
        ['Node', process.version],
        ['Base de datos', database],
        ['IA', set(hasAiKey())],
        ['Slack', set(process.env.SLACK_BOT_TOKEN)],
        ['Gmail', set(process.env.GMAIL_REFRESH_TOKEN)]
      ])];
    }
  }
];

const find = (name) => COMMANDS.find((c) => c.name === name || c.aliases?.includes(name));

// Primer argumento: la línea escrita, con o sin "/" inicial
async function run(line) {
  const [word, ...rest] = String(line || '').trim().slice(0, 200).split(/\s+/);
  const name = word.replace(/^\/+/, '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const command = find(name);
  if (!command) return { ok: false, blocks: text(`No existe el comando "${cut(word, 30)}". Escribe /help para ver la lista.`) };
  const arg = rest.join(' ').trim();
  if (command.needs && !arg) return { ok: false, blocks: text(`Falta ${command.needs}. Uso: ${command.usage}`) };
  return { ok: true, blocks: await command.run(arg) };
}

module.exports = { run, names: () => [...COMMANDS.map((c) => `/${c.name}`), '/clear'] };
