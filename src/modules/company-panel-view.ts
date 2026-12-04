import { companyPanelHref, routeHref, type CompanyPanelModule } from './router';
import { escapeHtml } from './escape-html';

export interface CompanyPanelTicket {
  id: string;
  ticketNumber: number | null;
  title: string;
  status: string;
  priority: string;
  createdBy: string;
  createdByName: string;
  assignedTo: string | null;
  assignedToIds: string[];
  assignedTeamIds: string[];
  category: string;
  createdAt: number | null;
}

export interface CompanyPanelUser {
  uid: string;
  name: string;
  email: string;
  department: string;
  role: 'admin' | 'agent' | 'user';
  active: boolean;
}

export interface CompanyPanelAsset {
  id: string;
  assetTag: string;
  name: string;
  categoryName: string;
  manufacturer: string;
  model: string;
  serialNumber: string;
  status: string;
  assignedToName: string;
  locationName: string;
  purchaseDate: string;
  lastMaintenanceDate: string;
  lastInspectionDate: string;
  notes: string;
  specifications: Record<string, string>;
  archived: boolean;
  updatedAt: number | null;
}

export interface CompanyPanelContract {
  id: string;
  contractNumber: string;
  assetTag: string;
  assetName: string;
  categoryName: string;
  manufacturer: string;
  model: string;
  serialNumber: string;
  specifications: Record<string, string>;
  recipientName: string;
  recipientEmail: string;
  recipientDepartment: string;
  previousRecipientName: string;
  deliveredByName: string;
  condition: string;
  accessories: string;
  observations: string;
  clauses: string;
  recipientSigned: boolean;
  delivererSigned: boolean;
  deliveredAt: number | null;
}

export interface CompanyPanelSnapshot {
  companyId: string;
  companyName: string;
  status: 'active' | 'paused' | 'deleted';
  createdAt: number | null;
  primaryAdmin: CompanyPanelUser | null;
  metrics: {
    tickets: number;
    openTickets: number;
    activeUsers: number;
    assets: number;
    assignedAssets: number;
    contracts: number;
    errorReports: number;
  };
  ticketStatuses: Record<string, number>;
  tickets: CompanyPanelTicket[];
  myTickets: CompanyPanelTicket[];
  users: CompanyPanelUser[];
  settings: {
    ticketCategories: Array<{ name: string; types: Array<{ name: string; issues: string[] }> }>;
    ticketTeams: Array<{ id: string; name: string; memberIds: string[] }>;
    ticketRouting: Array<{
      category: string;
      type: string;
      issue: string;
      teamNames: string[];
      userNames: string[];
    }>;
    departments: string[];
    notificationSettings: unknown;
  };
  assets: CompanyPanelAsset[];
  contracts: CompanyPanelContract[];
  notifications: Array<{
    id: string;
    eventType: string;
    title: string;
    message: string;
    read: boolean;
    createdAt: number | null;
  }>;
  errorReports: Array<{
    id: string;
    title: string;
    status: string;
    createdAt: number | null;
  }>;
}

const companyStatusLabels: Record<CompanyPanelSnapshot['status'], string> = {
  active: 'Activa',
  paused: 'Suscripción pausada',
  deleted: 'Eliminada',
};

const moduleLabels: Record<CompanyPanelModule, string> = {
  overview: 'Panel principal',
  mine: 'Mis tickets',
  tickets: 'Todos los tickets',
  users: 'Usuarios',
  reports: 'Información',
  settings: 'Ajustes',
  inventory: 'Inventario',
  contracts: 'Contratos de equipos',
  notifications: 'Notificaciones',
};

const ticketStatusLabels: Record<string, string> = {
  abierto: 'Abierto',
  progreso: 'En progreso',
  revision: 'En revisión',
  resuelto: 'Resuelto',
  anulado: 'Anulado',
};

const ticketPriorityLabels: Record<string, string> = {
  baja: 'Baja',
  media: 'Media',
  alta: 'Alta',
  critica: 'Crítica',
};

const assetStatusLabels: Record<string, string> = {
  available: 'Disponible',
  assigned: 'Asignado',
  maintenance: 'En mantenimiento',
  repair: 'En reparación',
  retired: 'Retirado',
  lost: 'Extraviado',
};

const contractConditionLabels: Record<string, string> = {
  new: 'Nuevo',
  good: 'Buen estado',
  fair: 'Estado regular',
  damaged: 'Con daños observados',
};

const modules: CompanyPanelModule[] = [
  'overview',
  'mine',
  'tickets',
  'users',
  'reports',
  'settings',
  'inventory',
  'contracts',
  'notifications',
];

function formatPanelDate(value: number | null) {
  return value === null
    ? 'Fecha no disponible'
    : new Date(value).toLocaleString('es', { dateStyle: 'medium', timeStyle: 'short' });
}

function renderTicketTable(tickets: CompanyPanelTicket[]) {
  if (!tickets.length) return '<div class="empty-state"><h2>No hay tickets</h2><p>Esta empresa todavía no registra solicitudes.</p></div>';
  return `<div class="company-table-wrap"><table class="company-panel-ticket-table">
    <thead><tr><th>Ticket</th><th>Asunto</th><th>Categoría</th><th>Estado</th><th>Prioridad</th><th>Solicitante</th><th>Fecha</th></tr></thead>
    <tbody>${tickets.map((ticket) => `
      <tr>
        <td>${escapeHtml(ticket.ticketNumber === null ? ticket.id : String(ticket.ticketNumber))}</td>
        <td><strong>${escapeHtml(ticket.title)}</strong></td>
        <td>${escapeHtml(ticket.category || '—')}</td>
        <td>${escapeHtml(ticketStatusLabels[ticket.status] ?? ticket.status)}</td>
        <td>${escapeHtml(ticketPriorityLabels[ticket.priority] ?? ticket.priority)}</td>
        <td>${escapeHtml(ticket.createdByName)}</td>
        <td>${escapeHtml(formatPanelDate(ticket.createdAt))}</td>
      </tr>`).join('')}</tbody>
  </table></div>`;
}

function renderModuleContent(panel: CompanyPanelSnapshot, selectedModule: CompanyPanelModule) {
  if (selectedModule === 'mine') {
    const admin = panel.primaryAdmin;
    return `<section class="company-panel-module">
      <h1>Mis tickets</h1>
      <p class="muted">${admin
        ? `Vista de ejemplo para la cuenta administradora ${escapeHtml(admin.name)} (${escapeHtml(admin.email)}).`
        : 'No hay una cuenta administradora activa para mostrar tickets personales.'}</p>
      ${renderTicketTable(panel.myTickets)}
    </section>`;
  }

  if (selectedModule === 'tickets') {
    return `<section class="company-panel-module"><h1>Todos los tickets</h1><p class="muted">Solicitudes de ${escapeHtml(panel.companyName)}.</p>${renderTicketTable(panel.tickets)}</section>`;
  }

  if (selectedModule === 'users') {
    return `<section class="company-panel-module">
      <h1>Usuarios</h1>
      <p class="muted">${panel.users.length} usuarios de esta empresa. Se muestran únicamente perfiles cuyo ID de empresa coincide con ${escapeHtml(panel.companyId)}.</p>
      ${panel.users.length ? `<div class="company-table-wrap"><table class="company-panel-ticket-table">
        <thead><tr><th>Nombre</th><th>Correo</th><th>Departamento</th><th>Rol</th><th>Estado</th></tr></thead>
        <tbody>${panel.users.map((user) => `<tr>
          <td><strong>${escapeHtml(user.name)}</strong></td>
          <td>${escapeHtml(user.email || '—')}</td>
          <td>${escapeHtml(user.department || '—')}</td>
          <td>${user.role === 'admin' ? 'Administrador' : user.role === 'agent' ? 'Agente' : 'Usuario'}</td>
          <td>${user.active ? 'Activo' : 'Inactivo'}</td>
        </tr>`).join('')}</tbody>
      </table></div>` : '<div class="empty-state"><h2>No hay usuarios registrados</h2></div>'}
    </section>`;
  }

  if (selectedModule === 'reports') {
    return `<section class="company-panel-module">
      <h1>Información</h1>
      <p class="muted">Resumen calculado exclusivamente con los registros de ${escapeHtml(panel.companyName)}.</p>
      <div class="company-panel-metrics">
        ${Object.entries(ticketStatusLabels).map(([status, label]) => `<article><span>${label}</span><strong>${panel.ticketStatuses[status] ?? 0}</strong></article>`).join('')}
        <article><span>Reportes de error</span><strong>${panel.metrics.errorReports}</strong></article>
      </div>
      <section class="company-panel-recent"><h2>Reportes recientes</h2>
        ${panel.errorReports.length ? `<div class="company-table-wrap"><table class="company-panel-ticket-table">
          <thead><tr><th>Reporte</th><th>Estado</th><th>Fecha</th></tr></thead>
          <tbody>${panel.errorReports.map((report) => `<tr><td><strong>${escapeHtml(report.title)}</strong></td><td>${escapeHtml(report.status)}</td><td>${escapeHtml(formatPanelDate(report.createdAt))}</td></tr>`).join('')}</tbody>
        </table></div>` : '<p class="muted">No hay reportes de error para esta empresa.</p>'}
      </section>
    </section>`;
  }

  if (selectedModule === 'settings') {
    return `<section class="company-panel-module">
      <h1>Ajustes</h1>
      <p class="muted">Configuración perteneciente a ${escapeHtml(panel.companyName)}.</p>
      <div class="company-panel-setting-grid">
        <article><h2>Categorías y tipos</h2>${panel.settings.ticketCategories.length
          ? `<ul>${panel.settings.ticketCategories.map((category) => `<li><strong>${escapeHtml(category.name)}</strong><ul>${category.types.map((type) => `<li>${escapeHtml(type.name)} · ${type.issues.length} opciones</li>`).join('')}</ul></li>`).join('')}</ul>`
          : '<p class="muted">Se usan las categorías predeterminadas.</p>'}</article>
        <article><h2>Equipos de soporte</h2>${panel.settings.ticketTeams.length
          ? `<ul>${panel.settings.ticketTeams.map((team) => `<li><strong>${escapeHtml(team.name)}</strong> · ${team.memberIds.length} integrantes</li>`).join('')}</ul>`
          : '<p class="muted">No hay equipos configurados.</p>'}</article>
        <article><h2>Asignación automática</h2>${panel.settings.ticketRouting.length
          ? `<ul>${panel.settings.ticketRouting.map((rule) => `<li><strong>${escapeHtml(rule.category)} · ${escapeHtml(rule.type)} · ${escapeHtml(rule.issue)}</strong><ul>${rule.teamNames.length ? `<li>Equipos: ${rule.teamNames.map(escapeHtml).join(', ')}</li>` : ''}${rule.userNames.length ? `<li>Usuarios: ${rule.userNames.map(escapeHtml).join(', ')}</li>` : ''}</ul></li>`).join('')}</ul>`
          : '<p class="muted">No hay reglas de asignación automática.</p>'}</article>
        <article><h2>Departamentos</h2>${panel.settings.departments.length
          ? `<ul>${panel.settings.departments.map((department) => `<li>${escapeHtml(department)}</li>`).join('')}</ul>`
          : '<p class="muted">No hay departamentos configurados.</p>'}</article>
        <article><h2>Notificaciones</h2><p>${panel.settings.notificationSettings ? 'Hay preferencias de notificación guardadas para esta empresa.' : 'Se utilizan las preferencias predeterminadas.'}</p></article>
      </div>
    </section>`;
  }

  if (selectedModule === 'inventory') {
    return `<section class="company-panel-module">
      <div class="company-panel-module-heading"><div><h1>Inventario</h1><p class="muted">${panel.metrics.assets} equipos de ${escapeHtml(panel.companyName)}.</p></div><button class="button secondary" type="button" data-action="download-company-inventory">↓ Descargar CSV</button></div>
      ${panel.assets.length ? `<div class="company-table-wrap"><table class="company-panel-ticket-table">
        <thead><tr><th>Activo</th><th>Equipo</th><th>Categoría</th><th>Estado</th><th>Responsable</th><th>Ubicación</th></tr></thead>
        <tbody>${panel.assets.map((asset) => `<tr>
          <td>${escapeHtml(asset.assetTag)}</td><td><strong>${escapeHtml(asset.name)}</strong><small>${escapeHtml([asset.manufacturer, asset.model].filter(Boolean).join(' '))}</small></td>
          <td>${escapeHtml(asset.categoryName || '—')}</td><td>${escapeHtml(asset.archived ? 'Retirado' : assetStatusLabels[asset.status] ?? asset.status)}</td>
          <td>${escapeHtml(asset.assignedToName || 'Sin asignar')}</td><td>${escapeHtml(asset.locationName || '—')}</td>
        </tr>`).join('')}</tbody>
      </table></div>` : '<div class="empty-state"><h2>No hay equipos registrados</h2></div>'}
    </section>`;
  }

  if (selectedModule === 'contracts') {
    return `<section class="company-panel-module">
      <div class="company-panel-module-heading"><div><h1>Contratos de equipos</h1><p class="muted">${panel.metrics.contracts} contratos de entrega de esta empresa.</p></div><button class="button secondary" type="button" data-action="download-company-contracts">↓ Descargar CSV</button></div>
      ${panel.contracts.length ? `<div class="company-table-wrap"><table class="company-panel-ticket-table">
        <thead><tr><th>Contrato</th><th>Equipo</th><th>Receptor</th><th>Condición</th><th>Entregado por</th><th>Fecha</th></tr></thead>
        <tbody>${panel.contracts.map((contract) => `<tr>
          <td>${escapeHtml(contract.contractNumber)}</td>
          <td><strong>${escapeHtml(contract.assetTag)} · ${escapeHtml(contract.assetName)}</strong></td>
          <td>${escapeHtml(contract.recipientName)}${contract.recipientDepartment ? `<small>${escapeHtml(contract.recipientDepartment)}</small>` : ''}</td>
          <td>${escapeHtml(contractConditionLabels[contract.condition] ?? contract.condition)}</td>
          <td>${escapeHtml(contract.deliveredByName || '—')}</td>
          <td>${escapeHtml(formatPanelDate(contract.deliveredAt))}</td>
        </tr>`).join('')}</tbody>
      </table></div>` : '<div class="empty-state"><h2>No hay contratos registrados</h2></div>'}
    </section>`;
  }

  if (selectedModule === 'notifications') {
    const admin = panel.primaryAdmin;
    return `<section class="company-panel-module">
      <h1>Notificaciones</h1>
      <p class="muted">${admin
        ? `Notificaciones personales de la cuenta administradora ${escapeHtml(admin.name)}.`
        : 'Las notificaciones son personales; no se encontró una cuenta administradora activa.'}</p>
      ${panel.notifications.length ? `<div class="company-panel-notifications">${panel.notifications.map((notification) => `
        <article class="${notification.read ? '' : 'unread'}"><div><strong>${escapeHtml(notification.title)}</strong><span>${escapeHtml(formatPanelDate(notification.createdAt))}</span></div><p>${escapeHtml(notification.message)}</p></article>`).join('')}</div>` : '<div class="empty-state"><h2>No hay notificaciones</h2></div>'}
    </section>`;
  }

  return `<section class="company-panel-module">
    <header class="company-panel-preview-heading">
      <div><p class="eyebrow">PANEL DEL CLIENTE</p><h1>${escapeHtml(panel.companyName)}</h1><p class="muted">Vista de administrador de cliente; los datos mostrados pertenecen a esta empresa.</p></div>
      <span class="badge company-status-${panel.status}">${companyStatusLabels[panel.status]}</span>
    </header>
    <div class="company-panel-company-info">
      <article><span>Empresa</span><strong>${escapeHtml(panel.companyName)}</strong></article>
      <article><span>Código de empresa</span><strong>${escapeHtml(panel.companyId)}</strong></article>
      <article><span>Fecha de registro</span><strong>${escapeHtml(formatPanelDate(panel.createdAt))}</strong></article>
      <article><span>Administrador principal</span><strong>${escapeHtml(panel.primaryAdmin?.name ?? 'No asignado')}</strong><small>${escapeHtml(panel.primaryAdmin?.email ?? '')}</small></article>
    </div>
    <div class="company-panel-metrics">
      <article><span>Tickets</span><strong>${panel.metrics.tickets}</strong></article>
      <article><span>Tickets activos</span><strong>${panel.metrics.openTickets}</strong></article>
      <article><span>Usuarios activos</span><strong>${panel.metrics.activeUsers}</strong></article>
      <article><span>Equipos</span><strong>${panel.metrics.assets}</strong></article>
      <article><span>Equipos asignados</span><strong>${panel.metrics.assignedAssets}</strong></article>
      <article><span>Contratos de entrega</span><strong>${panel.metrics.contracts}</strong></article>
    </div>
    <section class="company-panel-recent"><div class="company-panel-recent-heading"><div><p class="eyebrow">ACTIVIDAD</p><h2>Tickets recientes</h2></div><span>${Math.min(panel.tickets.length, 8)} mostrados</span></div>${renderTicketTable(panel.tickets.slice(0, 8))}</section>
  </section>`;
}

export function renderCompanyPanelPreview(
  panel: CompanyPanelSnapshot | null,
  companyId: string,
  selectedModule: CompanyPanelModule,
  loading: boolean,
  error: string,
  platformAdminName: string,
) {
  const companyName = panel?.companyName ?? companyId;
  return `
    <div class="app-shell company-inspection-shell">
      <aside class="sidebar">
        <div class="brand"><span class="brand-mark">C</span><span>Cenit</span></div>
        <p class="side-label">VISTA DE CLIENTE · SOLO LECTURA</p>
        <div class="company-preview-sidebar">
          <strong>${escapeHtml(companyName || 'Empresa')}</strong>
          <small>${escapeHtml(companyId || 'ID no indicado')}</small>
          <span>Datos aislados de esta empresa</span>
        </div>
        <nav class="navigation" aria-label="Módulos del cliente">
          ${modules.map((module) => `<a class="nav-item ${selectedModule === module ? 'selected' : ''}" href="${companyPanelHref(companyId, module)}"><span>${module === 'overview' ? '⌂' : module === 'inventory' ? '▤' : module === 'contracts' ? '▧' : module === 'notifications' ? '♢' : '▣'}</span>${moduleLabels[module]}</a>`).join('')}
        </nav>
        <div class="sidebar-bottom">
          <div class="user-summary"><span class="avatar">C</span><span class="user-meta"><strong>${escapeHtml(platformAdminName)}</strong><small>Inspección de plataforma</small></span></div>
          <a class="nav-item" href="${routeHref('companies')}"><span>↩</span>Volver al panel global</a>
          <button class="nav-item signout" type="button" data-action="signout"><span>↪</span>Cerrar sesión</button>
        </div>
      </aside>
      <main class="workspace">
        <header class="topbar"><span class="breadcrumbs">Cenit <span>/</span> ${escapeHtml(companyName || 'Panel de cliente')} <span>/</span> ${moduleLabels[selectedModule]}</span><span class="online"><i></i> Conectado</span></header>
        <section class="page-content company-panel-page">
          <div class="company-panel-preview-banner" role="status">
            <div><p class="eyebrow">MODO DE INSPECCIÓN · SOLO LECTURA</p><strong>Estás viendo los módulos de ${escapeHtml(companyName || 'la empresa seleccionada')}</strong><span>No se pueden editar datos desde esta vista.</span></div>
            <a class="button secondary" href="${routeHref('companies')}">Volver al panel global</a>
          </div>
          ${error ? `<div class="notice error" role="alert">No se pudo cargar el panel. ${escapeHtml(error)}</div>` : ''}
          ${loading
            ? '<div class="inventory-loading"><span class="spinner"></span><p>Cargando información de la empresa…</p></div>'
            : panel ? renderModuleContent(panel, selectedModule) : ''}
        </section>
      </main>
      <dialog id="modal" class="modal"></dialog>
      <div id="toast" role="status" aria-live="polite"></div>
    </div>`;
}
