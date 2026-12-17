import React, { useState, useEffect, lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate, Link, useLocation, useNavigate } from 'react-router-dom';
import { ShieldCheck, Terminal, Home, Ticket, Store, Activity, Menu, BookOpen, X } from 'lucide-react';

// Componentes Core y Vistas Administrativas
// Pantallas cargadas bajo demanda: cada una se descarga recién cuando se visita
const AdminDashboard = lazy(() => import('./views/admin/AdminDashboard'));
const ClientsList = lazy(() => import('./views/admin/ClientsList'));
const ClientDetail = lazy(() => import('./views/admin/ClientDetail'));
const TotalTickets = lazy(() => import('./views/admin/TotalTickets'));
const TicketDetail = lazy(() => import('./views/admin/TicketDetail'));
const MetricsPage = lazy(() => import('./views/admin/MetricsPage'));
const UsersManagement = lazy(() => import('./views/admin/UsersManagement'));
const SettingsModal = lazy(() => import('./views/admin/SettingsModal'));
const KnowledgeBase = lazy(() => import('./views/admin/KnowledgeBase'));
const ManualReviewForm = lazy(() => import('./views/admin/ManualReviewForm'));
// Vista de Tickets para el Cliente
const ClientTickets = lazy(() => import('./views/client/ClientTickets'));
import ServerConsole from './views/admin/ServerConsole';

// Vistas Públicas (CoopPilot)
const CoopPilotReturns = lazy(() => import('./views/public/CoopPilotReturns'));
const CoopPilotHub = lazy(() => import('./views/public/CoopPilotHub'));
const CoopPilotTracking = lazy(() => import('./views/public/CoopPilotTracking'));
const PublicAuditForm = lazy(() => import('./views/public/PublicAuditForm'));
const PublicAuditReport = lazy(() => import('./views/public/PublicAuditReport'));
const AdminAuditRequests = lazy(() => import('./views/admin/AdminAuditRequests'));
const ConcordeAnalyzerView = lazy(() => import('./views/admin/ConcordeAnalyzerView'));
const AnalisisReportGenerator = lazy(() => import('./views/admin/AnalisisReportGenerator'));
// Autenticación y Protección
import Login from './views/admin/Login';
const ReportGenerator = lazy(() => import('./views/admin/ReportGenerator'));
import ProtectedRoute from './components/ProtectedRoute';
import crmApi from './api/crmApi';
import { syncPresence } from './utils/presence';
import CockpitSky from './views/admin/dashboard/CockpitSky';
const ImageExtractorView = lazy(() => import('./views/admin/ImageExtractorView'));
const Mach2 = lazy(() => import('./views/admin/mach2/Mach2'));
const ProductivityView = lazy(() => import('./views/admin/ProductivityView'));
// Cielo de fondo (CockpitSky): no se muestra en Concorde Tools; en algunas páginas termina más arriba
const SKY_HIDDEN = ['/admin/auditorias', '/admin/analyzer', '/admin/reportes', '/admin/analisis-reportes', '/admin/extractor', '/admin/knowledge', '/admin/productividad'];
const SKY_HEIGHT = { '/admin/reviews': 122 }; // justo bajo las pestañas de Reportes diarios

function AdminLayout({ children }) {
  const location = useLocation();
  const navigate = useNavigate();

  const token = localStorage.getItem('crm_token');
  let userRole = 'client';
  let userName = 'Desconocido';
  let userEmail = 'sin-correo@sistema.local';
  
  const [hasCoopPilot, setHasCoopPilot] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false); 
  const [showSettings, setShowSettings] = useState(false);
  
  const [expandedMenus, setExpandedMenus] = useState({ concorde_tools: false, enova_tools: false });

  const toggleSubMenu = (menuId) => {
    setExpandedMenus(prev => ({
      ...prev,
      [menuId]: !prev[menuId]
    }));
  };

  if (token) {
    try {
      const base64Url = token.split('.')[1];
      const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
      const jsonPayload = decodeURIComponent(window.atob(base64).split('').map(function(c) {
          return '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2);
      }).join(''));
      
      const payload = JSON.parse(jsonPayload);
      userRole = payload.role || 'client';
      userEmail = payload.email || 'sin-correo@sistema.local';
      
      const emailName = userEmail.split('@')[0];
      const capitalizedEmailName = emailName.charAt(0).toUpperCase() + emailName.slice(1);
      
      userName = (payload.name && payload.name.trim() !== '') ? payload.name : capitalizedEmailName;

    } catch (e) {
      console.error("Error al decodificar credenciales:", e);
    }
  }

  useEffect(() => {
    if (userRole === 'client') {
      crmApi.get('/stores/cuentacliente')
        .then(res => {
          const store = res.data.data || res.data;
          if (store && store.has_cooppilot) {
            setHasCoopPilot(true);
          }
        })
        .catch(err => console.error("Error al verificar licencia CoopPilot:", err));
    }
  }, [userRole]);

  // Marca a la persona como en línea mientras tenga Concorde abierto (solo equipo)
  useEffect(() => {
    syncPresence(userRole !== 'client');
    // Al salir del panel se revisa si cerró sesión; entre páginas la conexión se mantiene
    return () => { setTimeout(() => { if (!localStorage.getItem('crm_token')) syncPresence(false); }, 0); };
  }, [userRole, token]);

  useEffect(() => {
    setIsMobileMenuOpen(false);
  }, [location.pathname]);

  const allNavItems = [
    { path: '/admin', label: 'Inicio', allowed: ['super admin', 'admin'] },
    { path: '/admin/clientes', label: 'Tiendas', allowed: ['super admin', 'admin'] },
    { path: '/admin/tickets', label: 'Tickets Totales', allowed: ['super admin', 'admin'] },
    { path: '/admin/clientes/cuentacliente', label: 'Mi Cuenta', allowed: ['client'] },
    { path: '/client/tickets', label: 'Tablero de Tickets', allowed: ['client'] },
    { path: '/admin/reviews', icon: <ShieldCheck size={20} />, label: 'Reportes diarios', allowed: ['super admin', 'admin'] },
    { path: '/admin/metricas', label: 'Métricas Generales', allowed: ['super admin', 'admin'] },
    { 
      id: 'concorde_tools', 
      label: 'Concorde Tools', 
      allowed: ['super admin', 'admin'],
      subItems: [
        { path: '/admin/auditorias', label: 'Concorde Radar' },
        { path: '/admin/analyzer', label: 'Concorde Analyzer' },
        { path: '/admin/reportes', label: 'Reporte Tecnico Mensual' },
        { path: '/admin/analisis-reportes', label: 'Reporte Analytics' },
        { path: '/admin/extractor', label: 'Extractor de Imágenes' },
        { path: '/admin/knowledge', label: 'Base de Conocimiento IA' },
        { path: '/admin/productividad', label: 'Productividad del Equipo' }
      ]
    },

    {
      id: 'enova_tools',
      label: 'Enova Tools',
      allowed: ['super admin', 'admin'],
      subItems: [
        { path: 'https://app.slack.com/client', label: 'Slack', external: true },
        { path: 'https://hub.enova.agency/', label: 'Hub', external: true },
        { path: 'https://app.getapolo.com/enova-panel/', label: 'App Apolo', external: true },
        { path: 'https://saas.getapolo.com/apolo-panel/', label: 'Saas Apolo', external: true }
      ]
    },

    { path: '/client/knowledge', label: 'Base de Conocimiento IA', allowed: (userRole === 'client' && hasCoopPilot) ? ['client'] : [] },
    { path: '/admin/usuarios', label: 'Gestionar Usuarios', allowed: ['super admin'] },
    // Abre el modal de Configuración (Panel de Control + Ajustes), no es una página
    { action: 'settings', label: 'Configuración', allowed: ['super admin'] }
  ];
  
  const visibleNavItems = allNavItems.filter(item => item.allowed.includes(userRole));

  // Título de la barra superior en mobile: la sección en la que estás
  const sectionTitle = (() => {
    const path = location.pathname;
    if (path.startsWith('/admin/tickets/')) return 'Ticket';
    if (path === '/admin/clientes/cuentacliente') return 'Mi Cuenta';
    if (path.startsWith('/admin/clientes/')) return 'Tienda';
    const flat = visibleNavItems.flatMap((it) => (it.subItems ? it.subItems : [it])).filter((it) => it.path && !it.external);
    const match = flat.find((it) => it.path === path);
    return match ? match.label : 'Concorde';
  })();

  // Barra de navegación inferior (solo mobile): accesos principales + "Más" abre el menú completo
  const isStaff = userRole === 'admin' || userRole === 'super admin';
  const bottomTabs = isStaff
    ? [
        { path: '/admin', label: 'Inicio', icon: Home, exact: true },
        { path: '/admin/tickets', label: 'Tickets', icon: Ticket },
        { path: '/admin/clientes', label: 'Tiendas', icon: Store },
        { path: '/admin/metricas', label: 'Métricas', icon: Activity },
      ]
    : [
        { path: '/admin/clientes/cuentacliente', label: 'Mi cuenta', icon: Store, exact: true },
        { path: '/client/tickets', label: 'Tickets', icon: Ticket },
        ...(hasCoopPilot ? [{ path: '/client/knowledge', label: 'Conocimiento', icon: BookOpen }] : []),
      ];
  const isTabActive = (tab) => (tab.exact ? location.pathname === tab.path : location.pathname.startsWith(tab.path))
    && !(tab.path === '/admin/clientes' && location.pathname === '/admin/clientes/cuentacliente');

  const handleLogout = () => {
    localStorage.removeItem('crm_token');
    navigate('/login');
  };

  const openTerminal = () => {
    window.dispatchEvent(new CustomEvent('toggle-terminal'));
  };

  return (
    <div className="crm-layout">
      
      <header className="crm-mobile-header">
        <div className="crm-mobile-header__brand">
          <img src="/favicon.svg" alt="" className="crm-mobile-header__logo" />
          <div className="crm-mobile-header__titles">
            <span className="crm-mobile-header__app">Concorde</span>
            <h1 className="crm-mobile-header__title">{sectionTitle}</h1>
          </div>
        </div>
        <button className="crm-hamburger-btn" onClick={() => setIsMobileMenuOpen(true)} aria-label="Abrir menú">
          <Menu size={22} />
        </button>
      </header>

      <nav className="crm-bottom-nav" aria-label="Navegación principal">
        {bottomTabs.map((tab) => {
          const Icon = tab.icon;
          const active = isTabActive(tab);
          return (
            <Link key={tab.path} to={tab.path} className={`crm-bottom-nav__item${active ? ' is-active' : ''}`} aria-current={active ? 'page' : undefined}>
              <Icon size={21} strokeWidth={active ? 2.4 : 1.8} />
              <span>{tab.label}</span>
            </Link>
          );
        })}
        <button type="button" className={`crm-bottom-nav__item${isMobileMenuOpen ? ' is-active' : ''}`} onClick={() => setIsMobileMenuOpen(true)}>
          <Menu size={21} strokeWidth={1.8} />
          <span>Más</span>
        </button>
      </nav>

      {isMobileMenuOpen && (
        <div className="crm-sidebar-overlay" onClick={() => setIsMobileMenuOpen(false)}></div>
      )}

      <div className={`crm-sidebar ${isMobileMenuOpen ? 'open' : ''}`} style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', height: '100vh', overflowY: 'auto' }}>
        <div>
          <div className="crm-logo-box" style={{ borderBottom: 'none', paddingBottom: '12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <img 
                src="/favicon.svg" 
                alt="Enova Concord Logo" 
                style={{ width: '82px', height: '82px', objectFit: 'contain' }} 
                className="desktop-only-logo"
              />
              <h2 className="crm-logo-text desktop-only-logo" style={{ margin: 0 }}>Concorde</h2>
            </div>
            <span className="crm-drawer-title">Menú</span>
            <button className="crm-close-sidebar-btn" onClick={() => setIsMobileMenuOpen(false)} aria-label="Cerrar menú"><X size={20} /></button>
          </div>

          <div className="crm-id-card" style={{
            backgroundColor: '#ffffff',
            border: '2px solid #111',
            borderRadius: '6px',
            margin: '0 16px 16px 16px',
            padding: '12px',
            boxShadow: '3px 3px 0px #111',
            position: 'relative',
            overflow: 'hidden'
          }}>
            <div style={{ position: 'absolute', top: 0, right: 0, width: 0, height: 0, borderTop: '24px solid #d9534f', borderLeft: '24px solid transparent' }}></div>

            <div style={{ borderBottom: '3px solid #111', paddingBottom: '4px', marginBottom: '10px', display: 'flex', flexDirection: 'column' }}>
              <span style={{ fontSize: '18px', fontWeight: '900', fontFamily: 'Impact, system-ui, sans-serif', letterSpacing: '0.5px', color: '#111', lineHeight: '1' }}>CONCORDE ONLY</span>
              <span style={{ fontSize: '10px', fontWeight: 'bold', letterSpacing: '1.5px', color: '#111' }}>AUTHORIZED PERSONNEL</span>
            </div>

            <div style={{ marginBottom: '8px' }}>
              <span style={{ fontSize: '10px', fontWeight: 'bold', color: '#666', display: 'block', borderBottom: '1px solid #111', marginBottom: '2px', textTransform: 'uppercase' }}>NAME</span>
              <span style={{ fontSize: '13px', fontWeight: 'bold', color: '#111', display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {userName}
              </span>
            </div>

            <div style={{ marginBottom: '16px' }}>
              <span style={{ fontSize: '10px', fontWeight: 'bold', color: '#666', display: 'block', borderBottom: '1px solid #111', marginBottom: '2px', textTransform: 'uppercase' }}>CONTACT</span>
              <span style={{ fontSize: '11px', color: '#111', fontFamily: 'monospace', display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {userEmail}
              </span>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', borderTop: '2px solid #111', paddingTop: '8px' }}>
              <div style={{
                border: '2px solid #111',
                padding: '2px 8px',
                fontWeight: '900',
                fontSize: '12px',
                textTransform: 'uppercase',
                letterSpacing: '1px',
                color: userRole === 'super admin' ? '#d9534f' : '#111',
                backgroundColor: '#f5f4f0'
              }}>
                {userRole}
              </div>
              
              <div style={{ display: 'flex', gap: '2px', height: '22px' }}>
                <div style={{ width: '2px', backgroundColor: '#111' }}></div>
                <div style={{ width: '4px', backgroundColor: '#111' }}></div>
                <div style={{ width: '1px', backgroundColor: '#111' }}></div>
                <div style={{ width: '3px', backgroundColor: '#111' }}></div>
                <div style={{ width: '2px', backgroundColor: '#111' }}></div>
                <div style={{ width: '1px', backgroundColor: '#111' }}></div>
                <div style={{ width: '5px', backgroundColor: '#111' }}></div>
                <div style={{ width: '1px', backgroundColor: '#111' }}></div>
              </div>
            </div>
          </div>

          <nav className="crm-nav-container" style={{ paddingTop: 0 }}>
            {visibleNavItems.map(item => {
              if (item.action === 'settings') {
                return (
                  <button
                    key="settings" type="button"
                    className={showSettings ? 'crm-link-active' : 'crm-link-inactive'}
                    onClick={() => { setIsMobileMenuOpen(false); setShowSettings(true); }}
                    style={{ width: '100%', textAlign: 'left', font: 'inherit', cursor: 'pointer', background: showSettings ? undefined : 'transparent', border: showSettings ? undefined : 'none' }}
                  >
                    {item.label}
                  </button>
                );
              }
              if (item.subItems) {
                const isExpanded = expandedMenus[item.id];
                const isAnyChildActive = item.subItems.some(sub => location.pathname === sub.path);
                
                return (
                  <div key={item.id} style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <button
                      onClick={() => toggleSubMenu(item.id)}
                      className={isAnyChildActive ? "crm-link-active" : "crm-link-inactive"}
                      style={{ 
                        border: 'none', 
                        cursor: 'pointer', 
                        display: 'flex', 
                        justifyContent: 'space-between', 
                        alignItems: 'center',
                        textAlign: 'left',
                        fontFamily: 'system-ui, sans-serif'
                      }}
                    >
                      {item.label} <span style={{ fontSize: '12px' }}>{isExpanded ? '▴' : '▾'}</span>
                    </button>
                    
                    {isExpanded && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginLeft: '16px', borderLeft: '2px solid #2d2d2d', paddingLeft: '8px' }}>
                        {item.subItems.map(sub => {
                          if (sub.external) {
                            return (
                              <a
                                key={sub.path}
                                href={sub.path}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="crm-link-inactive"
                                style={{ fontSize: '13px', padding: '8px 12px', textDecoration: 'none' }}
                              >
                                ↳ {sub.label} ↗
                              </a>
                            );
                          }

                          const isActive = location.pathname === sub.path;
                          return (
                            <Link
                              key={sub.path}
                              to={sub.path}
                              className={isActive ? "crm-link-active" : "crm-link-inactive"}
                              style={{ fontSize: '13px', padding: '8px 12px' }}
                            >
                              ↳ {sub.label}
                            </Link>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              }

              const isActive = location.pathname === item.path || 
                (item.path === '/admin/clientes' && location.pathname.startsWith('/admin/clientes/') && !location.pathname.includes('cuentacliente')) ||
                (item.path === '/admin/tickets' && location.pathname.startsWith('/admin/tickets/'));
              
              return (
                <Link
                  key={item.path}
                  to={item.path}
                  className={isActive ? "crm-link-active" : "crm-link-inactive"}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="crm-sidebar-footer" style={{ padding: '16px', borderTop: '1px dashed #111111', display: 'flex', flexDirection: 'column', gap: '8px', backgroundColor: '#1c1c1c' }}>
          {userRole === 'super admin' && (
            <button onClick={openTerminal} className="crm-btn-black" style={{ width: '100%', padding: '8px', fontSize: '12px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}>
              <Terminal size={14} /> System Console <span style={{opacity: 0.7, fontSize: '10px'}}>(Ctrl + \)</span>
            </button>
          )}

          <button onClick={handleLogout} className="crm-btn-border" style={{ width: '100%', padding: '8px', fontSize: '12px', cursor: 'pointer' }}>
            Cerrar Sesión
          </button>
        </div>
      </div>
      
      {showSettings && userRole === 'super admin' && (
        <Suspense fallback={null}>
          <SettingsModal onClose={() => setShowSettings(false)} />
        </Suspense>
      )}

      <div className="crm-main-content">
        {!SKY_HIDDEN.some((p) => location.pathname.startsWith(p)) && (
          <CockpitSky height={SKY_HEIGHT[location.pathname]} />
        )}
        {children}
      </div>
    </div>
  );
}

// M.A.C.H.2 en todas las vistas del panel (él mismo comprueba que sea admin o super admin).
// Fuera de las rutas para que no se reinicie al navegar; la clave lo renueva si entra otra persona.
function GlobalMach2() {
  const { pathname } = useLocation();
  const token = localStorage.getItem('crm_token');
  if (!token || !/^\/admin(\/|$)/.test(pathname)) return null;
  return <Suspense fallback={null}><Mach2 key={token} /></Suspense>;
}

// Terminal del super admin: se renueva al iniciar o cerrar sesión
function GlobalConsole() {
  useLocation(); // vuelve a leer la sesión en cada cambio de página
  const token = localStorage.getItem('crm_token');
  return token ? <ServerConsole key={token} /> : null;
}

function ClientKnowledgeGuard() {
  const [loading, setLoading] = useState(true);
  const [hasAccess, setHasAccess] = useState(false);

  useEffect(() => {
    crmApi.get('/stores/cuentacliente')
      .then(res => {
        const store = res.data.data || res.data;
        if (store && store.has_cooppilot) {
          setHasAccess(true);
        }
      })
      .catch(err => console.error(err))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <div style={{ padding: '20px' }}>Verificando suscripción CoopPilot...</div>;

  if (!hasAccess) {
    return <Navigate to="/admin/clientes/cuentacliente" replace />;
  }

  return <KnowledgeBase />;
}

function App() {
  const token = localStorage.getItem('crm_token');
  let isClient = false;
  if (token) {
    try {
      isClient = JSON.parse(window.atob(token.split('.')[1])).role === 'client';
    } catch(e){}
  }

  return (
    <BrowserRouter>
      <Suspense fallback={<div style={{ padding: '40px', textAlign: 'center', color: '#666', fontSize: '13px' }}>Cargando…</div>}>
      <Routes>
        <Route path="/login" element={<Login />} />
        
        <Route path="/cooppilot" element={<Navigate to="/login" replace />} />
        <Route path="/cooppilot/:storeId" element={<CoopPilotHub />} />
        <Route path="/cooppilot/:storeId/devoluciones" element={<CoopPilotReturns />} />
        <Route path="/cooppilot/:storeId/rastreo" element={<CoopPilotTracking />} />

        <Route path="/admin" element={
          <ProtectedRoute allowedRoles={['super admin', 'admin']}>
            <AdminLayout><AdminDashboard /></AdminLayout>
          </ProtectedRoute>
        } />
        
        <Route path="/admin/knowledge" element={
          <ProtectedRoute allowedRoles={['super admin', 'admin']}>
            <AdminLayout><KnowledgeBase /></AdminLayout>
          </ProtectedRoute>
        } />

        <Route path="/client/knowledge" element={
          <ProtectedRoute allowedRoles={['client']}>
            <AdminLayout><ClientKnowledgeGuard /></AdminLayout>
          </ProtectedRoute>
        } />

        <Route path="/client/tickets" element={
          <ProtectedRoute allowedRoles={['client']}>
            <AdminLayout><ClientTickets /></AdminLayout>
          </ProtectedRoute>
        } />

        <Route path="/admin/clientes" element={
          <ProtectedRoute allowedRoles={['super admin', 'admin']}>
            <AdminLayout><ClientsList /></AdminLayout>
          </ProtectedRoute>
        } />
        
        <Route path="/admin/clientes/:storeId" element={
          <ProtectedRoute allowedRoles={['super admin', 'admin', 'client']}>
            <AdminLayout><ClientDetail /></AdminLayout>
          </ProtectedRoute>
        } />
        
        <Route path="/admin/tickets" element={
          <ProtectedRoute allowedRoles={['super admin', 'admin']}>
            <AdminLayout><TotalTickets /></AdminLayout>
          </ProtectedRoute>
        } />
        
        <Route path="/admin/tickets/:ticketId" element={
          <ProtectedRoute allowedRoles={['super admin', 'admin', 'client']}>
            <AdminLayout><TicketDetail /></AdminLayout>
          </ProtectedRoute>
        } />
        
        <Route path="/admin/metricas" element={
          <ProtectedRoute allowedRoles={['super admin', 'admin']}>
            <AdminLayout><MetricsPage /></AdminLayout>
          </ProtectedRoute>
        } />

        <Route path="/admin/reviews" element={
          <ProtectedRoute allowedRoles={['super admin', 'admin']}>
            <AdminLayout><ManualReviewForm /></AdminLayout>
          </ProtectedRoute>
        } />

        <Route path="/admin/usuarios" element={
          <ProtectedRoute allowedRoles={['super admin']}>
            <AdminLayout><UsersManagement /></AdminLayout>
          </ProtectedRoute>
        } />

        {/* Configuración ahora es un modal (menú lateral); los enlaces viejos vuelven a Inicio */}
        <Route path="/admin/configuracion" element={<Navigate to="/admin" replace />} />
        <Route path="/admin/panel" element={<Navigate to="/admin" replace />} />

        <Route path="/performance-radar" element={<PublicAuditForm />} />
        <Route path="/reporte/:id" element={<PublicAuditReport />} />

        <Route path="/admin/auditorias" element={
          <ProtectedRoute allowedRoles={['super admin', 'admin']}>
            <AdminLayout><AdminAuditRequests /></AdminLayout>
          </ProtectedRoute>
        } />
        
        <Route path="/admin/analyzer" element={
          <ProtectedRoute allowedRoles={['super admin', 'admin']}>
            <AdminLayout><ConcordeAnalyzerView /></AdminLayout>
          </ProtectedRoute>
        } />

        <Route path="/admin/analisis-reportes" element={
          <ProtectedRoute allowedRoles={['super admin', 'admin']}>
            <AdminLayout><AnalisisReportGenerator /></AdminLayout>
          </ProtectedRoute>
        } />

        <Route path="/admin/extractor" element={
          <ProtectedRoute allowedRoles={['super admin', 'admin']}>
            <AdminLayout><ImageExtractorView /></AdminLayout>
          </ProtectedRoute>
        } />
        <Route path="/admin/productividad" element={
          <ProtectedRoute allowedRoles={['super admin', 'admin']}>
            <AdminLayout><ProductivityView /></AdminLayout>
          </ProtectedRoute>
        } />
        <Route path="/admin/reportes" element={
          <ProtectedRoute allowedRoles={['super admin', 'admin']}>
            <AdminLayout><ReportGenerator /></AdminLayout>
          </ProtectedRoute>
        } />

        <Route path="*" element={
          isClient ? <Navigate to="/admin/clientes/cuentacliente" replace /> : <Navigate to="/login" replace />
        } />

      </Routes>
      </Suspense>

      <GlobalMach2 />
      <GlobalConsole />
    </BrowserRouter>
  );
}

export default App;