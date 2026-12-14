import type { UserProfile } from '../types';
import { escapeHtml } from './escape-html';

type PlanId = 'basico' | 'profesional' | 'empresarial';
type RequestType = 'Consulta' | 'Cambio de plan' | 'Prórroga' | 'Otro';

interface PaymentRecord {
  id: string;
  amount: number;
  currency: string;
  paidAt: string;
  method: string;
  reference: string;
  note: string;
  receiptName: string;
  status: string;
  createdAt: number;
  syncStatus?: 'Local' | 'Enviado' | 'Error';
}

interface PaymentRequest {
  id: string;
  type: RequestType;
  subject: string;
  message: string;
  requestedDate: string;
  status: string;
  createdAt: number;
}

interface PortalState {
  planId: PlanId;
  dueDate: string;
  payments: PaymentRecord[];
  requests: PaymentRequest[];
}

interface HubConnection {
  url: string;
  companyId: string;
  token: string;
  companyName?: string;
  plan?: string;
}

const PLANS: Record<PlanId, { name: string; price: number; users: string; description: string; features: string[] }> = {
  basico: {
    name: 'Básico',
    price: 25,
    users: '1–3 usuarios',
    description: 'El orden esencial para comenzar a atender solicitudes.',
    features: ['Registro centralizado de solicitudes', 'Seguimiento de estado y fecha límite', 'Comentarios en cada ticket'],
  },
  profesional: {
    name: 'Profesional',
    price: 50,
    users: '5–10 usuarios',
    description: 'Coordinación clara para equipos de soporte en crecimiento.',
    features: ['Todo lo incluido en Básico', 'Cola compartida y asignación a agentes', 'Gestión de prioridades y actividad'],
  },
  empresarial: {
    name: 'Empresarial',
    price: 100,
    users: '20 usuarios o más',
    description: 'Control de acceso y seguimiento para equipos amplios.',
    features: ['Todo lo incluido en Profesional', 'Roles de administrador, agente y solicitante', 'Gestión centralizada de los tickets'],
  },
};

const PLAN_IDS: PlanId[] = ['basico', 'profesional', 'empresarial'];
const CURRENCIES = ['USD', 'COP', 'MXN', 'EUR'];
const METHODS = ['Transferencia', 'Tarjeta', 'Efectivo', 'Yappy', 'Otro'];
const REQUEST_TYPES: RequestType[] = ['Consulta', 'Cambio de plan', 'Prórroga', 'Otro'];
const CONNECTION_KEY = 'cenit-facturapro-connection';

let profileRef: UserProfile | null = null;
let companyNameRef = '';
let connection: HubConnection = { url: '', companyId: '', token: '' };
let connectionForm: HubConnection = { url: '', companyId: '', token: '' };
let openPanel: 'payment' | 'request' | null = null;
let requestDraft = { type: 'Consulta' as RequestType, subject: '', message: '' };
let statusMessage: { text: string; tone: 'success' | 'error' } | null = null;
let saving = false;

const todayIso = () => new Date().toISOString().slice(0, 10);

function nextDueDate() {
  const date = new Date();
  date.setMonth(date.getMonth() + 1, 1);
  return date.toISOString().slice(0, 10);
}

function storageKey() {
  return `cenit-payments:${profileRef?.companyId ?? 'empresa'}`;
}

function defaultState(): PortalState {
  return { planId: 'profesional', dueDate: nextDueDate(), payments: [], requests: [] };
}

function loadState(): PortalState {
  try {
    const raw = window.localStorage.getItem(storageKey());
    if (!raw) return defaultState();
    const parsed = JSON.parse(raw) as Partial<PortalState>;
    return {
      planId: parsed.planId && PLAN_IDS.includes(parsed.planId) ? parsed.planId : 'profesional',
      dueDate: typeof parsed.dueDate === 'string' && parsed.dueDate ? parsed.dueDate : nextDueDate(),
      payments: Array.isArray(parsed.payments) ? parsed.payments : [],
      requests: Array.isArray(parsed.requests) ? parsed.requests : [],
    };
  } catch {
    return defaultState();
  }
}

function saveState(state: PortalState) {
  try {
    window.localStorage.setItem(storageKey(), JSON.stringify(state));
  } catch {
    // Sin almacenamiento disponible.
  }
}

function loadConnection(): HubConnection {
  try {
    const raw = window.localStorage.getItem(CONNECTION_KEY);
    if (!raw) return { url: '', companyId: '', token: '' };
    const parsed = JSON.parse(raw) as Partial<HubConnection>;
    return {
      url: parsed.url ?? '',
      companyId: parsed.companyId ?? '',
      token: parsed.token ?? '',
      companyName: parsed.companyName,
      plan: parsed.plan,
    };
  } catch {
    return { url: '', companyId: '', token: '' };
  }
}

function saveConnection(value: HubConnection) {
  try {
    window.localStorage.setItem(CONNECTION_KEY, JSON.stringify(value));
  } catch {
    // Sin almacenamiento disponible.
  }
}

function normalizeBaseUrl(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return '';
  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    return new URL(withProtocol).origin;
  } catch {
    return trimmed.replace(/\/+$/, '');
  }
}

function formatMoney(amount: number, currency = 'USD') {
  try {
    return new Intl.NumberFormat('es-PA', { style: 'currency', currency, maximumFractionDigits: 2 }).format(Number(amount) || 0);
  } catch {
    return `$${(Number(amount) || 0).toFixed(2)}`;
  }
}

function formatDate(value: string) {
  if (!value) return '—';
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('es', { day: '2-digit', month: 'short', year: 'numeric' });
}

const badge = (label: string, tone: string) => `<span class="payments-badge ${tone}">${escapeHtml(label)}</span>`;

function portalStatus(state: PortalState) {
  if (state.dueDate < todayIso()) return { label: 'Vencido', tone: 'red' };
  if (state.payments.some((payment) => payment.status === 'Pendiente')) return { label: 'Pago en verificación', tone: 'amber' };
  return { label: 'Al día', tone: 'green' };
}

function renderPaymentForm(state: PortalState) {
  return `
    <div class="payments-panel">
      <div class="payments-panel-heading"><h2>Registrar pago</h2><button class="icon-button" type="button" data-payments-action="close" aria-label="Cerrar">×</button></div>
      <form class="payments-form" data-payments-form="payment">
        <div class="payments-form-grid">
          <label>Monto<input name="amount" type="number" min="0.01" step="0.01" required value="${PLANS[state.planId].price}"></label>
          <label>Moneda<select name="currency">${CURRENCIES.map((currency) => `<option>${currency}</option>`).join('')}</select></label>
          <label>Fecha del pago<input name="paidAt" type="date" required value="${todayIso()}"></label>
          <label>Método<select name="method">${METHODS.map((method) => `<option>${method}</option>`).join('')}</select></label>
          <label>Referencia<input name="reference" maxlength="80" placeholder="N.º de transferencia o recibo"></label>
          <label>Nota<input name="note" maxlength="160" placeholder="Detalle opcional"></label>
          <label class="span-2">Comprobante (opcional)<input name="receipt" type="file" accept=".pdf,.png,.jpg,.jpeg,.webp"></label>
        </div>
        <p class="muted">El pago queda pendiente de verificación por el equipo de Vendors, S.A.</p>
        <div class="payments-form-actions">
          <button class="button secondary" type="button" data-payments-action="close">Cancelar</button>
          <button class="button primary" type="submit" ${saving ? 'disabled' : ''}>${saving ? 'Enviando…' : 'Enviar pago'}</button>
        </div>
      </form>
    </div>`;
}

function renderRequestForm() {
  return `
    <div class="payments-panel">
      <div class="payments-panel-heading"><h2>Nueva solicitud</h2><button class="icon-button" type="button" data-payments-action="close" aria-label="Cerrar">×</button></div>
      <form class="payments-form" data-payments-form="request">
        <div class="payments-form-grid">
          <label>Tipo<select name="type">${REQUEST_TYPES.map((type) => `<option ${requestDraft.type === type ? 'selected' : ''}>${type}</option>`).join('')}</select></label>
          <label>Asunto<input name="subject" maxlength="120" required value="${escapeHtml(requestDraft.subject)}"></label>
          <label class="span-2">Nueva fecha de pago (solo prórrogas)<input name="requestedDate" type="date"></label>
          <label class="span-2">Detalle<textarea name="message" rows="4" minlength="10" maxlength="2000" required placeholder="Cuéntanos qué necesitas...">${escapeHtml(requestDraft.message)}</textarea></label>
        </div>
        <div class="payments-form-actions">
          <button class="button secondary" type="button" data-payments-action="close">Cancelar</button>
          <button class="button primary" type="submit" ${saving ? 'disabled' : ''}>${saving ? 'Enviando…' : 'Enviar solicitud'}</button>
        </div>
      </form>
    </div>`;
}

function renderConnectionCard() {
  const configured = Boolean(connection.url && connection.companyId && connection.token);
  return `
    <section class="payments-card">
      <div class="payments-card-heading">
        <h2>Conexión con FacturaPro</h2>
        ${badge(configured ? 'Configurada' : 'Opcional', configured ? 'green' : 'neutral')}
      </div>
      <p class="muted">Conecta este portal con el centro de cobros de FacturaPro para que los pagos queden visibles para el equipo de Vendors, S.A.</p>
      <div class="payments-form-grid" style="margin-top:12px">
        <label>URL de FacturaPro<input name="hubUrl" placeholder="https://tu-facturapro.vercel.app" value="${escapeHtml(connectionForm.url)}"></label>
        <label>ID de empresa<input name="hubCompanyId" placeholder="ID de la empresa dueña del token" value="${escapeHtml(connectionForm.companyId)}"></label>
        <label>Token de pagos<input name="hubToken" type="password" placeholder="Token generado en FacturaPro" value="${escapeHtml(connectionForm.token)}"></label>
      </div>
      <p class="muted" style="margin-top:10px">${connection.companyName
        ? `Empresa vinculada: ${escapeHtml(connection.companyName)}${connection.plan ? ` · plan ${escapeHtml(connection.plan)}` : ''}`
        : 'Aún no has validado la conexión con FacturaPro.'}</p>
      <div class="payments-form-actions">
        <button class="button secondary" type="button" data-payments-action="save-connection">Guardar conexión</button>
        <button class="button primary" type="button" data-payments-action="link-company">Vincular empresa</button>
      </div>
    </section>`;
}

function renderPlans(state: PortalState) {
  return `
    <section class="payments-plans-section">
      <div class="payments-section-heading"><h2>Planes disponibles</h2><p class="muted">Compara usuarios, alcance y soporte. Puedes solicitar un cambio cuando quieras.</p></div>
      <div class="payments-plans">
        ${PLAN_IDS.map((id) => {
          const plan = PLANS[id];
          const current = state.planId === id;
          return `
            <article class="payments-plan ${current ? 'current' : ''}">
              ${current ? '<span class="payments-plan-flag">Plan actual</span>' : ''}
              <p class="payments-plan-users">${plan.users}</p>
              <h3>${plan.name}</h3>
              <p class="muted">${plan.description}</p>
              <p class="payments-price"><strong>${formatMoney(plan.price)}</strong><span>/ mes</span></p>
              <ul>${plan.features.map((feature) => `<li><span>✓</span>${feature}</li>`).join('')}</ul>
              ${current
                ? '<p class="payments-current">Plan actual</p>'
                : `<button class="button secondary" type="button" data-payments-action="request" data-request-type="Cambio de plan" data-plan="${id}">Solicitar este plan</button>`}
            </article>`;
        }).join('')}
      </div>
    </section>`;
}

function renderHistory(state: PortalState) {
  return `
    <section class="payments-card">
      <div class="payments-card-heading"><h2>Historial de pagos</h2><span class="muted">${state.payments.length} registrado(s)</span></div>
      ${state.payments.length === 0
        ? '<p class="payments-empty">Aún no hay pagos registrados.</p>'
        : `<div class="payments-table-wrap"><table class="payments-table">
            <thead><tr><th>Fecha</th><th>Monto</th><th>Método</th><th>Estado</th></tr></thead>
            <tbody>${state.payments.map((payment) => `
              <tr>
                <td>${formatDate(payment.paidAt)}</td>
                <td class="strong">${formatMoney(payment.amount, payment.currency)}</td>
                <td class="muted">${escapeHtml(payment.method || '—')}${payment.reference ? ` · ${escapeHtml(payment.reference)}` : ''}${payment.syncStatus && payment.syncStatus !== 'Local' ? `<small class="receipt"> · ${payment.syncStatus === 'Enviado' ? 'Enviado a FacturaPro' : 'Error al enviar'}</small>` : ''}</td>
                <td>${badge(payment.status, payment.status === 'Aprobado' ? 'green' : payment.status === 'Rechazado' ? 'red' : 'amber')}</td>
              </tr>`).join('')}</tbody>
          </table></div>`}
    </section>`;
}

function renderRequests(state: PortalState) {
  return `
    <section class="payments-card">
      <div class="payments-card-heading"><h2>Mis solicitudes</h2><button class="link-button" type="button" data-payments-action="request" data-request-type="Consulta">Nueva</button></div>
      ${state.requests.length === 0
        ? '<p class="payments-empty">No has enviado solicitudes todavía.</p>'
        : `<ul class="payments-request-list">${state.requests.map((request) => `
            <li>
              <div class="payments-request-top"><strong>${escapeHtml(request.subject)}</strong>${badge(request.status, request.status === 'Aprobada' ? 'green' : request.status === 'Rechazada' ? 'red' : 'amber')}</div>
              <p>${escapeHtml(request.message)}</p>
              <small>${escapeHtml(request.type)}${request.requestedDate ? ` · fecha solicitada: ${formatDate(request.requestedDate)}` : ''}</small>
            </li>`).join('')}</ul>`}
    </section>`;
}

function renderContent() {
  const state = loadState();
  const plan = PLANS[state.planId];
  const status = portalStatus(state);
  return `
    ${statusMessage ? `<div class="payments-status visible ${statusMessage.tone}" role="status">${escapeHtml(statusMessage.text)}</div>` : ''}
    <header class="payments-heading">
      <div>
        <p class="eyebrow">FACTURACIÓN</p>
        <h1>Portal de pagos</h1>
        <p class="muted">Gestiona los pagos mensuales, el plan y las solicitudes de <strong>${escapeHtml(companyNameRef)}</strong>.</p>
      </div>
      <div class="payments-actions">
        <button class="button primary" type="button" data-payments-action="payment"><span>＋</span> Registrar pago</button>
        <button class="button secondary" type="button" data-payments-action="request" data-request-type="Prórroga">Solicitar prórroga</button>
        <button class="button secondary" type="button" data-payments-action="request" data-request-type="Consulta">Nueva solicitud</button>
      </div>
    </header>
    <section class="payments-card payments-summary">
      <div class="payments-summary-main">
        <div>
          <p class="payments-label">Tu plan actual</p>
          <p class="payments-plan-name">${plan.name}</p>
          <p class="muted">${formatMoney(plan.price)} / mes · Próximo vencimiento: ${formatDate(state.dueDate)}</p>
        </div>
        <div class="payments-summary-badges">${badge(status.label, status.tone)}<span class="payments-badge neutral">${plan.users}</span></div>
      </div>
      <ul class="payments-summary-features">${plan.features.map((feature) => `<li><span>✓</span>${feature}</li>`).join('')}</ul>
    </section>
    ${openPanel === 'payment' ? renderPaymentForm(state) : openPanel === 'request' ? renderRequestForm() : ''}
    ${renderConnectionCard()}
    ${renderPlans(state)}
    <div class="payments-columns">${renderHistory(state)}${renderRequests(state)}</div>
    <p class="payments-note">Para temas de pago también puedes escribir a <a href="mailto:soporte@vendedores.site">soporte@vendedores.site</a> o visitar <a href="https://www.vendedores.site/" target="_blank" rel="noopener noreferrer">Vendedores.site</a>.</p>`;
}

function render(root: HTMLElement) {
  root.innerHTML = renderContent();
}

async function submitPayment(form: HTMLFormElement, root: HTMLElement) {
  if (!profileRef) return;
  const data = new FormData(form);
  const amount = Number(data.get('amount'));
  const paidAt = String(data.get('paidAt') ?? '');
  if (!Number.isFinite(amount) || amount <= 0 || !paidAt) {
    statusMessage = { text: 'Indica un monto y una fecha de pago válidos.', tone: 'error' };
    render(root);
    return;
  }
  const receipt = data.get('receipt');
  const payment: PaymentRecord = {
    id: `pay-${Date.now()}`,
    amount,
    currency: String(data.get('currency') ?? 'USD'),
    paidAt,
    method: String(data.get('method') ?? ''),
    reference: String(data.get('reference') ?? '').trim(),
    note: String(data.get('note') ?? '').trim(),
    receiptName: receipt instanceof File ? receipt.name : '',
    status: 'Pendiente',
    createdAt: Date.now(),
    syncStatus: 'Local',
  };

  saving = true;
  render(root);
  if (connection.url && connection.companyId && connection.token) {
    try {
      const response = await fetch(`${connection.url.replace(/\/+$/, '')}/api/payment-intake`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          companyId: connection.companyId,
          token: connection.token,
          amount: payment.amount,
          currency: payment.currency,
          paidAt: payment.paidAt,
          method: payment.method,
          reference: payment.reference,
          note: payment.note,
          receiptName: payment.receiptName,
          source: 'Cenit',
          reportedByName: profileRef.name,
        }),
      });
      const result = await response.json().catch(() => null) as { error?: string } | null;
      if (!response.ok) throw new Error(result?.error || 'No se pudo enviar el pago a FacturaPro');
      payment.syncStatus = 'Enviado';
    } catch (error) {
      payment.syncStatus = 'Error';
      statusMessage = { text: error instanceof Error ? `Pago guardado localmente. ${error.message}` : 'Pago guardado localmente.', tone: 'error' };
    }
  }

  const state = loadState();
  state.payments.unshift(payment);
  saveState(state);
  saving = false;
  openPanel = null;
  if (!statusMessage) statusMessage = { text: 'Pago registrado. Queda pendiente de verificación por Vendors, S.A.', tone: 'success' };
  render(root);
}

function submitRequest(form: HTMLFormElement, root: HTMLElement) {
  const data = new FormData(form);
  const subject = String(data.get('subject') ?? '').trim();
  const message = String(data.get('message') ?? '').trim();
  const type = String(data.get('type') ?? 'Consulta') as RequestType;
  if (!subject || message.length < 10) {
    statusMessage = { text: 'Completa el asunto y un detalle de al menos 10 caracteres.', tone: 'error' };
    render(root);
    return;
  }
  const state = loadState();
  state.requests.unshift({
    id: `req-${Date.now()}`,
    type: REQUEST_TYPES.includes(type) ? type : 'Consulta',
    subject,
    message,
    requestedDate: String(data.get('requestedDate') ?? ''),
    status: 'Pendiente',
    createdAt: Date.now(),
  });
  saveState(state);
  requestDraft = { type: 'Consulta', subject: '', message: '' };
  openPanel = null;
  statusMessage = { text: 'Solicitud enviada. El equipo de cartera te contactará.', tone: 'success' };
  render(root);
}

async function linkCompany(root: HTMLElement) {
  const base = normalizeBaseUrl(connectionForm.url);
  if (!base || !connectionForm.companyId.trim() || !connectionForm.token.trim()) {
    statusMessage = { text: 'Completa URL, ID de empresa y token antes de vincular.', tone: 'error' };
    render(root);
    return;
  }
  saving = true;
  render(root);
  try {
    const response = await fetch(`${base}/api/payment-link`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        companyId: connectionForm.companyId.trim(),
        token: connectionForm.token.trim(),
        service: 'Cenit',
      }),
    });
    const result = await response.json().catch(() => null) as { error?: string; company?: { name: string; plan: string } } | null;
    if (!response.ok || !result?.company) throw new Error(result?.error || 'No se pudo vincular la empresa');
    connection = {
      url: base,
      companyId: connectionForm.companyId.trim(),
      token: connectionForm.token.trim(),
      companyName: result.company.name,
      plan: result.company.plan,
    };
    connectionForm = { ...connection };
    saveConnection(connection);
    statusMessage = { text: `Empresa vinculada: ${result.company.name}`, tone: 'success' };
  } catch (error) {
    statusMessage = { text: error instanceof Error ? error.message : 'No se pudo vincular la empresa', tone: 'error' };
  } finally {
    saving = false;
    render(root);
  }
}

function bind(root: HTMLElement) {
  root.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const button = target.closest<HTMLElement>('[data-payments-action]');
    if (!button) return;
    const action = button.dataset.paymentsAction;
    if (action === 'payment') {
      openPanel = 'payment';
    } else if (action === 'request') {
      const type = (button.dataset.requestType ?? 'Consulta') as RequestType;
      const planId = button.dataset.plan;
      const plan = planId && (PLAN_IDS as string[]).includes(planId) ? PLANS[planId as PlanId] : null;
      requestDraft = {
        type: REQUEST_TYPES.includes(type) ? type : 'Consulta',
        subject: plan && planId ? `Cambio al plan ${plan.name}` : type === 'Prórroga' ? 'Solicitud de prórroga' : '',
        message: plan && planId ? `Quisiera cambiar al plan ${plan.name} (${formatMoney(plan.price)}/mes).` : '',
      };
      openPanel = 'request';
    } else if (action === 'close') {
      openPanel = null;
    } else if (action === 'link-company') {
      void linkCompany(root);
      return;
    } else if (action === 'save-connection') {
      const urlInput = root.querySelector<HTMLInputElement>('[name="hubUrl"]');
      const companyInput = root.querySelector<HTMLInputElement>('[name="hubCompanyId"]');
      const tokenInput = root.querySelector<HTMLInputElement>('[name="hubToken"]');
      connectionForm = {
        url: urlInput?.value ?? '',
        companyId: companyInput?.value ?? '',
        token: tokenInput?.value ?? '',
      };
      const cleaned: HubConnection = {
        url: normalizeBaseUrl(connectionForm.url),
        companyId: connectionForm.companyId.trim(),
        token: connectionForm.token.trim(),
        companyName: connection.companyName,
        plan: connection.plan,
      };
      connection = cleaned;
      connectionForm = { ...cleaned };
      saveConnection(cleaned);
      statusMessage = { text: 'Conexión guardada.', tone: 'success' };
    }
    if (action === 'payment' || action === 'request') statusMessage = null;
    render(root);
  });

  root.addEventListener('input', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) return;
    if (target.name === 'hubUrl') connectionForm.url = target.value;
    if (target.name === 'hubCompanyId') connectionForm.companyId = target.value;
    if (target.name === 'hubToken') connectionForm.token = target.value;
  });

  root.addEventListener('submit', (event) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    if (form.dataset.paymentsForm === 'payment') {
      event.preventDefault();
      void submitPayment(form, root);
    } else if (form.dataset.paymentsForm === 'request') {
      event.preventDefault();
      submitRequest(form, root);
    }
  });
}

export function renderPaymentsView(_profile: UserProfile, _companyName: string) {
  return '<div class="payments-portal" data-payments-root><section class="payments-card"><p class="payments-empty">Cargando el portal de pagos…</p></section></div>';
}

export function mountPaymentsView(profile: UserProfile, companyName: string) {
  const root = document.querySelector<HTMLElement>('[data-payments-root]');
  if (!root) return;
  profileRef = profile;
  companyNameRef = companyName;
  connection = loadConnection();
  connectionForm = { ...connection };
  openPanel = null;
  statusMessage = null;
  saving = false;
  if (root.dataset.bound !== 'true') {
    bind(root);
    root.dataset.bound = 'true';
  }
  render(root);
}
