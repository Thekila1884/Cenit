import { escapeHtml } from './escape-html';
import type { Role, UserProfile } from '../types';

export function renderUsersTable(
  users: UserProfile[],
  roleName: (role: Role) => string,
  currentUserId: string,
  canManageUsers: boolean,
) {
  if (!users.length) return '<div class="empty-state"><h2>Sin usuarios</h2><p>Invita al equipo para comenzar.</p></div>';
  return `<div class="table-wrap"><table><thead><tr><th>Nombre</th><th>Correo</th><th>Empresa</th><th>Departamento</th><th>Rol</th><th>Estado</th><th>Acciones</th></tr></thead><tbody>${users.map((user) => `
    <tr><td><strong>${escapeHtml(user.name)}</strong></td><td>${escapeHtml(user.email)}</td><td>${escapeHtml(user.companyId)}</td><td>${user.department ? escapeHtml(user.department) : '<span class="muted">Sin asignar</span>'}${canManageUsers && user.active ? ` <button class="button secondary compact-button" type="button" data-action="edit-user-department" data-id="${escapeHtml(user.uid)}" aria-label="Editar departamento de ${escapeHtml(user.name)}">Editar</button>` : ''}</td><td>${roleName(user.role)}</td><td><span class="badge ${user.active ? 'status-resuelto' : 'priority-alta'}">${user.active ? 'Activo' : user.deletedAt ? 'Eliminado' : 'Inactivo'}</span></td><td>${canManageUsers && user.active && user.uid !== currentUserId ? `<button class="button secondary compact-button user-delete-button" type="button" data-action="delete-user" data-id="${escapeHtml(user.uid)}" data-name="${escapeHtml(user.name)}">Eliminar</button>` : '—'}</td></tr>`).join('')}</tbody></table></div>`;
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
