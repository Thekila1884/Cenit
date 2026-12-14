import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from '../firebase';
import type { UserProfile } from '../types';
import { escapeHtml } from './escape-html';
import {
  PLAN_CATALOG,
  PLAN_IDS,
  formatDate,
  formatDateTime,
  formatMoney,
  paymentFromDoc,
  requestFromDoc,
  subscriptionFromDoc,
  type PaymentRecord,
  type PaymentRequest,
  type PlanId,
  type SubscriptionInfo,
} from './payments-shared';

type Tab = 'pagos' | 'solicitudes' | 'suscripciones';

let mountedProfile: UserProfile | null = null;
let reports: PaymentRecord[] = [];
let requests: PaymentRequest[] = [];
let subscriptions: SubscriptionInfo[] = [];
let unsubscribers: Unsubscribe[] = [];
let tab: Tab = 'pagos';
let search = '';
let statusFilter = 'Todos';
let loading = true;
let loadError = '';

const statusOptions = ['Todos', 'Pendiente', 'Aprobado', 'Rechazado'];

const badge = (label: string, tone: string) => `<span class="payments-badge ${tone}">${escapeHtml(label)}</span>`;

function paymentBadge(status: string) {
  return badge(status, status === 'Aprobado' ? 'green' : status === 'Rechazado' ? 'red' : 'amber');
}

function requestBadge(status: string) {
  return badge(status, status === 'Aprobada' ? 'green' : status === 'Rechazada' ? 'red' : status === 'En revisión' ? 'blue' : 'amber');
}

function companyName(companyId: string) {
  return reports.find((report) => report.companyId === companyId)?.companyName || companyId;
}

function filteredReports() {
  const term = search.trim().toLowerCase();
  return reports.filter((report) => {
    const matchesSearch = !term
      || report.companyName.toLowerCase().includes(term)
      || report.companyId.includes(term)
      || report.reference.toLowerCase().includes(term)
      || report.reportedByName.toLowerCase().includes(term);
    const matchesStatus = statusFilter === 'Todos' || report.status === statusFilter;
    return matchesSearch && matchesStatus;
  });
}

function currentMonthTotal() {
  const month = new Date().toISOString().slice(0, 7);
  return reports
    .filter((report) => report.status === 'Aprobado' && report.paidAt.startsWith(month))
    .reduce((sum, report) => sum + report.amount, 0);
}

function renderBody() {
  const body = document.querySelector<HTMLElement>('[data-platform-payments-body]');
  if (!body) return;
  const pending = reports.filter((report) => report.status === 'Pendiente').length;
  const openRequests = requests.filter((request) => request.status === 'Pendiente' || request.status === 'En revisión').length;
  const companies = new Set(reports.map((report) => report.companyId)).size;

  const kpis = `
    <div class="payments-kpis">
      <div class="payments-kpi"><span>Pagos pendientes</span><strong>${pending}</strong><small>por verificar</small></div>
      <div class="payments-kpi"><span>Aprobado este mes</span><strong>${formatMoney(currentMonthTotal())}</strong><small>suma de pagos aprobados</small></div>
      <div class="payments-kpi"><span>Clientes con pagos</span><strong>${companies}</strong><small>empresas reportando</small></div>
      <div class="payments-kpi"><span>Solicitudes abiertas</span><strong>${openRequests}</strong><small>pendientes o en revisión</small></div>
    </div>`;

  let content = '';
  if (tab === 'pagos') {
    const list = filteredReports();
    content = `
      <div class="payments-table-wrap"><table class="payments-table admin-table">
        <thead><tr><th>Empresa</th><th>Fecha pago</th><th>Monto</th><th>Método / referencia</th><th>Origen</th><th>Reportado</th><th>Estado</th><th>Acciones</th></tr></thead>
        <tbody>${list.length === 0
          ? '<tr><td colspan="8" class="payments-empty-cell">No hay pagos que coincidan con los filtros.</td></tr>'
          : list.map((report) => `
            <tr>
              <td><strong>${escapeHtml(report.companyName)}</strong><br><small class="muted">${escapeHtml(report.companyId)}</small></td>
              <td>${formatDate(report.paidAt)}</td>
              <td class="strong">${formatMoney(report.amount, report.currency)}</td>
              <td class="muted">${escapeHtml(report.method || '—')}${report.reference ? `<br><small>${escapeHtml(report.reference)}</small>` : ''}</td>
              <td class="muted">${escapeHtml(report.source || 'Cenit')}</td>
              <td class="muted">${escapeHtml(report.reportedByName || 'Sistema')}<br><small>${formatDateTime(report.createdAt)}</small></td>
              <td>${paymentBadge(report.status)}${report.reviewNote ? `<br><small class="muted">${escapeHtml(report.reviewNote)}</small>` : ''}</td>
              <td class="admin-actions">${report.status === 'Pendiente'
                ? `<button class="button primary small" type="button" data-admin-action="approve-payment" data-id="${report.id}">Aprobar</button>
                   <button class="button secondary small" type="button" data-admin-action="reject-payment" data-id="${report.id}">Rechazar</button>`
                : `<small class="muted">${report.reviewedByName ? `Revisado por ${escapeHtml(report.reviewedByName)}` : 'Revisado'}</small>`}</td>
            </tr>`).join('')}
        </tbody>
      </table></div>`;
  } else if (tab === 'solicitudes') {
    content = `
      <div class="payments-table-wrap"><table class="payments-table admin-table">
        <thead><tr><th>Empresa</th><th>Tipo</th><th>Asunto / detalle</th><th>Fecha</th><th>Estado</th><th>Acciones</th></tr></thead>
        <tbody>${requests.length === 0
          ? '<tr><td colspan="6" class="payments-empty-cell">No hay solicitudes de clientes.</td></tr>'
          : requests.map((request) => `
            <tr>
              <td><strong>${escapeHtml(request.companyName || request.companyId)}</strong><br><small class="muted">${escapeHtml(request.companyId)}</small></td>
              <td>${escapeHtml(request.type)}</td>
              <td><strong>${escapeHtml(request.subject)}</strong><br><small class="muted">${escapeHtml(request.message)}</small>${request.requestedDate ? `<br><small class="muted">Fecha solicitada: ${formatDate(request.requestedDate)}</small>` : ''}${request.responseNote ? `<br><small class="muted">Respuesta: ${escapeHtml(request.responseNote)}</small>` : ''}</td>
              <td class="muted">${formatDateTime(request.createdAt)}</td>
              <td>${requestBadge(request.status)}</td>
              <td class="admin-actions">${request.status === 'Aprobada' || request.status === 'Rechazada'
                ? '<small class="muted">Resuelta</small>'
                : `<button class="button secondary small" type="button" data-admin-action="review-request" data-id="${request.id}" data-status="En revisión">En revisión</button>
                   <button class="button primary small" type="button" data-admin-action="review-request" data-id="${request.id}" data-status="Aprobada">Aprobar</button>
                   <button class="button secondary small" type="button" data-admin-action="review-request" data-id="${request.id}" data-status="Rechazada">Rechazar</button>`}</td>
            </tr>`).join('')}
        </tbody>
      </table></div>`;
  } else {
    const companyIds = [...new Set([
      ...subscriptions.map((item) => item.companyId),
      ...reports.map((report) => report.companyId),
    ])].sort((a, b) => companyName(a).localeCompare(companyName(b), 'es'));
    content = `
      <div class="payments-table-wrap"><table class="payments-table admin-table">
        <thead><tr><th>Empresa</th><th>Plan</th><th>Próximo vencimiento</th><th>Actualizado</th><th></th></tr></thead>
        <tbody>${companyIds.length === 0
          ? '<tr><td colspan="5" class="payments-empty-cell">Aún no hay suscripciones registradas.</td></tr>'
          : companyIds.map((companyId) => {
            const item = subscriptions.find((subscription) => subscription.companyId === companyId);
            return `<tr data-subscription-row="${escapeHtml(companyId)}">
              <td><strong>${escapeHtml(companyName(companyId))}</strong><br><small class="muted">${escapeHtml(companyId)}</small></td>
              <td><select class="admin-select" data-sub-plan="${escapeHtml(companyId)}">${PLAN_IDS.map((id) => `<option value="${id}" ${(item?.planId ?? 'profesional') === id ? 'selected' : ''}>${PLAN_CATALOG[id].name} · ${formatMoney(PLAN_CATALOG[id].price)}/mes</option>`).join('')}</select></td>
              <td><input class="admin-input" type="date" data-sub-due="${escapeHtml(companyId)}" value="${escapeHtml(item?.dueDate ?? '')}"></td>
              <td class="muted">${item?.updatedAt ? formatDateTime(item.updatedAt) : '—'}</td>
              <td><button class="button primary small" type="button" data-admin-action="save-subscription" data-id="${escapeHtml(companyId)}">Guardar</button></td>
            </tr>`;
          }).join('')}
        </tbody>
      </table></div>`;
  }

  body.innerHTML = `${kpis}${content}`;
}

function renderShell(root: HTMLElement) {
  root.innerHTML = `
    <header class="payments-heading">
      <div>
        <p class="eyebrow">ADMINISTRACIÓN DE PLATAFORMA</p>
        <h1>Pagos de clientes</h1>
        <p class="muted">Todos los pagos reportados por tus clientes, en una sola vista y en tiempo real.</p>
      </div>
      <div class="payments-actions">
        <span class="payments-badge blue">● Tiempo real</span>
      </div>
    </header>
    ${loadError ? `<div class="notice error" role="alert">No se pudieron cargar los pagos: ${escapeHtml(loadError)}</div>` : ''}
    <div class="payments-admin-toolbar">
      <div class="payments-admin-tabs" role="tablist">
        ${([['pagos', 'Pagos'], ['solicitudes', 'Solicitudes'], ['suscripciones', 'Suscripciones']] as [Tab, string][]).map(([id, label]) => `<button type="button" class="${tab === id ? 'selected' : ''}" data-admin-tab="${id}" role="tab" aria-selected="${tab === id}">${label}</button>`).join('')}
      </div>
      <input class="admin-input" type="search" placeholder="Buscar empresa, referencia o usuario" value="${escapeHtml(search)}" data-admin-search>
      <select class="admin-select" data-admin-status>
        ${statusOptions.map((option) => `<option value="${option}" ${statusFilter === option ? 'selected' : ''}>${option === 'Todos' ? 'Todos los estados' : option}</option>`).join('')}
      </select>
    </div>
    ${loading ? '<p class="payments-empty">Cargando pagos de clientes…</p>' : '<div data-platform-payments-body></div>'}`;
  renderBody();
}

function bind(root: HTMLElement) {
  root.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const tabButton = target.closest<HTMLElement>('[data-admin-tab]');
    if (tabButton?.dataset.adminTab) {
      tab = tabButton.dataset.adminTab as Tab;
      renderShell(root);
      return;
    }
    const button = target.closest<HTMLElement>('[data-admin-action]');
    if (!button || !mountedProfile) return;
    const action = button.dataset.adminAction;
    const id = button.dataset.id;
    if (!id) return;
    if (action === 'approve-payment' || action === 'reject-payment') {
      const approved = action === 'approve-payment';
      let note = '';
      if (approved) {
        if (!window.confirm('¿Aprobar este pago? Se marcará como verificado.')) return;
      } else {
        const reason = window.prompt('Motivo del rechazo (visible para el cliente):', 'No se pudo verificar el pago.');
        if (reason === null) return;
        note = reason.trim();
      }
      void updateDoc(doc(db, 'paymentReports', id), {
        status: approved ? 'Aprobado' : 'Rechazado',
        reviewedAt: serverTimestamp(),
        reviewedByUid: mountedProfile.uid,
        reviewedByName: mountedProfile.name,
        reviewNote: note,
      });
    } else if (action === 'review-request') {
      const status = button.dataset.status;
      if (!['En revisión', 'Aprobada', 'Rechazada'].includes(status ?? '')) return;
      const note = window.prompt('Nota de respuesta para el cliente:', status === 'Aprobada' ? 'Solicitud aprobada.' : status === 'Rechazada' ? 'Solicitud rechazada.' : 'Tu solicitud está en revisión.');
      if (note === null) return;
      void updateDoc(doc(db, 'paymentRequests', id), {
        status,
        responseNote: note.trim(),
        respondedAt: serverTimestamp(),
        respondedByUid: mountedProfile.uid,
        respondedByName: mountedProfile.name,
      });
    } else if (action === 'save-subscription') {
      const planSelect = root.querySelector<HTMLSelectElement>(`[data-sub-plan="${CSS.escape(id)}"]`);
      const dueInput = root.querySelector<HTMLInputElement>(`[data-sub-due="${CSS.escape(id)}"]`);
      if (!planSelect || !dueInput?.value) {
        window.alert('Selecciona un plan y una fecha de vencimiento.');
        return;
      }
      void setDoc(doc(db, 'paymentSubscriptions', id), {
        companyId: id,
        planId: planSelect.value as PlanId,
        dueDate: dueInput.value,
        updatedAt: serverTimestamp(),
        updatedByUid: mountedProfile.uid,
        updatedByName: mountedProfile.name,
      });
    }
  });

  root.addEventListener('input', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement) || !target.matches('[data-admin-search]')) return;
    search = target.value;
    renderBody();
    const input = root.querySelector<HTMLInputElement>('[data-admin-search]');
    input?.focus();
    input?.setSelectionRange(search.length, search.length);
  });

  root.addEventListener('change', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLSelectElement) || !target.matches('[data-admin-status]')) return;
    statusFilter = target.value;
    renderBody();
  });
}

export function renderPlatformPaymentsView() {
  return '<div class="payments-portal" data-platform-payments-root><section class="payments-card"><p class="payments-empty">Cargando pagos de clientes…</p></section></div>';
}

export function mountPlatformPaymentsView(profile: UserProfile) {
  const root = document.querySelector<HTMLElement>('[data-platform-payments-root]');
  if (!root) return;
  mountedProfile = profile;
  unsubscribers.forEach((unsubscribe) => unsubscribe());
  unsubscribers = [];
  const stillMounted = () => root.isConnected;

  const handleError = (error: Error) => {
    if (!stillMounted()) return;
    loadError = error.message;
    loading = false;
    renderShell(root);
  };

  unsubscribers.push(onSnapshot(query(collection(db, 'paymentReports'), limit(500)), (snapshot) => {
    if (!stillMounted()) return;
    reports = snapshot.docs
      .map((item) => paymentFromDoc(item.id, item.data() as Record<string, unknown>))
      .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
    loading = false;
    renderShell(root);
  }, handleError));

  unsubscribers.push(onSnapshot(query(collection(db, 'paymentRequests'), limit(300)), (snapshot) => {
    if (!stillMounted()) return;
    requests = snapshot.docs
      .map((item) => requestFromDoc(item.id, item.data() as Record<string, unknown>))
      .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
    renderBody();
  }, handleError));

  unsubscribers.push(onSnapshot(query(collection(db, 'paymentSubscriptions'), limit(300)), (snapshot) => {
    if (!stillMounted()) return;
    subscriptions = snapshot.docs.map((item) => subscriptionFromDoc(item.id, item.data() as Record<string, unknown>));
    renderBody();
  }, handleError));

  if (root.dataset.bound !== 'true') {
    bind(root);
    root.dataset.bound = 'true';
  }
  renderShell(root);
}
