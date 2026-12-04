import { escapeHtml } from './escape-html';
import type { Role, UserProfile } from '../types';

export interface UserListFilters {
  search: string;
  status: 'all' | 'active' | 'inactive' | 'deleted';
  role: Role | '';
  department: string;
}

export function filterUsers(users: UserProfile[], filters: UserListFilters) {
  const search = filters.search.trim().toLocaleLowerCase('es');
  return users.filter((user) => {
    if (filters.status === 'active' && !user.active) return false;
    if (filters.status === 'deleted' && !user.deletedAt) return false;
    if (filters.status === 'inactive' && (user.active || user.deletedAt)) return false;
    if (filters.role && user.role !== filters.role) return false;
    if (filters.department && user.department !== filters.department) return false;
    if (search && ![user.name, user.email, user.companyId, user.department]
      .some((value) => value.toLocaleLowerCase('es').includes(search))) return false;
    return true;
  });
}

function dateValue(value: UserProfile['createdAt']): string {
  if (!value) return '';
  const date = typeof value === 'string' ? new Date(value) : value.toDate();
  return Number.isNaN(date.getTime()) ? '' : date.toISOString();
}

function csvCell(value: string) {
  const safeValue = /^[\s]*[=+\-@]/.test(value) ? `'${value}` : value;
  return `"${safeValue.replace(/"/g, '""')}"`;
}

export function buildUsersHistoryCsv(users: UserProfile[], roleName: (role: Role) => string) {
  const rows = [
    ['Nombre', 'Correo', 'Empresa', 'Departamento', 'Rol', 'Estado', 'Creado', 'Última conexión', 'Última desactivación', 'Desactivado por', 'Última reactivación'],
    ...users.map((user) => [
      user.name,
      user.email,
      user.companyId,
      user.department || '',
      roleName(user.role),
      user.active ? 'Activo' : user.deletedAt ? 'Eliminado' : 'Inactivo',
      dateValue(user.createdAt),
      user.lastSignInAt ? dateValue(user.lastSignInAt) : '',
      dateValue(user.lastDeactivatedAt ?? user.deletedAt),
      user.lastDeactivatedBy ?? user.deletedBy ?? '',
      dateValue(user.lastReactivatedAt),
    ]),
  ];
  return `\ufeff${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}`;
}

export function renderUsersTable(
  users: UserProfile[],
  roleName: (role: Role) => string,
  currentUserId: string,
  canManageUsers: boolean,
  filters: UserListFilters,
) {
  const departments = [...new Set(users.map((user) => user.department).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, 'es'));
  const visibleUsers = filterUsers(users, filters);
  const rows = visibleUsers.map((user) => {
    const lastSignInAt = user.lastSignInAt ? new Date(user.lastSignInAt) : null;
    const lastSignInLabel = lastSignInAt && !Number.isNaN(lastSignInAt.getTime())
      ? lastSignInAt.toLocaleString('es', { dateStyle: 'medium', timeStyle: 'short' })
      : 'Sin registros';
    const status = user.active ? 'Activo' : user.deletedAt ? 'Eliminado' : 'Inactivo';
    const action = !canManageUsers || user.uid === currentUserId
      ? '—'
      : user.active
        ? `<button class="button secondary compact-button user-delete-button" type="button" data-action="delete-user" data-id="${escapeHtml(user.uid)}" data-name="${escapeHtml(user.name)}">Eliminar</button>`
        : `<button class="button secondary compact-button" type="button" data-action="reactivate-user" data-id="${escapeHtml(user.uid)}" data-name="${escapeHtml(user.name)}">Reactivar</button>`;
    return `<tr><td><strong>${escapeHtml(user.name)}</strong></td><td>${escapeHtml(user.email)}</td><td>${escapeHtml(user.companyId)}</td><td>${user.department ? escapeHtml(user.department) : '<span class="muted">Sin asignar</span>'}${canManageUsers && user.active ? ` <button class="button secondary compact-button" type="button" data-action="edit-user-department" data-id="${escapeHtml(user.uid)}" aria-label="Editar departamento de ${escapeHtml(user.name)}">Editar</button>` : ''}</td><td>${escapeHtml(roleName(user.role))}</td><td><span class="badge ${user.active ? 'status-resuelto' : 'priority-alta'}">${status}</span></td><td>${escapeHtml(lastSignInLabel)}</td><td>${action}</td></tr>`;
  }).join('');

  return `<div class="toolbar users-toolbar">
    <label class="search"><span>⌕</span><input id="users-search" type="search" placeholder="Buscar nombre, correo o departamento" aria-label="Buscar usuarios" value="${escapeHtml(filters.search)}"></label>
    <select id="users-status-filter" aria-label="Filtrar usuarios por estado">
      <option value="all" ${filters.status === 'all' ? 'selected' : ''}>Todos los estados</option>
      <option value="active" ${filters.status === 'active' ? 'selected' : ''}>Activos</option>
      <option value="inactive" ${filters.status === 'inactive' ? 'selected' : ''}>Inactivos</option>
      <option value="deleted" ${filters.status === 'deleted' ? 'selected' : ''}>Eliminados</option>
    </select>
    <select id="users-role-filter" aria-label="Filtrar usuarios por rol">
      <option value="" ${!filters.role ? 'selected' : ''}>Todos los roles</option>
      <option value="admin" ${filters.role === 'admin' ? 'selected' : ''}>Administradores</option>
      <option value="agent" ${filters.role === 'agent' ? 'selected' : ''}>Agentes</option>
      <option value="user" ${filters.role === 'user' ? 'selected' : ''}>Solicitantes</option>
    </select>
    <select id="users-department-filter" aria-label="Filtrar usuarios por departamento">
      <option value="" ${!filters.department ? 'selected' : ''}>Todos los departamentos</option>
      ${departments.map((department) => `<option value="${escapeHtml(department)}" ${filters.department === department ? 'selected' : ''}>${escapeHtml(department)}</option>`).join('')}
    </select>
    <span class="result-count">${visibleUsers.length} de ${users.length} usuarios</span>
    ${canManageUsers ? '<button class="button secondary" type="button" data-action="export-users-history">Descargar histórico</button>' : ''}
  </div>
  ${visibleUsers.length
    ? `<div class="table-wrap users-table-wrap"><table><thead><tr><th>Nombre</th><th>Correo</th><th>Empresa</th><th>Departamento</th><th>Rol</th><th>Estado</th><th>Última conexión</th><th>Acciones</th></tr></thead><tbody>${rows}</tbody></table></div>`
    : '<div class="empty-state"><h2>Sin usuarios para mostrar</h2><p>Ajusta los filtros o invita a una persona.</p></div>'}`;
}

export function renderUserDepartmentDialog(user: UserProfile, departments: string[]) {
  const isLegacyDepartment = Boolean(user.department) && !departments.includes(user.department);
  return `
    <form id="user-department-form" class="dialog-content" data-id="${escapeHtml(user.uid)}">
      <div class="dialog-heading"><div><p class="eyebrow">DATOS DEL USUARIO</p><h2>Editar departamento</h2></div><button class="icon-button" type="button" data-action="close-modal" aria-label="Cerrar">×</button></div>
      <p class="muted">${escapeHtml(user.name)} · ${escapeHtml(user.email)}</p>
      <label>Departamento<select name="department">
        <option value="" ${!user.department ? 'selected' : ''}>Sin asignar</option>
        ${isLegacyDepartment ? `<option value="${escapeHtml(user.department)}" selected>${escapeHtml(user.department)} · actual, no configurado</option>` : ''}
        ${departments.map((department) => `<option value="${escapeHtml(department)}" ${user.department === department ? 'selected' : ''}>${escapeHtml(department)}</option>`).join('')}
      </select></label>
      ${isLegacyDepartment ? '<p class="muted">Este departamento ya asignado no está en el catálogo. Agrégalo en Configuración para asignarlo a otras personas.</p>' : ''}
      <div class="dialog-actions"><button class="button secondary" type="button" data-action="close-modal">Cancelar</button><button class="button primary" type="submit">Guardar</button></div>
    </form>`;
}

export function renderInviteDialog(companyName: string, companyId: string, departments: string[]) {
  return `
    <form id="invite-form" class="dialog-content">
      <div class="dialog-heading"><div><p class="eyebrow">ACCESO AL EQUIPO</p><h2>Invitar usuario</h2></div><button class="icon-button" type="button" data-action="close-modal" aria-label="Cerrar">×</button></div>
      <p class="muted">Se creará la cuenta y enviaremos a la persona un correo con un enlace seguro para configurar su contraseña.</p>
      <p class="notice">Empresa: <strong>${escapeHtml(companyName)}</strong> · Código ${escapeHtml(companyId)}</p>
      <label>Nombre completo<input name="name" maxlength="120" required></label>
      <label>Correo electrónico<input name="email" type="email" maxlength="254" required></label>
      <label>Departamento<select name="department">
        <option value="">Sin asignar</option>
        ${departments.map((department) => `<option value="${escapeHtml(department)}">${escapeHtml(department)}</option>`).join('')}
      </select></label>
      ${departments.length ? '' : '<p class="muted">Aún no hay departamentos configurados. Puedes invitar sin asignar uno.</p>'}
      <label>Rol<select name="role"><option value="user">Solicitante</option><option value="agent">Agente</option><option value="admin">Administrador</option></select></label>
      <div class="dialog-actions"><button class="button secondary" type="button" data-action="close-modal">Cancelar</button><button class="button primary" type="submit">Crear invitación</button></div>
    </form>`;
}

export function renderInviteConfirmation(email: string) {
  return `
    <div class="dialog-content"><div class="dialog-heading"><div><p class="eyebrow">INVITACIÓN ENVIADA</p><h2>Correo enviado</h2></div><button class="icon-button" type="button" data-action="close-modal" aria-label="Cerrar">×</button></div>
      <p>Enviamos a <strong>${escapeHtml(email)}</strong> un enlace para configurar su contraseña e iniciar sesión en Cenit.</p>
      <div class="dialog-actions"><button class="button primary" type="button" data-action="close-modal">Listo</button></div>
    </div>`;
}
