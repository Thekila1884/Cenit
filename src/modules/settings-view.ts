import { escapeHtml } from './escape-html';
import { isSupportUser } from './ticket-flow';
import type {
  TicketCategoryOption,
  TicketRoutingMap,
  TicketTeam,
  UserProfile,
} from '../types';

function renderType(categoryIndex: number, typeIndex: number, type: TicketCategoryOption['types'][number]) {
  return `
    <article class="ticket-type-editor">
      <label>Tipo<input name="category-${categoryIndex}-type-${typeIndex}-name" data-ticket-type-name="${categoryIndex}:${typeIndex}" maxlength="80" required value="${escapeHtml(type.name)}" placeholder="Ej. Mouse"></label>
      <label>Fallas disponibles<textarea name="category-${categoryIndex}-type-${typeIndex}-issues" data-ticket-issues="${categoryIndex}:${typeIndex}" rows="3" required placeholder="Una opción por línea">${escapeHtml(type.issues.join('\n'))}</textarea></label>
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
) {
  const supportUsers = users.filter(isSupportUser);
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
            <label>Departamentos disponibles<textarea name="departments" rows="6" maxlength="4095" placeholder="Un departamento por línea">${escapeHtml(departments.join('\n'))}</textarea></label>
            <p class="muted">Escribe un nombre por línea. Puedes configurar hasta 50 departamentos, de máximo 80 caracteres cada uno. Los cambios no alteran las asignaciones actuales.</p>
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
                    <div class="ticket-type-list">${category.types.map((type, typeIndex) => renderType(categoryIndex, typeIndex, type)).join('')}</div>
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
            <div class="ticket-flow-heading"><div><h3>Asignación por clasificación</h3><p class="muted">Puedes elegir varios equipos y personas para cada falla. Mantén Ctrl/Cmd al seleccionar varias opciones.</p></div></div>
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
                              <label>Equipos
                                <select name="route-teams-${key}" multiple size="${Math.min(Math.max(teams.length, 2), 5)}" aria-label="Equipos para ${escapeHtml(category.name)} / ${escapeHtml(type.name)} / ${escapeHtml(issue)}">
                                  ${teams.map((team) => `<option value="${escapeHtml(team.id)}" ${rule?.teamIds.includes(team.id) ? 'selected' : ''}>${escapeHtml(team.name)}</option>`).join('')}
                                </select>
                              </label>
                              <label>Personas
                                <select name="route-users-${key}" multiple size="${Math.min(Math.max(supportUsers.length, 2), 5)}" aria-label="Personas para ${escapeHtml(category.name)} / ${escapeHtml(type.name)} / ${escapeHtml(issue)}">
                                  ${supportUsers.map((user) => `<option value="${escapeHtml(user.uid)}" ${rule?.userIds.includes(user.uid) ? 'selected' : ''}>${escapeHtml(user.name)}</option>`).join('')}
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
