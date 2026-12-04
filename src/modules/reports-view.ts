import { escapeHtml } from './escape-html';
import {
  STATUS_LABELS,
  type ErrorReport,
  type Ticket,
  type TicketStatus,
  type TicketTeam,
  type TicketAttachment,
  type UserProfile,
} from '../types';
import { ticketAssigneeIds, ticketAssignedTeamIds } from './ticket-flow';
import {
  ERROR_REPORT_ATTACHMENT_ACCEPT,
  ERROR_REPORT_IMAGE_ACCEPT,
  MAX_ERROR_REPORT_ATTACHMENTS,
} from './error-report-attachments';
import { formatAttachmentSize } from './ticket-attachments';

export function renderErrorReportDialog(
  email: string,
  route: string,
  companyId: string,
  companyIdReadOnly = false,
  attachmentsAvailable = true,
  consoleErrors: string[] = [],
) {
  const consoleErrorsValue = consoleErrors.join('\n');
  return `
    <form id="error-report-form" class="dialog-content">
      <div class="dialog-heading"><div><p class="eyebrow">AYÚDANOS A MEJORAR</p><h2>Reportar un error</h2></div><button class="icon-button" type="button" data-action="close-modal" aria-label="Cerrar">×</button></div>
      <p class="muted">El reporte se guardará en Cenit y se enviará a soporte@vendedores.site. No incluyas contraseñas ni información sensible.</p>
      <label>ID de empresa<input name="companyId" inputmode="numeric" pattern="([0-9]{4}|[0-9]{10})" maxlength="10" value="${escapeHtml(companyId)}" ${companyIdReadOnly ? 'readonly' : ''} required></label>
      <label>Correo de contacto (opcional)<input name="email" type="email" maxlength="254" value="${escapeHtml(email)}" autocomplete="email"></label>
      <label>¿Qué ocurrió?<textarea name="description" rows="6" maxlength="2000" required placeholder="Describe qué estabas haciendo y qué error apareció."></textarea></label>
      ${consoleErrors.length ? `<details class="error-report-console-log" open>
        <summary>Se detectaron errores de consola (${consoleErrors.length})</summary>
        <pre>${escapeHtml(consoleErrorsValue)}</pre>
        <label><input name="includeConsoleErrors" type="checkbox" checked> Incluir estos errores técnicos en el reporte</label>
        <small>Revisa el contenido antes de enviarlo. Credenciales y tokens detectados se ocultan.</small>
      </details>` : ''}
      <input type="hidden" name="consoleErrors" value="${escapeHtml(consoleErrorsValue)}">
      <label class="inventory-file-picker ${attachmentsAvailable ? '' : 'inventory-file-picker-disabled'}"><span aria-hidden="true">＋</span><span>Adjuntar imágenes</span><input name="errorReportAttachments" type="file" multiple accept="${ERROR_REPORT_IMAGE_ACCEPT}" ${attachmentsAvailable ? '' : 'disabled'} aria-label="Adjuntar imágenes al reporte"></label>
      <div class="selected-attachments" data-error-report-image-preview aria-live="polite"></div>
      <small class="muted">${attachmentsAvailable ? `Hasta ${MAX_ERROR_REPORT_ATTACHMENTS} imágenes JPG, PNG, GIF o WEBP; máximo 20 MB cada una.` : 'Adjuntos no configurados en este proyecto.'}</small>
      <label class="honeypot-field" aria-hidden="true">Sitio web<input name="website" tabindex="-1" autocomplete="off"></label>
      <input type="hidden" name="route" value="${escapeHtml(route)}">
      <div class="dialog-actions"><button class="button secondary" type="button" data-action="close-modal">Cancelar</button><button class="button primary" type="submit">Enviar reporte</button></div>
    </form>`;
}

export type ErrorReportsView = 'companies' | 'all';

export function renderErrorReports(
  reports: ErrorReport[],
  formatDate: (report: ErrorReport) => string,
  platformAdmin = false,
  view: ErrorReportsView = 'all',
  attachmentsAvailable = true,
  companyFilterId = '',
) {
  const renderAttachments = (report: ErrorReport) => {
    const attachments = report.attachments ?? [];
    if (!attachments.length) return '';
    return `<ul class="inventory-attachment-list">${attachments.map((attachment: TicketAttachment) => `
      <li class="inventory-attachment-item">
        <div class="inventory-attachment-meta"><strong>${escapeHtml(attachment.name)}</strong><small>${formatAttachmentSize(attachment.size)}</small></div>
        <button class="inventory-attachment-open" type="button" data-action="error-report-open-attachment" data-report-id="${escapeHtml(report.id)}" data-path="${escapeHtml(attachment.path)}" aria-label="Ver ${escapeHtml(attachment.name)}"><span aria-hidden="true">↗</span><span>Ver archivo</span></button>
        <button class="inventory-attachment-download" type="button" data-action="error-report-download-attachment" data-report-id="${escapeHtml(report.id)}" data-path="${escapeHtml(attachment.path)}" data-name="${escapeHtml(attachment.name)}" aria-label="Descargar ${escapeHtml(attachment.name)}"><span aria-hidden="true">↓</span><span>Descargar</span></button>
      </li>`).join('')}</ul>`;
  };

  const renderReportCard = (report: ErrorReport, showCompany = false) => {
    const emailLabel = report.emailStatus === 'sent' ? 'Correo enviado'
      : report.emailStatus === 'failed' ? 'Correo no enviado'
        : 'Enviando correo';
    const emailClass = report.emailStatus === 'sent' ? 'status-resuelto'
      : report.emailStatus === 'failed' ? 'priority-critica'
        : 'priority-media';
    const reviewLabel = report.reviewStatus === 'reviewed' ? 'Revisado' : 'Pendiente';
    const reviewClass = report.reviewStatus === 'reviewed' ? 'status-resuelto' : 'status-abierto';
    const nextReviewStatus = report.reviewStatus === 'reviewed' ? 'pending' : 'reviewed';
    const actionLabel = report.reviewStatus === 'reviewed' ? 'Reabrir' : 'Marcar revisado';
    const companyLabel = report.companyName || `Empresa ${report.companyId}`;
    return `
      <article class="report-card" data-report-id="${escapeHtml(report.id)}" tabindex="-1">
        <div class="report-heading">
          <div><strong>${escapeHtml(report.reporterEmail || 'Reporte anónimo')}</strong><time>${escapeHtml(formatDate(report))}</time></div>
          <div class="report-badges">${showCompany ? `<span class="badge report-company-badge">${escapeHtml(companyLabel)}</span>` : ''}<span class="badge ${emailClass}">${emailLabel}</span><span class="badge ${reviewClass}">${reviewLabel}</span></div>
        </div>
        <p class="report-description">${escapeHtml(report.description)}</p>
        ${report.solution ? `<div class="report-solution-saved"><strong>Solución registrada</strong><p>${escapeHtml(report.solution)}</p></div>` : ''}
        <form class="report-solution-form" data-report-solution-form data-id="${escapeHtml(report.id)}">
          <label>Detalle de solución<textarea name="solution" rows="3" maxlength="2000" placeholder="Describe qué se hizo para resolver el error.">${escapeHtml(report.solution ?? '')}</textarea></label>
          <button class="button secondary" type="submit">Guardar solución</button>
        </form>
        <section class="report-attachments">
          <div class="report-attachments-heading"><strong>Archivos adjuntos</strong><small>${report.attachments?.length ?? 0}/${MAX_ERROR_REPORT_ATTACHMENTS} archivos · hasta 20 MB cada uno</small></div>
          ${renderAttachments(report)}
          <form class="report-attachments-form" data-report-attachments-form data-id="${escapeHtml(report.id)}">
            <label class="inventory-file-picker ${attachmentsAvailable ? '' : 'inventory-file-picker-disabled'}"><span aria-hidden="true">＋</span><span>Adjuntar archivos</span><input name="errorReportAttachments" type="file" multiple accept="${ERROR_REPORT_ATTACHMENT_ACCEPT}" ${attachmentsAvailable ? '' : 'disabled'} aria-label="Adjuntar documentos, imágenes o videos al reporte"></label>
            <div class="selected-attachments" aria-live="polite"></div>
            <small class="muted">${attachmentsAvailable ? 'Imágenes, documentos y videos. Se guardarán en este reporte de error.' : 'Adjuntos no configurados en este proyecto.'}</small>
            <button class="button secondary" type="submit" ${attachmentsAvailable ? '' : 'disabled'}>Subir archivos</button>
          </form>
        </section>
        <div class="report-footer"><small>Pantalla: ${escapeHtml(report.route || 'No especificada')}</small><button class="button secondary" type="button" data-action="update-report-status" data-id="${escapeHtml(report.id)}" data-status="${nextReviewStatus}">${actionLabel}</button></div>
      </article>`;
  };

  const emptyState = '<div class="empty-state"><h2>Sin reportes de errores todavía</h2><p>Los nuevos reportes aparecerán aquí.</p></div>';
  if (!platformAdmin) {
    return reports.length
      ? `<div class="reports-list">${reports.map((report) => renderReportCard(report)).join('')}</div>`
      : emptyState;
  }

  const companyOptions = new Map<string, string>();
  reports.forEach((report) => {
    if (!companyOptions.has(report.companyId)) {
      companyOptions.set(report.companyId, report.companyName || `Empresa ${report.companyId}`);
    }
  });
  const sortedCompanies = [...companyOptions.entries()].sort((a, b) => a[1].localeCompare(b[1], 'es'));
  const selectedCompanyId = companyOptions.has(companyFilterId) ? companyFilterId : '';
  const visibleReports = selectedCompanyId
    ? reports.filter((report) => report.companyId === selectedCompanyId)
    : reports;

  let content = emptyState;
  if (visibleReports.length && view === 'companies') {
    const groups = new Map<string, ErrorReport[]>();
    visibleReports.forEach((report) => {
      const group = groups.get(report.companyId) ?? [];
      group.push(report);
      groups.set(report.companyId, group);
    });
    content = `<div class="report-company-list">${[...groups.entries()].map(([companyId, companyReports]) => {
      const companyName = companyReports.find((report) => report.companyName)?.companyName || `Empresa ${companyId}`;
      const pendingCount = companyReports.filter((report) => report.reviewStatus !== 'reviewed').length;
      return `<section class="report-company-group">
        <div class="report-company-heading"><div><h2>${escapeHtml(companyName)}</h2><small>ID ${escapeHtml(companyId)}</small></div><span class="report-company-count">${companyReports.length} ${companyReports.length === 1 ? 'error' : 'errores'} · ${pendingCount} pendientes</span></div>
        <div class="reports-list">${companyReports.map((report) => renderReportCard(report)).join('')}</div>
      </section>`;
    }).join('')}</div>`;
  } else if (visibleReports.length) {
    content = `<div class="reports-list">${visibleReports.map((report) => renderReportCard(report, true)).join('')}</div>`;
  }

  return `<section class="error-report-views">
    <div class="error-report-tabs" role="group" aria-label="Vistas de reportes de errores">
      <button class="error-report-tab ${view === 'companies' ? 'selected' : ''}" type="button" data-action="error-reports-view" data-view="companies" aria-pressed="${view === 'companies'}">Errores por empresa</button>
      <button class="error-report-tab ${view === 'all' ? 'selected' : ''}" type="button" data-action="error-reports-view" data-view="all" aria-pressed="${view === 'all'}">Todos los errores</button>
    </div>
    <label class="error-report-filter">Filtrar por empresa
      <select data-error-report-company-filter aria-label="Filtrar reportes por empresa">
        <option value="" ${selectedCompanyId ? '' : 'selected'}>Todas las empresas</option>
        ${sortedCompanies.map(([companyId, companyName]) => `<option value="${escapeHtml(companyId)}" ${selectedCompanyId === companyId ? 'selected' : ''}>${escapeHtml(companyName)} · ${escapeHtml(companyId)}</option>`).join('')}
      </select>
    </label>
    ${content}
  </section>`;
}

function ticketDate(ticket: Ticket): Date | null {
  return ticket.createdAt?.toDate() ?? null;
}

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function countBy<T>(items: T[], getKey: (item: T) => string): Map<string, number> {
  const counts = new Map<string, number>();
  items.forEach((item) => counts.set(getKey(item), (counts.get(getKey(item)) ?? 0) + 1));
  return counts;
}

export function renderSystemReports(tickets: Ticket[], users: UserProfile[], teams: TicketTeam[] = []) {
  const statusCounts: Record<TicketStatus, number> = {
    abierto: 0,
    progreso: 0,
    revision: 0,
    resuelto: 0,
    anulado: 0,
  };
  tickets.forEach((ticket) => statusCounts[ticket.status]++);

  const today = startOfDay(new Date());
  const week = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(today);
    date.setDate(today.getDate() - (6 - index));
    return date;
  });
  const weekCounts = week.map((date) =>
    tickets.filter((ticket) => {
      const created = ticketDate(ticket);
      return created ? startOfDay(created).getTime() === date.getTime() : false;
    }).length,
  );

  const categoryCounts = countBy(tickets, (ticket) => ticket.category || 'Sin categoría');
  const priorityCounts = countBy(tickets, (ticket) => ticket.priority);
  const categoryEntries = [...categoryCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  const priorityLabels = { baja: 'Baja', media: 'Media', alta: 'Alta', critica: 'Crítica' };
  const priorityEntries = (Object.entries(priorityLabels) as [keyof typeof priorityLabels, string][])
    .map(([key, label]) => [label, priorityCounts.get(key) ?? 0] as [string, number]);

  const resolvedTickets = tickets.filter((ticket) => ticket.status === 'resuelto');
  const resolutionDays = resolvedTickets
    .map((ticket) => {
      const created = ticketDate(ticket);
      const closed = ticket.closedAt?.toDate();
      return created && closed ? Math.max(0, (closed.getTime() - created.getTime()) / 86400000) : null;
    })
    .filter((days): days is number => days !== null);
  const averageResolution = resolutionDays.length
    ? (resolutionDays.reduce((sum, days) => sum + days, 0) / resolutionDays.length).toFixed(1)
    : '0';

  const openStatuses = new Set<TicketStatus>(['abierto', 'progreso', 'revision']);
  const dayKey = today.toISOString().slice(0, 10);
  const overdueCount = tickets.filter((ticket) => openStatuses.has(ticket.status)
    && ticket.dueDate && ticket.dueDate < dayKey).length;
  const unassignedCount = tickets.filter((ticket) => openStatuses.has(ticket.status)
    && ticketAssigneeIds(ticket, teams).length === 0).length;

  const statusTotal = Math.max(tickets.length, 1);
  const statusSegments = [
    ['abierto', '#3f79c9', statusCounts.abierto],
    ['progreso', '#f0a22f', statusCounts.progreso],
    ['revision', '#8058c8', statusCounts.revision],
    ['resuelto', '#18b56a', statusCounts.resuelto],
    ['anulado', '#d84c4c', statusCounts.anulado],
  ] as [TicketStatus, string, number][];
  let gradientPosition = 0;
  const gradient = statusSegments.map(([, color, count]) => {
    const start = gradientPosition;
    gradientPosition += count / statusTotal * 360;
    return `${color} ${start.toFixed(1)}deg ${gradientPosition.toFixed(1)}deg`;
  }).join(', ');

  const maxCategory = Math.max(...categoryEntries.map(([, count]) => count), 1);
  const maxPriority = Math.max(...priorityEntries.map(([, count]) => count), 1);
  const maxWeek = Math.max(...weekCounts, 1);
  const weekLabels = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];

  const agents = users
    .filter((user) => user.active && (user.role === 'agent' || user.role === 'admin'))
    .map((user) => {
      const assigned = tickets.filter((ticket) => ticketAssigneeIds(ticket, teams).includes(user.uid));
      return {
        user,
        assignedCount: assigned.length,
        inProgressCount: assigned.filter((ticket) => openStatuses.has(ticket.status) && ticket.status !== 'abierto').length,
        resolvedCount: assigned.filter((ticket) => ticket.status === 'resuelto').length,
        overdueCount: assigned.filter((ticket) => openStatuses.has(ticket.status)
          && ticket.dueDate && ticket.dueDate < dayKey).length,
      };
    })
    .sort((a, b) => b.assignedCount - a.assignedCount);

  const initials = (name: string) => name.split(/\s+/).slice(0, 2).map((part) => part[0] ?? '').join('').toUpperCase();

  return `
    <div class="system-reports">
      <div class="system-reports-heading">
        <div><p class="eyebrow">GESTIÓN DE SOPORTE</p><h1>Reportes</h1><p>Resumen del desempeño de tu operación en Cenit.</p></div>
        <button class="system-export" type="button" data-action="export-reports">Exportar todo en CSV</button>
      </div>

      <div class="system-kpis">
        <article><strong>${tickets.length}</strong><span>Tickets totales</span></article>
        <article><strong>${statusCounts.abierto + statusCounts.progreso + statusCounts.revision}</strong><span>Abiertos</span></article>
        <article><strong>${statusCounts.resuelto}</strong><span>Resueltos</span></article>
        <article class="danger"><strong>${overdueCount}</strong><span>Vencidos</span></article>
        <article><strong>${averageResolution}</strong><span>Días promedio de resolución</span></article>
        <article><strong>${unassignedCount}</strong><span>Sin asignar</span></article>
      </div>

      <div class="system-grid">
        <article class="system-card status-card">
          <h2>Tickets por estado</h2>
          <div class="status-donut-wrap">
            <div class="status-donut" style="background: conic-gradient(${gradient})">
              <div></div>
            </div>
            <div class="status-legend">
              ${statusSegments.map(([status, color, count]) => `<div><i style="background:${color}"></i><span>${STATUS_LABELS[status]}</span><b>${count}</b></div>`).join('')}
            </div>
          </div>
        </article>

        <article class="system-card">
          <h2>Creados en los últimos 7 días</h2>
          <div class="week-chart" aria-label="Tickets creados por día">
            ${week.map((date, index) => `<div class="week-column"><b>${weekCounts[index]}</b><i style="height:${Math.max(weekCounts[index] / maxWeek * 100, weekCounts[index] ? 16 : 4)}%"></i><span>${weekLabels[date.getDay()]}</span></div>`).join('')}
          </div>
        </article>

        <article class="system-card">
          <h2>Por categoría</h2>
          <div class="bar-list">
            ${categoryEntries.length ? categoryEntries.map(([label, count]) => `
              <div class="bar-row"><span>${escapeHtml(label)}</span><div><i style="width:${count / maxCategory * 100}%"></i></div><b>${count}</b></div>`).join('') : '<p class="system-empty">Sin datos</p>'}
          </div>
        </article>

        <article class="system-card">
          <h2>Por prioridad</h2>
          <div class="bar-list">
            ${priorityEntries.map(([label, count]) => `
              <div class="bar-row"><span>${escapeHtml(label)}</span><div><i style="width:${count / maxPriority * 100}%"></i></div><b>${count}</b></div>`).join('')}
          </div>
        </article>
      </div>

      <article class="system-card agent-card">
        <h2>Carga por agente</h2>
        <div class="agent-table" role="table">
          <div class="agent-table-head" role="row"><span>Agente</span><span>Asignados</span><span>En curso</span><span>Resueltos</span><span>Vencidos</span></div>
          ${agents.length ? agents.map(({ user, assignedCount, inProgressCount, resolvedCount, overdueCount }) => `
            <div class="agent-table-row" role="row">
              <span class="agent-name"><i>${escapeHtml(initials(user.name))}</i><b>${escapeHtml(user.name)}</b></span>
              <span>${assignedCount}</span><span>${inProgressCount}</span><span>${resolvedCount}</span><span>${overdueCount}</span>
            </div>`).join('') : '<div class="system-empty-row">No hay agentes activos</div>'}
        </div>
      </article>
    </div>`;
}

export function buildReportsCsv(tickets: Ticket[], users: UserProfile[] = [], teams: TicketTeam[] = []) {
  const rows = [
    ['ID', 'Título', 'Categoría', 'Prioridad', 'Estado', 'Responsables', 'Fecha límite', 'Creado'],
    ...tickets.map((ticket) => [
      ticket.id,
      ticket.title,
      ticket.category,
      ticket.priority,
      STATUS_LABELS[ticket.status],
      [
        ...teams.filter((team) => ticketAssignedTeamIds(ticket).includes(team.id)).map((team) => `Equipo: ${team.name}`),
        ...ticketAssigneeIds(ticket, teams)
          .map((id) => users.find((user) => user.uid === id)?.name)
          .filter((name): name is string => Boolean(name)),
      ].join('; '),
      ticket.dueDate,
      ticketDate(ticket)?.toISOString() ?? '',
    ]),
  ];
  return rows.map((row) => row.map((value) => `"${String(value).replace(/"/g, '""')}"`).join(',')).join('\r\n');
}
