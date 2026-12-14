import { escapeHtml } from './escape-html';

type ChangeType = 'feat' | 'fix';

interface Improvement {
  hash: string;
  dateTime: string;
  type: ChangeType;
  title: string;
  detail: string;
  area: string;
}

const repositoryUrl = 'https://github.com/Thekila1884/Cenit/commit/';

const improvements: Improvement[] = [
  { hash: 'b221897', dateTime: '2026-12-14T17:50:24-05:00', type: 'feat', title: 'Portal de pagos con conexión a FacturaPro', detail: 'Los clientes registran sus pagos mensuales en Cenit y, con la conexión configurada, se reportan al centro de cobros de FacturaPro. Incluye vínculo de empresa y validación del token.', area: 'Pagos / Integración' },
  { hash: '7d04539', dateTime: '2026-12-13T23:05:33-05:00', type: 'feat', title: 'Acceso más amigable', detail: 'El inicio de sesión recuerda el último ID de empresa y correo usados, y permite mostrar u ocultar la contraseña antes de entrar.', area: 'Autenticación / Experiencia' },
  { hash: '3ad3c95', dateTime: '2026-12-13T22:38:43-05:00', type: 'fix', title: 'Centro de pagos consolidado en FacturaPro', detail: 'El portal de pagos y el panel de pagos de clientes se trasladaron a FacturaPro para gestionar todos los cobros de los servicios en un solo sistema.', area: 'Pagos / Arquitectura' },
  { hash: 'b79bd6e', dateTime: '2026-12-05T22:41:58-05:00', type: 'feat', title: 'Tema claro y oscuro', detail: 'El sistema permite alternar entre tema claro y oscuro y conserva la preferencia del usuario.', area: 'Interfaz / Tema' },
  { hash: '174a06e', dateTime: '2026-12-05T22:30:43-05:00', type: 'fix', title: 'Acceso a adjuntos y límites de reportes', detail: 'Se corrigió el acceso a los adjuntos de los reportes de error y se reforzó el límite de solicitudes.', area: 'Reportes de error / Seguridad' },
  { hash: '33768be', dateTime: '2026-12-05T22:24:08-05:00', type: 'fix', title: 'Contraste del selector de responsables', detail: 'Se mejoró la legibilidad del selector de responsables en la gestión de tickets.', area: 'Tickets / Interfaz' },
  { hash: 'f4d78b1', dateTime: '2026-12-05T22:22:56-05:00', type: 'fix', title: 'Acción de cancelar ticket más visible', detail: 'La acción de cancelación se movió junto al título del ticket para encontrarla más rápido.', area: 'Tickets / Usabilidad' },
  { hash: '5ef0103', dateTime: '2026-12-05T22:18:51-05:00', type: 'feat', title: 'Números públicos de ticket y asignación restringida', detail: 'Los tickets usan números públicos por empresa y la asignación queda limitada a los usuarios y equipos configurados.', area: 'Tickets / Seguridad' },
];

let search = '';
let filter: 'all' | ChangeType = 'all';

const formatCommitDateTime = (dateTime: string) => `${dateTime.slice(0, 10)} ${dateTime.slice(11, 19)} (UTC${dateTime.slice(19)})`;

function visibleImprovements() {
  const term = search.trim().toLowerCase();
  return improvements.filter((item) => {
    const matchesType = filter === 'all' || item.type === filter;
    const matchesSearch = !term || `${item.hash} ${item.title} ${item.detail} ${item.area}`.toLowerCase().includes(term);
    return matchesType && matchesSearch;
  });
}

function renderContent() {
  const visible = visibleImprovements();
  return `
    <header class="payments-heading">
      <div>
        <p class="eyebrow">REGISTRO DE CAMBIOS</p>
        <h1>Mejoras</h1>
        <p class="muted">Actualizaciones del sistema, detalle técnico y estado de publicación de cada commit.</p>
      </div>
      <div class="payments-actions"><span class="payments-badge green">● main = origin/main</span></div>
    </header>

    <div class="payments-kpis">
      <div class="payments-kpi"><span>Commits registrados</span><strong>${improvements.length}</strong><small>en este registro</small></div>
      <div class="payments-kpi"><span>Funciones</span><strong>${improvements.filter((item) => item.type === 'feat').length}</strong><small>incorporadas</small></div>
      <div class="payments-kpi"><span>Correcciones</span><strong>${improvements.filter((item) => item.type === 'fix').length}</strong><small>aplicadas</small></div>
      <div class="payments-kpi"><span>Última actualización</span><strong class="improvement-date">${formatCommitDateTime(improvements[0].dateTime)}</strong><small>${improvements[0].hash}</small></div>
    </div>

    <div class="payments-admin-toolbar">
      <input class="admin-input" type="search" placeholder="Buscar commit, módulo o detalle" value="${escapeHtml(search)}" data-improvements-search>
      <div class="payments-admin-tabs" role="tablist">
        ${([['all', 'Todos'], ['feat', 'Funciones'], ['fix', 'Correcciones']] as [typeof filter, string][]).map(([value, label]) => `<button type="button" class="${filter === value ? 'selected' : ''}" data-improvements-filter="${value}" role="tab" aria-selected="${filter === value}">${label}</button>`).join('')}
      </div>
      <button class="button secondary small" type="button" data-improvements-action="csv">Exportar CSV</button>
    </div>

    <section class="payments-card">
      <div class="payments-table-wrap"><table class="payments-table admin-table">
        <thead><tr><th>Commit / fecha</th><th>Actualización detallada</th><th>Push</th><th></th></tr></thead>
        <tbody>${visible.length === 0
          ? '<tr><td colspan="4" class="payments-empty-cell">No hay actualizaciones que coincidan con la búsqueda.</td></tr>'
          : visible.map((item) => `
            <tr>
              <td>
                <a class="improvement-commit" href="${repositoryUrl}${item.hash}" target="_blank" rel="noreferrer">${escapeHtml(item.hash)}</a>
                <div class="improvement-date">${formatCommitDateTime(item.dateTime)}</div>
              </td>
              <td class="improvement-detail">
                <div class="improvement-title">
                  <span class="payments-badge ${item.type === 'feat' ? 'green' : 'amber'}">${item.type}</span>
                  <strong>${escapeHtml(item.title)}</strong>
                </div>
                <p>${escapeHtml(item.detail)}</p>
                <small>Área: ${escapeHtml(item.area)}</small>
              </td>
              <td><span class="payments-badge green">Publicado</span><div class="improvement-date">origin/main</div></td>
              <td><a class="improvement-link" href="${repositoryUrl}${item.hash}" target="_blank" rel="noreferrer" title="Ver commit en GitHub">↗</a></td>
            </tr>`).join('')}
        </tbody>
      </table></div>
    </section>`;
}

function downloadCsv() {
  const rows = visibleImprovements().map((item) => [
    item.hash,
    formatCommitDateTime(item.dateTime),
    item.type === 'feat' ? 'Función' : 'Corrección',
    item.title,
    item.detail,
    item.area,
    `${repositoryUrl}${item.hash}`,
  ]);
  const csv = [['Commit', 'Fecha y hora', 'Tipo', 'Título', 'Detalle', 'Área', 'Fuente'], ...rows]
    .map((row) => row.map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    .join('\n');
  try {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([`\ufeff${csv}`], { type: 'text/csv' }));
    link.download = `mejoras-cenit-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
  } catch {
    // Descarga no disponible.
  }
}

export function renderImprovementsView() {
  return `<div class="payments-portal" data-improvements-root>${renderContent()}</div>`;
}

export function mountImprovementsView() {
  const root = document.querySelector<HTMLElement>('[data-improvements-root]');
  if (!root || root.dataset.bound === 'true') return;
  root.dataset.bound = 'true';

  root.addEventListener('input', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement) || !target.matches('[data-improvements-search]')) return;
    search = target.value;
    root.innerHTML = renderContent();
    const input = root.querySelector<HTMLInputElement>('[data-improvements-search]');
    input?.focus();
    input?.setSelectionRange(search.length, search.length);
  });

  root.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const filterButton = target.closest<HTMLElement>('[data-improvements-filter]');
    if (filterButton?.dataset.improvementsFilter) {
      filter = filterButton.dataset.improvementsFilter as typeof filter;
      root.innerHTML = renderContent();
      return;
    }
    if (target.closest('[data-improvements-action="csv"]')) downloadCsv();
  });
}
