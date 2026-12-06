import { escapeHtml } from './escape-html';
import {
  PRIORITY_LABELS,
  STATUS_LABELS,
  type Ticket,
  type TicketAttachment,
  type TicketCategoryOption,
  type TicketComment,
  type TicketTeam,
  type InventoryAsset,
  type UserProfile,
} from '../types';
import { formatAttachmentSize, TICKET_ATTACHMENT_ACCEPT } from './ticket-attachments';
import { ticketDisplayNumber } from './ticket-number';
import { isSupportUser, ticketAssigneeIds, ticketAssignedTeamIds, ticketDirectAssigneeIds } from './ticket-flow';

interface TicketDetailOptions {
  isStaff: boolean;
  isAdmin: boolean;
  users: UserProfile[];
  teams: TicketTeam[];
  currentUserId: string;
  currentUserEmail: string;
  assets: InventoryAsset[];
  linkedAssetId: string;
  linkedAssetLoadError: string;
  isLate: (ticket: Ticket) => boolean;
  formatDate: (timestamp: Ticket['createdAt']) => string;
}

export function renderTicketAssetSearchResults(assets: InventoryAsset[], search: string) {
  const normalizedSearch = search.trim().toLocaleLowerCase('es');
  if (!normalizedSearch) {
    return '<p class="ticket-asset-search-hint">Busca por etiqueta, nombre, categoría o número de serie.</p>';
  }
  const matches = assets.filter((asset) => !asset.archivedAt && [
    asset.assetTag,
    asset.name,
    asset.categoryName,
    asset.serialNumber,
    asset.manufacturer,
    asset.model,
  ].some((value) => value.toLocaleLowerCase('es').includes(normalizedSearch)));
  if (!matches.length) return '<p class="ticket-asset-search-hint">No se encontraron equipos con esos datos.</p>';
  return `<div class="ticket-asset-results-list">${matches.slice(0, 8).map((asset) => `
    <button class="ticket-asset-result" type="button" data-action="select-ticket-asset" data-id="${escapeHtml(asset.id)}">
      <span class="ticket-asset-result-tag">${escapeHtml(asset.assetTag)}</span>
      <strong>${escapeHtml(asset.name)}</strong>
      <small>${escapeHtml([asset.categoryName, asset.serialNumber ? `Serie ${asset.serialNumber}` : ''].filter(Boolean).join(' · '))}</small>
    </button>`).join('')}</div>`;
}

export function renderTicketRows(
  items: Ticket[],
  isLate: (ticket: Ticket) => boolean,
  users: UserProfile[] = [],
  teams: TicketTeam[] = [],
  canAssign = false,
) {
  if (!items.length) return '<div class="empty-state"><span class="empty-icon">✓</span><h2>No hay tickets</h2><p>Cuando haya solicitudes, aparecerán aquí.</p></div>';
  const supportUsers = users.filter(isSupportUser);
  return `<div class="ticket-list">${items.map((ticket) => {
    const assignedTo = ticketAssigneeIds(ticket, teams)
      .map((id) => users.find((user) => user.uid === id)?.name)
      .filter((name): name is string => Boolean(name));
    const assignedTeams = teams.filter((team) => ticketAssignedTeamIds(ticket).includes(team.id)).map((team) => team.name);
    const metadata = [
      ticket.category,
      ticket.categoryType,
      ticket.issue,
      ticket.createdByName,
      ...((assignedTo.length || assignedTeams.length)
        ? [`Responsables: ${[...assignedTeams, ...assignedTo].join(', ')}`]
        : []),
    ].filter(Boolean);
    const selectedAssigneeId = ticketDirectAssigneeIds(ticket)[0] ?? '';
    return `
    <div class="ticket-row${canAssign ? ' ticket-row-assignable' : ''}">
      <button class="ticket-row-open" type="button" data-action="detail" data-id="${escapeHtml(ticket.id)}">
        <span class="ticket-id">${escapeHtml(ticketDisplayNumber(ticket))}</span>
        <span class="ticket-main"><strong>${escapeHtml(ticket.title)}</strong><small>${escapeHtml(metadata.join(' · '))}</small></span>
      </button>
      <span class="badge status-${ticket.status}">${STATUS_LABELS[ticket.status]}</span>
      <span class="badge priority-${ticket.priority}">${PRIORITY_LABELS[ticket.priority]}</span>
      ${canAssign ? `<label class="ticket-row-assignee"><span>Responsable</span><select data-ticket-responsible data-id="${escapeHtml(ticket.id)}" aria-label="Cambiar responsable de ${escapeHtml(ticket.title)}" ${ticket.status === 'anulado' ? 'disabled' : ''}>
        <option value="" ${selectedAssigneeId ? '' : 'selected'}>Sin asignar</option>
        ${supportUsers.map((user) => `<option value="${escapeHtml(user.uid)}" ${selectedAssigneeId === user.uid ? 'selected' : ''}>${escapeHtml(user.name)}</option>`).join('')}
      </select></label>` : ''}
      <span class="due ${isLate(ticket) ? 'late' : ''}">${escapeHtml(ticket.dueDate)}${isLate(ticket) ? ' · vencido' : ''}</span>
    </div>`;
  }).join('')}</div>`;
}

export function renderNewTicketDialog(
  today: string,
  categories: TicketCategoryOption[],
  attachmentsAvailable: boolean,
) {
  const firstCategory = categories[0];
  const firstType = firstCategory?.types[0];
  return `
    <form id="ticket-form" class="dialog-content">
      <div class="dialog-heading"><div><p class="eyebrow">NUEVA SOLICITUD</p><h2>Cuéntanos qué necesitas</h2></div><button class="icon-button" type="button" data-action="close-modal" aria-label="Cerrar">×</button></div>
      <label>Asunto<input name="title" maxlength="120" required placeholder="Resume el problema o solicitud"></label>
      <label>Descripción<textarea name="description" rows="4" maxlength="4000" placeholder="Agrega los detalles que nos ayudarán a atenderte"></textarea></label>
      <div class="form-grid">
        <label>Categoría<select name="category" data-ticket-category>${categories.map((category) => `<option value="${escapeHtml(category.name)}">${escapeHtml(category.name)}</option>`).join('')}</select></label>
        <label>Tipo<select name="categoryType" data-ticket-type>${(firstCategory?.types ?? []).map((type) => `<option value="${escapeHtml(type.name)}">${escapeHtml(type.name)}</option>`).join('')}</select></label>
        <label>Falla<select name="issue" data-ticket-issue>${(firstType?.issues ?? []).map((issue) => `<option value="${escapeHtml(issue)}">${escapeHtml(issue)}</option>`).join('')}</select></label>
        <label>Prioridad<select name="priority">${Object.entries(PRIORITY_LABELS).map(([key, label]) => `<option value="${key}" ${key === 'media' ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
        <label>Fecha deseada<input name="dueDate" type="date" min="${today}" value="${today}"></label>
      </div>
      <label class="attachment-picker ${attachmentsAvailable ? '' : 'attachment-picker-disabled'}">
        <span aria-hidden="true">＋</span><span>Adjuntar imágenes, videos o documentos</span>
        <input name="attachments" type="file" multiple accept="${TICKET_ATTACHMENT_ACCEPT}" ${attachmentsAvailable ? '' : 'disabled'} aria-label="Adjuntar imágenes, videos o documentos">
      </label>
      <small class="attachment-help">${attachmentsAvailable ? 'Hasta 5 archivos · 20 MB por archivo' : 'Adjuntos no configurados en este proyecto'}</small>
      <div class="selected-attachments" aria-live="polite"></div>
      <div class="dialog-actions"><button class="button secondary" type="button" data-action="close-modal">Cancelar</button><button class="button primary" type="submit">Crear solicitud</button></div>
    </form>`;
}

export function renderTicketDetailDialog(
  ticket: Ticket,
  comments: TicketComment[],
  options: TicketDetailOptions,
  attachmentsAvailable: boolean,
) {
  const assignee = options.users.find((user) => user.uid === ticket.assignedTo);
  const requester = options.users.find((user) => user.uid === ticket.createdBy);
  const requesterEmail = requester?.email
    || (ticket.createdBy === options.currentUserId ? options.currentUserEmail : '');
  const assigneeNames = ticketAssigneeIds(ticket, options.teams)
    .map((id) => options.users.find((user) => user.uid === id)?.name)
    .filter((name): name is string => Boolean(name));
  const assignedTeamIds = ticketAssignedTeamIds(ticket);
  const assignedTeamNames = options.teams
    .filter((team) => assignedTeamIds.includes(team.id))
    .map((team) => team.name);
  const assignmentSummary = [...new Set([...assignedTeamNames, ...assigneeNames])];
  const selectedAssigneeIds = ticketDirectAssigneeIds(ticket);
  const supportUsers = options.users.filter((user) => user.active && user.role !== 'user');
  const selectedAsset = options.assets.find((asset) => asset.id === options.linkedAssetId && !asset.archivedAt);
  const canEdit = options.isStaff && ticket.status !== 'anulado';
  const dueDate = ticket.dueDate ? new Date(`${ticket.dueDate}T00:00:00`) : null;
  const dueDateLabel = dueDate && !Number.isNaN(dueDate.getTime())
    ? dueDate.toLocaleDateString('es', { dateStyle: 'long' })
    : ticket.dueDate || 'Sin fecha límite';
  return `
    <div class="ticket-detail-layout">
      <section class="ticket-detail-main">
        <div class="ticket-detail-heading">
          <div class="ticket-detail-title">
            <p class="eyebrow">${escapeHtml(ticketDisplayNumber(ticket))} · ${escapeHtml([ticket.category, ticket.categoryType, ticket.issue].filter(Boolean).join(' · '))}</p>
            <span class="ticket-detail-kicker">Solicitud de soporte</span>
            <h2>${escapeHtml(ticket.title)}</h2>
            <p class="ticket-requester-line">Solicitado por <strong>${escapeHtml(ticket.createdByName)}</strong>${requesterEmail ? ` · <a href="mailto:${escapeHtml(requesterEmail)}">${escapeHtml(requesterEmail)}</a>` : ''}</p>
            ${options.isStaff && ticket.status !== 'anulado' && ticket.status !== 'resuelto'
              ? `<button class="button danger compact-button ticket-cancel-button" type="button" data-action="cancel-ticket" data-id="${escapeHtml(ticket.id)}">Anular tiquete</button>`
              : ''}
          </div>
          <button class="icon-button" type="button" data-action="close-modal" aria-label="Cerrar">×</button>
        </div>
        <section class="ticket-description-card">
          <div class="ticket-section-heading"><h3>Descripción</h3></div>
          <p class="detail-description">${escapeHtml(ticket.description || 'Sin descripción')}</p>
        </section>
        <section class="ticket-overview-section">
          <div class="ticket-section-heading"><div><h3>Datos de la solicitud</h3><p>Estado, prioridad y seguimiento</p></div></div>
          <div class="detail-grid">
            <div><small>Estado</small>${canEdit ? `<select data-ticket-field="status" data-id="${escapeHtml(ticket.id)}">${Object.entries(STATUS_LABELS).filter(([key]) => key !== 'anulado').map(([key, label]) => `<option value="${key}" ${ticket.status === key ? 'selected' : ''}>${label}</option>`).join('')}</select>` : `<span class="badge status-${ticket.status}">${STATUS_LABELS[ticket.status]}</span>`}</div>
            <div><small>Prioridad</small>${canEdit ? `<select data-ticket-field="priority" data-id="${escapeHtml(ticket.id)}">${Object.entries(PRIORITY_LABELS).map(([key, label]) => `<option value="${key}" ${ticket.priority === key ? 'selected' : ''}>${label}</option>`).join('')}</select>` : `<span class="badge priority-${ticket.priority}">${PRIORITY_LABELS[ticket.priority]}</span>`}</div>
            <div><small>Categoría</small><strong>${escapeHtml(ticket.category || '—')}</strong></div>
            <div><small>Tipo</small><strong>${escapeHtml(ticket.categoryType || '—')}</strong></div>
            <div><small>Falla</small><strong>${escapeHtml(ticket.issue || '—')}</strong></div>
            <div><small>Fecha límite</small><strong class="${options.isLate(ticket) ? 'late' : ''}">${escapeHtml(dueDateLabel)}${options.isLate(ticket) ? ' · Vencido' : ''}</strong></div>
            <div><small>Creado</small><strong>${ticket.createdAt ? options.formatDate(ticket.createdAt) : '—'}</strong></div>
            <div><small>Última actualización</small><strong>${ticket.updatedAt ? options.formatDate(ticket.updatedAt) : '—'}</strong></div>
            ${!options.isStaff ? `<div class="ticket-readonly-assignment"><small>Responsables</small><strong>${escapeHtml(assignmentSummary.join(', ') || assignee?.name || 'Sin asignar')}</strong></div>` : ''}
            ${!options.isStaff ? `<div class="ticket-readonly-asset"><small>Equipo vinculado</small><strong>${escapeHtml(selectedAsset ? `${selectedAsset.assetTag} · ${selectedAsset.name}` : ticket.linkedAssetId ? `ID ${ticket.linkedAssetId}` : 'Sin equipo vinculado')}</strong></div>` : ''}
          </div>
          ${ticket.status === 'anulado' ? `<section class="ticket-cancellation-notice">
            <strong>Tiquete anulado${ticket.cancelledByName ? ` por ${escapeHtml(ticket.cancelledByName)}` : ''}</strong>
            <small>${ticket.cancelledAt ? escapeHtml(options.formatDate(ticket.cancelledAt)) : 'Fecha no disponible'}</small>
            <p>${escapeHtml(ticket.cancellationReason || 'No se registró un motivo.')}</p>
          </section>` : ''}
        </section>
        ${canEdit ? `
          <section class="ticket-equipment-link" data-ticket-id="${escapeHtml(ticket.id)}" aria-label="Vincular equipo al ticket">
            <div class="ticket-section-heading"><div><h3>Equipo vinculado</h3><p>El equipo seleccionado aparecerá en su expediente.</p></div></div>
            ${options.linkedAssetLoadError ? `<p class="notice error" role="alert">No se pudo cargar el inventario. ${escapeHtml(options.linkedAssetLoadError)}</p>` : ''}
            <div class="ticket-equipment-link-controls">
              <label>Buscar equipo<input type="search" data-ticket-asset-search placeholder="Etiqueta, nombre, categoría o serie" autocomplete="off" ${options.linkedAssetLoadError ? 'disabled' : ''}></label>
              <button class="button secondary" type="button" data-action="scan-ticket-asset" data-id="${escapeHtml(ticket.id)}" ${options.linkedAssetLoadError ? 'disabled' : ''}>Escanear QR</button>
            </div>
            <div class="ticket-asset-search-results" data-ticket-asset-results aria-live="polite">${renderTicketAssetSearchResults(options.assets, '')}</div>
            <input type="hidden" data-ticket-linked-asset-id value="${escapeHtml(options.linkedAssetId)}">
            <div data-ticket-selected-asset>${renderTicketAssetSelection(selectedAsset, options.linkedAssetId, true)}</div>
            <div class="ticket-equipment-link-actions"><small>Busca el equipo o escanea su QR; confirma para guardar el vínculo.</small><button class="button primary" type="button" data-action="save-ticket-asset-link" data-id="${escapeHtml(ticket.id)}" ${options.linkedAssetLoadError ? 'disabled' : ''}>Guardar vínculo</button></div>
          </section>` : ''}
        ${options.isAdmin && ticket.status !== 'anulado' ? `
          <section class="ticket-assignment-section" aria-label="Asignar responsables">
            <div class="ticket-section-heading"><div><h3>Asignación</h3><p>Marca uno o varios equipos y colaboradores.</p></div><span class="assignment-summary">${assignmentSummary.length ? `${assignmentSummary.length} responsable${assignmentSummary.length === 1 ? '' : 's'}` : 'Sin asignar'}</span></div>
            <div class="ticket-assignment-groups">
              <fieldset class="ticket-assignment-group">
                <legend>Equipos</legend>
                <div class="ticket-assignment-options">
                  ${options.teams.length ? options.teams.map((team) => `
                    <label class="ticket-assignment-option"><input type="checkbox" data-ticket-team-ids value="${escapeHtml(team.id)}" ${assignedTeamIds.includes(team.id) ? 'checked' : ''}><span><strong>${escapeHtml(team.name)}</strong><small>${team.memberIds.length} ${team.memberIds.length === 1 ? 'miembro' : 'miembros'}</small></span></label>`).join('') : '<p class="ticket-assignment-empty">No hay equipos configurados.</p>'}
                </div>
              </fieldset>
              <fieldset class="ticket-assignment-group">
                <legend>Personas</legend>
                <div class="ticket-assignment-options">
                  ${supportUsers.length ? supportUsers.map((user) => `
                    <label class="ticket-assignment-option"><input type="checkbox" data-ticket-assignee-ids value="${escapeHtml(user.uid)}" ${selectedAssigneeIds.includes(user.uid) ? 'checked' : ''}><span><strong>${escapeHtml(user.name)}</strong><small>${escapeHtml(user.department || (user.role === 'admin' ? 'Administrador' : 'Agente'))}</small></span></label>`).join('') : '<p class="ticket-assignment-empty">No hay colaboradores activos para asignar.</p>'}
                </div>
              </fieldset>
            </div>
            <div class="ticket-assignment-actions"><small>La selección se guarda al confirmar. Los miembros de un equipo también recibirán el ticket.</small><button class="button secondary" type="button" data-action="save-ticket-assignment" data-id="${escapeHtml(ticket.id)}">Guardar asignación</button></div>
          </section>` : ''}
      </section>
      <aside class="ticket-chat-panel" aria-label="Conversación del ticket">
        <header class="ticket-chat-header"><div><h3>Conversación</h3><span>${comments.length} ${comments.length === 1 ? 'mensaje' : 'mensajes'} · seguimiento de la solicitud</span></div></header>
        <div class="ticket-chat-messages" role="log" aria-live="polite">
          ${comments.length ? comments.map((comment) => `
            <article class="ticket-chat-message ${comment.authorId === options.currentUserId ? 'message-own' : 'message-other'}">
              <div class="chat-message-meta"><strong>${escapeHtml(comment.authorName)}</strong><time>${options.formatDate(comment.createdAt)}</time></div>
              ${comment.text ? `<p>${escapeHtml(comment.text)}</p>` : ''}
              ${comment.attachments?.length ? `<ul class="ticket-attachments">${comment.attachments.map((attachment: TicketAttachment) => `
                <li><button class="attachment-open" type="button" data-action="open-ticket-attachment" data-ticket-id="${escapeHtml(ticket.id)}" data-comment-id="${escapeHtml(comment.id)}" data-path="${escapeHtml(attachment.path)}" aria-label="Abrir ${escapeHtml(attachment.name)} en una pestaña nueva" ${attachmentsAvailable ? '' : 'disabled'}>
                  <span aria-hidden="true">↗</span><strong>${escapeHtml(attachment.name)}</strong><small>${formatAttachmentSize(attachment.size)}</small>
                </button></li>`).join('')}</ul>` : ''}
            </article>`).join('') : `<p class="ticket-chat-empty">${ticket.status === 'anulado' ? 'No hay mensajes en este tiquete anulado.' : 'Aún no hay mensajes. Inicia la conversación.'}</p>`}
        </div>
        ${ticket.status === 'anulado' ? '<p class="ticket-cancellation-chat-notice">La conversación está cerrada porque el tiquete fue anulado.</p>' : `<form id="comment-form" class="ticket-chat-composer" data-id="${escapeHtml(ticket.id)}">
          <textarea name="comment" rows="2" maxlength="4000" aria-label="Mensaje" placeholder="Escribe un mensaje…"></textarea>
          <div class="chat-composer-actions">
            <label class="attachment-picker ${attachmentsAvailable ? '' : 'attachment-picker-disabled'}">
              <span aria-hidden="true">＋</span><span>Adjuntar</span>
              <input name="attachments" type="file" multiple accept="${TICKET_ATTACHMENT_ACCEPT}" ${attachmentsAvailable ? '' : 'disabled'} aria-label="Adjuntar documentos, imágenes o videos">
            </label>
            <button class="button primary" type="submit" aria-label="Enviar mensaje">Enviar</button>
          </div>
          <small class="attachment-help">${attachmentsAvailable ? 'Hasta 5 archivos · 20 MB por archivo' : 'Adjuntos no configurados en este proyecto'}</small>
          <div class="selected-attachments" aria-live="polite"></div>
        </form>`}
      </aside>
    </div>`;
}

export function renderTicketCancellationDialog(ticket: Ticket) {
  return `
    <form id="ticket-cancel-form" class="dialog-content" data-id="${escapeHtml(ticket.id)}">
      <div class="dialog-heading"><div><p class="eyebrow">ANULAR TIQUETE</p><h2>Confirmar anulación</h2></div><button class="icon-button" type="button" data-action="close-modal" aria-label="Cerrar">×</button></div>
      <p>La anulación es definitiva. El tiquete y su historial se conservarán.</p>
      <label>Motivo<textarea name="reason" rows="4" maxlength="1000" required placeholder="Explica por qué se anula este tiquete."></textarea></label>
      <div class="dialog-actions"><button class="button secondary" type="button" data-action="close-modal">Cancelar</button><button class="button danger" type="submit">Anular tiquete</button></div>
    </form>`;
}

export function renderTicketAssetSelection(asset: InventoryAsset | undefined, assetId: string, editable: boolean) {
  if (!assetId) return '<p class="ticket-linked-asset-empty">No hay un equipo vinculado a este ticket.</p>';
  const description = asset
    ? [asset.categoryName, asset.serialNumber ? `Serie ${asset.serialNumber}` : ''].filter(Boolean).join(' · ')
    : `Identificador: ${assetId}`;
  return `<div class="ticket-linked-asset-card">
    <div><span class="ticket-asset-result-tag">${escapeHtml(asset?.assetTag ?? 'Equipo vinculado')}</span><strong>${escapeHtml(asset?.name ?? 'Equipo no disponible')}</strong><small>${escapeHtml(description)}</small></div>
    <div class="ticket-linked-asset-actions">
      ${asset ? `<button class="button secondary compact-button" type="button" data-action="inventory-detail" data-id="${escapeHtml(asset.id)}">Abrir expediente</button>` : ''}
      ${editable ? '<button class="button secondary compact-button" type="button" data-action="clear-ticket-asset-link">Quitar vínculo</button>' : ''}
    </div>
  </div>`;
}
