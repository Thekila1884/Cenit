import { escapeHtml } from './escape-html';
import type { CompanySummary } from '../types';

const statusLabels: Record<CompanySummary['status'], string> = {
  active: 'Activa',
  paused: 'Suscripción pausada',
  deleted: 'Eliminada',
};

export function renderCompanies(companies: CompanySummary[], error = '') {
  return `
    <div class="company-management">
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
