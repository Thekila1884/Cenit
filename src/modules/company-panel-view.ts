import { routeHref } from './router';
import { escapeHtml } from './escape-html';

export interface CompanyPanelTicket {
  id: string;
  ticketNumber: number | null;
  title: string;
  status: string;
  priority: string;
  createdByName: string;
  createdAt: number | null;
}

export interface CompanyPanelSnapshot {
  companyId: string;
  companyName: string;
  status: 'active' | 'paused' | 'deleted';
  metrics: {
    tickets: number;
    openTickets: number;
    activeUsers: number;
    assets: number;
    assignedAssets: number;
    contracts: number;
  };
  recentTickets: CompanyPanelTicket[];
}

const companyStatusLabels: Record<CompanyPanelSnapshot['status'], string> = {
  active: 'Activa',
  paused: 'Suscripción pausada',
  deleted: 'Eliminada',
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

function formatPanelDate(value: number | null) {
  return value === null
    ? 'Fecha no disponible'
    : new Date(value).toLocaleString('es', { dateStyle: 'medium', timeStyle: 'short' });
}

export function renderCompanyPanelPreview(
  panel: CompanyPanelSnapshot | null,
  companyId: string,
  loading: boolean,
  error: string,
) {
  const companyName = panel?.companyName ?? companyId;
  return `
    <section class="company-panel-preview">
      <div class="company-panel-preview-banner" role="status">
        <div>
          <p class="eyebrow">MODO DE INSPECCIÓN · SOLO LECTURA</p>
          <strong>Estás dentro de la vista de ${escapeHtml(companyName)}</strong>
          <span>Los cambios están deshabilitados en esta vista.</span>
        </div>
        <a class="button secondary" href="${routeHref('companies')}">Volver al panel global</a>
      </div>
      ${error ? `<div class="notice error" role="alert">No se pudo cargar el panel. ${escapeHtml(error)}</div>` : ''}
      ${loading
        ? '<div class="inventory-loading"><span class="spinner"></span><p>Cargando el panel de la empresa…</p></div>'
        : panel ? `
          <header class="company-panel-preview-heading">
            <div><p class="eyebrow">PANEL DEL CLIENTE</p><h1>${escapeHtml(panel.companyName)}</h1><p class="muted">Resumen de la información visible para su equipo administrador.</p></div>
            <span class="badge company-status-${panel.status}">${companyStatusLabels[panel.status]}</span>
          </header>
          <div class="company-panel-metrics">
            <article><span>Tickets</span><strong>${panel.metrics.tickets}</strong></article>
            <article><span>Tickets activos</span><strong>${panel.metrics.openTickets}</strong></article>
            <article><span>Usuarios activos</span><strong>${panel.metrics.activeUsers}</strong></article>
            <article><span>Equipos</span><strong>${panel.metrics.assets}</strong></article>
            <article><span>Equipos asignados</span><strong>${panel.metrics.assignedAssets}</strong></article>
            <article><span>Contratos de entrega</span><strong>${panel.metrics.contracts}</strong></article>
          </div>
          <section class="company-panel-recent">
            <div class="company-panel-recent-heading"><div><p class="eyebrow">ACTIVIDAD</p><h2>Tickets recientes</h2></div><span>${panel.recentTickets.length} mostrados</span></div>
            ${panel.recentTickets.length ? `
              <div class="company-table-wrap">
                <table class="company-panel-ticket-table">
                  <thead><tr><th>Ticket</th><th>Asunto</th><th>Estado</th><th>Prioridad</th><th>Solicitante</th><th>Fecha</th></tr></thead>
                  <tbody>${panel.recentTickets.map((ticket) => `
                    <tr>
                      <td>${escapeHtml(ticket.ticketNumber === null ? ticket.id : String(ticket.ticketNumber))}</td>
                      <td><strong>${escapeHtml(ticket.title)}</strong></td>
                      <td>${escapeHtml(ticketStatusLabels[ticket.status] ?? ticket.status)}</td>
                      <td>${escapeHtml(ticketPriorityLabels[ticket.priority] ?? ticket.priority)}</td>
                      <td>${escapeHtml(ticket.createdByName)}</td>
                      <td>${escapeHtml(formatPanelDate(ticket.createdAt))}</td>
                    </tr>`).join('')}</tbody>
                </table>
              </div>`
              : '<div class="empty-state"><h2>No hay tickets todavía</h2><p>Las solicitudes de esta empresa aparecerán aquí.</p></div>'}
          </section>
        ` : ''}
    </section>`;
}
