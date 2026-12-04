import { escapeHtml } from './escape-html';
import { isSupportUser } from './ticket-flow';
import { defaultCompanyNotificationSettings } from './notification-settings';
import type {
  CompanyNotificationSettings,
  TicketCategoryOption,
  TicketRoutingMap,
  TicketTeam,
  UserProfile,
} from '../types';

export function renderDepartmentField(department: string) {
  return `
    <div class="department-field">
      <label>Departamento<input name="department" data-department-field maxlength="80" value="${escapeHtml(department)}" placeholder="Ej. Soporte TI"></label>
      <button class="button secondary compact-button" type="button" data-action="remove-department" aria-label="Quitar departamento ${escapeHtml(department || 'nuevo')}">Quitar</button>
    </div>`;
}

function renderIssue(
  categoryIndex: number,
  typeIndex: number,
  issueIndex: number,
  issue: string,
  routing: TicketRoutingMap,
  supportUsers: UserProfile[],
  categoryName: string,
  typeName: string,
) {
  const assignedUserId = routing[categoryName]?.[typeName]?.[issue]?.userIds[0] ?? '';
  const key = `${categoryIndex}:${typeIndex}:${issueIndex}`;
  return `
    <div class="ticket-issue-editor">
      <label>Falla<input name="category-${categoryIndex}-type-${typeIndex}-issue-${issueIndex}" data-ticket-issue="${key}" maxlength="80" required value="${escapeHtml(issue)}" placeholder="Ej. No enciende"></label>
      <label>Responsable individual
        <select name="category-${categoryIndex}-type-${typeIndex}-issue-${issueIndex}-assignee" data-ticket-issue-assignee="${key}">
          <option value="">Sin responsable individual</option>
          ${supportUsers.map((user) => `<option value="${escapeHtml(user.uid)}" ${assignedUserId === user.uid ? 'selected' : ''}>${escapeHtml(user.name)}</option>`).join('')}
        </select>
      </label>
      <button class="button secondary compact-button" type="button" data-action="remove-ticket-issue" data-category-index="${categoryIndex}" data-type-index="${typeIndex}" data-issue-index="${issueIndex}" aria-label="Quitar falla ${escapeHtml(issue || 'nueva')}">Quitar</button>
    </div>`;
}

function renderType(
  categoryIndex: number,
  typeIndex: number,
  categoryName: string,
  type: TicketCategoryOption['types'][number],
  routing: TicketRoutingMap,
  supportUsers: UserProfile[],
) {
  return `
    <article class="ticket-type-editor">
      <label>Tipo<input name="category-${categoryIndex}-type-${typeIndex}-name" data-ticket-type-name="${categoryIndex}:${typeIndex}" maxlength="80" required value="${escapeHtml(type.name)}" placeholder="Ej. Mouse"></label>
      <div class="ticket-issue-list">
        <strong>Fallas disponibles</strong>
        ${type.issues.map((issue, issueIndex) => renderIssue(
          categoryIndex,
          typeIndex,
          issueIndex,
          issue,
          routing,
          supportUsers,
          categoryName,
          type.name,
        )).join('')}
        <small class="muted">Si no asignas una persona, el equipo configurado para la falla se encargará.</small>
      </div>
      <button class="button secondary compact-button" type="button" data-action="add-ticket-issue" data-category-index="${categoryIndex}" data-type-index="${typeIndex}">＋ Agregar falla</button>
      <button class="button secondary compact-button" type="button" data-action="remove-ticket-type" data-category-index="${categoryIndex}" data-type-index="${typeIndex}">Quitar tipo</button>
    </article>`;
}

export function renderTicketSettings(
  categories: TicketCategoryOption[],
  teams: TicketTeam[],
  routing: TicketRoutingMap,
  users: UserProfile[],
  error = '',
  expandedCategoryIndex = -1,
  classificationExpanded = false,
  flowExpanded = false,
  departments: string[] = [],
  departmentsExpanded = false,
  notificationSettings: CompanyNotificationSettings = defaultCompanyNotificationSettings(),
) {
  const supportUsers = users.filter(isSupportUser);
  const eventOptions = [
    ['newTicket', 'Nueva solicitud'],
    ['newComment', 'Nuevo comentario o respuesta'],
    ['assignment', 'Solicitud asignada o reasignada'],
    ['statusChange', 'Cambio de estado'],
    ['errorReport', 'Nuevo reporte de error'],
  ] as const;
  const channelOptions = [
    ['email', 'Correo electrónico'],
    ['inApp', 'Dentro de Cenit'],
  ] as const;
  const roleOptions = [
    ['admin', 'Administradores', 'Avisos de toda la empresa y reportes de error.'],
    ['agent', 'Agentes', 'Solicitudes y actividad de soporte de la empresa.'],
    ['user', 'Usuarios', 'Actualizaciones de sus propias solicitudes; reportes de error desactivados por defecto.'],
  ] as const;
  const additionalRecipients = notificationSettings.additionalRecipients;
  const activeUsers = users.filter((user) => user.active);
  return `
    <section class="settings-panel">
      ${error ? `<div class="notice error" role="alert">${escapeHtml(error)}</div>` : ''}
      <details class="settings-section" data-settings-section="departments" ${departmentsExpanded ? 'open' : ''}>
        <summary class="settings-section-summary">
          <span><strong>Departamentos</strong><small>Define las opciones que se podrán asignar a los usuarios de esta empresa.</small></span>
          <span class="settings-count">${departments.length} departamentos</span>
          <span class="category-toggle" aria-hidden="true"></span>
        </summary>
        <div class="settings-section-body">
          <form id="department-settings-form" class="settings-form">
            <div class="department-settings-fields">
              <div class="department-field-list" data-department-fields>
                ${departments.map((department) => renderDepartmentField(department)).join('')}
              </div>
              <button class="button secondary" type="button" data-action="add-department" ${departments.length >= 50 ? 'disabled' : ''}>＋ Agregar departamento</button>
            </div>
            <p class="muted">Agrega un departamento por campo. Puedes configurar hasta 50, de máximo 80 caracteres cada uno. Los cambios no alteran las asignaciones actuales.</p>
            <div class="settings-actions">
              <button class="button primary" type="submit">Guardar departamentos</button>
            </div>
          </form>
        </div>
      </details>
      <details class="settings-section" data-settings-section="classification" ${classificationExpanded ? 'open' : ''}>
        <summary class="settings-section-summary">
          <span><strong>Clasificación de tickets</strong><small>Organiza las opciones del formulario. Abre una categoría para editar sus tipos y fallas.</small></span>
          <span class="settings-count">${categories.length} categorías</span>
          <span class="category-toggle" aria-hidden="true"></span>
        </summary>
        <div class="settings-section-body">
          <form id="ticket-settings-form" class="settings-form">
            <div class="ticket-category-editor">
              ${categories.map((category, categoryIndex) => `
                <details class="ticket-category-card" data-category-index="${categoryIndex}" ${expandedCategoryIndex === categoryIndex ? 'open' : ''}>
                  <summary class="ticket-category-summary" data-ticket-category-summary>
                    <span><strong data-ticket-category-title>${escapeHtml(category.name || 'Nueva categoría')}</strong><small>${category.types.length} ${category.types.length === 1 ? 'tipo' : 'tipos'}</small></span>
                    <span class="category-toggle" aria-hidden="true"></span>
                  </summary>
                  <div class="ticket-category-body">
                    <div class="ticket-category-heading">
                      <label>Categoría<input name="category-${categoryIndex}-name" data-ticket-category-name="${categoryIndex}" maxlength="80" required value="${escapeHtml(category.name)}" placeholder="Ej. Periféricos"></label>
                      <button class="button secondary compact-button" type="button" data-action="remove-ticket-category" data-category-index="${categoryIndex}">Quitar categoría</button>
                    </div>
                    <div class="ticket-type-list">${category.types.map((type, typeIndex) => renderType(
                      categoryIndex,
                      typeIndex,
                      category.name,
                      type,
                      routing,
                      supportUsers,
                    )).join('')}</div>
                    <button class="button secondary compact-button" type="button" data-action="add-ticket-type" data-category-index="${categoryIndex}">＋ Agregar tipo</button>
                  </div>
                </details>`).join('')}
            </div>
            <div class="settings-actions">
              <button class="button secondary" type="button" data-action="add-ticket-category">＋ Agregar categoría</button>
              <button class="button primary" type="submit">Guardar configuración</button>
            </div>
          </form>
        </div>
      </details>
      <details class="settings-section ticket-flow-section" data-settings-section="flow" ${flowExpanded ? 'open' : ''}>
        <summary class="settings-section-summary">
          <span><strong>Flujo de tickets</strong><small>Define los equipos y responsables que reciben tickets según su categoría, tipo y falla.</small></span>
          <span class="category-toggle" aria-hidden="true"></span>
        </summary>
        <div class="settings-section-body">
          <form id="ticket-teams-form" class="settings-form">
            <div class="ticket-flow-heading"><div><h3>Equipos</h3><p class="muted">Cada equipo puede incluir varios agentes o administradores.</p></div></div>
            <div class="ticket-team-list">
              ${teams.map((team) => renderTeamEditor(team, users)).join('')}
            </div>
            <div class="settings-actions">
              <button class="button secondary" type="button" data-action="add-ticket-team">＋ Agregar equipo</button>
              <button class="button primary" type="submit">Guardar equipos</button>
            </div>
          </form>
          <form id="ticket-routing-form" class="settings-form">
            <div class="ticket-flow-heading"><div><h3>Equipos responsables por falla</h3><p class="muted">El equipo seleccionado recibe el ticket cuando no se asigna una persona en la clasificación. Mantén Ctrl/Cmd para elegir varios equipos.</p></div></div>
            ${categories.map((category, categoryIndex) => `
              <details class="ticket-route-category">
                <summary class="ticket-category-summary">
                  <span><strong>${escapeHtml(category.name)}</strong><small>${category.types.reduce((count, type) => count + type.issues.length, 0)} reglas posibles</small></span>
                  <span class="category-toggle" aria-hidden="true"></span>
                </summary>
                <div class="ticket-route-list">
                  ${category.types.map((type, typeIndex) => `
                    <div class="ticket-route-type">
                      <h4>${escapeHtml(type.name)}</h4>
                      ${type.issues.map((issue, issueIndex) => {
                        const rule = routing[category.name]?.[type.name]?.[issue];
                        const key = `${categoryIndex}-${typeIndex}-${issueIndex}`;
                        return `
                          <article class="ticket-route-row">
                            <strong>${escapeHtml(issue)}</strong>
                            <div class="ticket-route-targets">
                              <label>Equipos de respaldo
                                <select name="route-teams-${key}" multiple size="${Math.min(Math.max(teams.length, 2), 5)}" aria-label="Equipos para ${escapeHtml(category.name)} / ${escapeHtml(type.name)} / ${escapeHtml(issue)}">
                                  ${teams.map((team) => `<option value="${escapeHtml(team.id)}" ${rule?.teamIds.includes(team.id) ? 'selected' : ''}>${escapeHtml(team.name)}</option>`).join('')}
                                </select>
                              </label>
                            </div>
                          </article>`;
                      }).join('')}
                    </div>`).join('')}
                </div>
              </details>`).join('')}
            <div class="settings-actions">
              <button class="button primary" type="submit">Guardar flujo</button>
            </div>
          </form>
        </div>
      </details>
      <details class="settings-section" data-settings-section="notifications">
        <summary class="settings-section-summary">
          <span><strong>Notificaciones</strong><small>Configura los eventos y canales para cada rol de la empresa.</small></span>
          <span class="settings-count">3 roles · ${additionalRecipients.userIds.length + additionalRecipients.emails.length} adicionales</span>
          <span class="category-toggle" aria-hidden="true"></span>
        </summary>
        <div class="settings-section-body">
          <form id="notification-settings-form" class="settings-form">
            <div class="notification-role-grid">
              ${roleOptions.map(([role, label, description]) => {
                const preference = notificationSettings.roles[role];
                return `
                  <fieldset class="notification-role-options">
                    <legend>${label}</legend>
                    <small class="muted">${description}</small>
                    <strong>Eventos</strong>
                    <div class="notification-role-events">
                      ${eventOptions.map(([key, eventLabel]) => `
                        <label class="notification-option"><input type="checkbox" name="role-${role}-event-${key}" ${preference.events[key] ? 'checked' : ''}><span>${eventLabel}</span></label>
                      `).join('')}
                    </div>
                    <strong>Canales</strong>
                    <div class="notification-role-channels">
                      ${channelOptions.map(([key, channelLabel]) => `
                        <label class="notification-option"><input type="checkbox" name="role-${role}-channel-${key}" ${preference.channels[key] ? 'checked' : ''}><span>${channelLabel}</span></label>
                      `).join('')}
                    </div>
                  </fieldset>`;
              }).join('')}
            </div>
            <small class="muted">Los usuarios reciben avisos solo sobre sus propias solicitudes. El inicio de sesión sigue en Firebase Auth; las invitaciones y los avisos por correo se envían mediante Resend desde el servidor.</small>
            <details class="notification-extra-settings">
              <summary>Destinatarios adicionales individuales</summary>
              <fieldset class="notification-options">
                <legend>Eventos para los destinatarios adicionales</legend>
                ${eventOptions.map(([key, label]) => `
                  <label class="notification-option"><input type="checkbox" name="extra-event-${key}" ${additionalRecipients.events[key] ? 'checked' : ''}><span>${label}</span></label>
                `).join('')}
              </fieldset>
              <fieldset class="notification-options">
                <legend>Canales para los destinatarios adicionales</legend>
                ${channelOptions.map(([key, label]) => `
                  <label class="notification-option"><input type="checkbox" name="extra-channel-${key}" ${additionalRecipients.channels[key] ? 'checked' : ''}><span>${label}</span></label>
                `).join('')}
              </fieldset>
              <label>Usuarios individuales de esta empresa
                <select name="notificationUserIds" multiple size="${Math.min(Math.max(activeUsers.length, 2), 6)}" aria-label="Usuarios individuales adicionales">
                ${activeUsers.map((user) => `<option value="${escapeHtml(user.uid)}" ${additionalRecipients.userIds.includes(user.uid) ? 'selected' : ''}>${escapeHtml(user.name)} · ${escapeHtml(user.email)}</option>`).join('')}
              </select>
              </label>
              <label>Correos adicionales<textarea name="notificationEmails" rows="4" maxlength="7000" placeholder="persona@empresa.com&#10;Separa varios correos con comas o saltos de línea.">${escapeHtml(additionalRecipients.emails.join('\n'))}</textarea></label>
              <small class="muted">Los destinatarios individuales son adicionales a la selección por rol. Se permiten hasta 100 usuarios y 25 correos.</small>
            </details>
            <div class="settings-actions"><button class="button primary" type="submit">Guardar notificaciones</button></div>
          </form>
        </div>
      </details>
    </section>`;
}

export function renderTeamEditor(team: TicketTeam, users: UserProfile[]) {
  const supportUsers = users.filter(isSupportUser);
  return `
    <article class="ticket-team-editor" data-ticket-team-editor data-team-id="${escapeHtml(team.id)}">
      <label>Nombre del equipo<input data-ticket-team-name maxlength="80" required value="${escapeHtml(team.name)}" placeholder="Ej. Soporte TI"></label>
      <label>Miembros<select data-ticket-team-members multiple size="${Math.min(Math.max(supportUsers.length, 2), 5)}" aria-label="Miembros de ${escapeHtml(team.name || 'nuevo equipo')}">
        ${supportUsers.map((user) => `<option value="${escapeHtml(user.uid)}" ${team.memberIds.includes(user.uid) ? 'selected' : ''}>${escapeHtml(user.name)}</option>`).join('')}
      </select></label>
      <button class="button secondary compact-button" type="button" data-action="remove-ticket-team">Quitar equipo</button>
    </article>`;
}
