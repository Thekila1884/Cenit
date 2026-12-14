import { escapeHtml } from './escape-html';
import type { CompanySummary } from '../types';
import { TICKET_ATTACHMENT_ACCEPT } from './ticket-attachments';

const statusLabels: Record<CompanySummary['status'], string> = {
  active: 'Activa',
  paused: 'Suscripción pausada',
  deleted: 'Eliminada',
};

export function renderCompanies(companies: CompanySummary[], error = '', platformEmail = '') {
  const activeCompanies = companies.filter((company) => company.status === 'active');
  const notificationTypes = [
    ['newTicket', 'Nueva solicitud'],
    ['newComment', 'Nuevo comentario'],
    ['assignment', 'Cambio de asignación'],
    ['statusChange', 'Cambio de estado'],
    ['errorReport', 'Reporte de error'],
  ];
  return `
    <div class="company-management">
      <section class="company-notification-test-card">
        <div class="company-notification-test-heading">
          <div>
            <p class="eyebrow">HERRAMIENTA DE SOPORTE</p>
            <h2>Prueba de notificaciones</h2>
            <p>Envía un ejemplo del evento seleccionado para revisar el diseño del correo y sus adjuntos.</p>
          </div>
          <span class="company-test-badge">Solo prueba</span>
        </div>
        <p class="company-test-recipient">Destinatario único: <strong>${escapeHtml(platformEmail || 'Correo de la cuenta de plataforma')}</strong></p>
        <form id="company-notification-test-form">
          <label>Empresa de ejemplo
            <select name="companyId" required ${activeCompanies.length ? '' : 'disabled'}>
              <option value="" selected disabled>Selecciona una empresa activa</option>
              ${activeCompanies.map((company) => `<option value="${escapeHtml(company.companyId)}">${escapeHtml(company.name)} · ${escapeHtml(company.companyId)}</option>`).join('')}
            </select>
          </label>
          <label>Tipo de notificación
            <select name="eventType" required>
              ${notificationTypes.map(([value, label]) => `<option value="${value}">${label}</option>`).join('')}
            </select>
          </label>
          <label>Adjuntar documentos o imágenes
            <input id="company-notification-test-files" name="attachments" type="file" accept="${TICKET_ATTACHMENT_ACCEPT}" multiple ${activeCompanies.length ? '' : 'disabled'}>
          </label>
          <div class="company-test-files" data-company-test-files aria-live="polite"></div>
          <p class="company-test-note">La prueba se enviará solo por Resend a tu correo. No notificará a usuarios ni guardará los archivos en la empresa. Máximo 5 archivos y 2 MiB en total.</p>
          <button class="button primary" type="submit" ${activeCompanies.length && platformEmail ? '' : 'disabled'}>Enviar correo de prueba</button>
        </form>
      </section>
      <section class="company-create-card">
        <div>
          <p class="eyebrow">NUEVO CLIENTE</p>
          <h2>Crear empresa</h2>
          <p>Se generará un ID de empresa y se enviará una invitación de administrador inicial.</p>
        </div>
        <form id="company-create-form">
          <label>Nombre de la empresa<input name="name" maxlength="120" required></label>
          <label>Nombre del administrador<input name="adminName" maxlength="120" required></label>
          <label>Correo del administrador<input name="adminEmail" type="email" maxlength="254" required></label>
          <button class="button primary" type="submit">Crear empresa e invitar</button>
        </form>
      </section>
      ${error ? `<div class="notice error" role="alert">${escapeHtml(error)}</div>` : ''}
      <section class="company-list-card">
        <div class="company-list-heading"><div><h2>Empresas</h2><p>Administra suscripciones y acceso.</p></div><button class="button secondary" type="button" data-action="reload-companies">Actualizar</button></div>
        ${companies.length ? `
          <div class="company-table-wrap"><table class="company-table">
            <thead><tr><th>Empresa</th><th>ID</th><th>Estado</th><th>Creada</th><th>Acciones</th></tr></thead>
            <tbody>${companies.map((company) => `
              <tr>
                <td><strong>${escapeHtml(company.name)}</strong></td>
                <td>${escapeHtml(company.companyId)}</td>
                <td><span class="badge company-status-${company.status}">${statusLabels[company.status]}</span></td>
                <td>${company.createdAt ? escapeHtml(new Date(company.createdAt).toLocaleDateString('es')) : '—'}</td>
                <td class="company-actions">
                  <button class="button secondary" type="button" data-action="view-company-panel" data-id="${escapeHtml(company.companyId)}">Ver panel</button>
                  <button class="button secondary" type="button" data-action="payment-token" data-id="${escapeHtml(company.companyId)}">Token de pagos</button>
                  ${company.status !== 'deleted'
                    ? company.status === 'active'
                      ? `<button class="button secondary" type="button" data-action="company-pause" data-id="${escapeHtml(company.companyId)}">Pausar</button>`
                      : `<button class="button secondary" type="button" data-action="company-resume" data-id="${escapeHtml(company.companyId)}">Reactivar</button>`
                    : ''}
                  ${company.status !== 'deleted'
                    ? `<button class="button company-delete" type="button" data-action="company-delete" data-id="${escapeHtml(company.companyId)}">Eliminar</button>`
                    : ''}
                </td>
              </tr>`).join('')}</tbody>
          </table></div>` : '<div class="empty-state"><h2>No hay empresas todavía</h2><p>Crea una empresa para comenzar.</p></div>'}
      </section>
    </div>`;
}
