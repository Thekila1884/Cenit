import type { UserProfile } from '../types';
import { escapeHtml } from './escape-html';
import { SALES_PLANS, type SalesPlanId } from './sales-view';

type PaymentStatus = 'Pendiente' | 'Aprobado' | 'Rechazado';
type RequestStatus = 'Pendiente' | 'En revisión' | 'Aprobada' | 'Rechazada';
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
  status: PaymentStatus;
  createdAt: number;
}

interface PaymentRequest {
  id: string;
  type: RequestType;
  subject: string;
  message: string;
  requestedDate: string;
  status: RequestStatus;
  createdAt: number;
}

interface PortalState {
  planId: SalesPlanId;
  dueDate: string;
  payments: PaymentRecord[];
  requests: PaymentRequest[];
}

const PLAN_DETAILS: Record<SalesPlanId, { price: number; users: string; scope: string; support: string; features: string[] }> = {
  basico: {
    price: 25,
    users: '1–3 usuarios',
    scope: 'El orden esencial para comenzar a atender solicitudes.',
    support: 'Correo',
    features: ['Registro centralizado de solicitudes', 'Seguimiento de estado y fecha límite', 'Comentarios en cada ticket'],
  },
  profesional: {
    price: 50,
    users: '5–10 usuarios',
    scope: 'Coordinación clara para equipos de soporte en crecimiento.',
    support: 'WhatsApp y correo',
    features: ['Todo lo incluido en Básico', 'Cola compartida y asignación a agentes', 'Gestión de prioridades y actividad'],
  },
  empresarial: {
    price: 100,
    users: '20 usuarios o más',
    scope: 'Control de acceso y seguimiento para equipos amplios.',
    support: 'Prioritario',
    features: ['Todo lo incluido en Profesional', 'Roles de administrador, agente y solicitante', 'Gestión centralizada de los tickets'],
  },
};

const PLAN_IDS: SalesPlanId[] = ['basico', 'profesional', 'empresarial'];
const CURRENCIES = ['USD', 'COP', 'MXN', 'EUR'];
const METHODS = ['Transferencia', 'Tarjeta', 'Efectivo', 'Yappy', 'Otro'];
const REQUEST_TYPES: RequestType[] = ['Consulta', 'Cambio de plan', 'Prórroga', 'Otro'];

const storageKey = (companyId: string) => `cenit-payments:${companyId}`;

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

function nextDueDate() {
  const date = new Date();
  date.setMonth(date.getMonth() + 1, 1);
  return date.toISOString().slice(0, 10);
}

function defaultState(): PortalState {
  return { planId: 'profesional', dueDate: nextDueDate(), payments: [], requests: [] };
}

function loadState(companyId: string): PortalState {
  try {
    const raw = window.localStorage.getItem(storageKey(companyId));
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

function saveState(companyId: string, state: PortalState) {
  try {
    window.localStorage.setItem(storageKey(companyId), JSON.stringify(state));
  } catch {
    // Sin almacenamiento disponible: el portal sigue funcionando en memoria.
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

function planStatus(state: PortalState) {
  if (state.dueDate < todayIso()) return { label: 'Vencido', tone: 'red' };
  if (state.payments.some((payment) => payment.status === 'Pendiente')) return { label: 'Pago en verificación', tone: 'amber' };
  return { label: 'Al día', tone: 'green' };
}

const badge = (label: string, tone: string) => `<span class="payments-badge ${tone}">${escapeHtml(label)}</span>`;

function renderPaymentForm(state: PortalState) {
  const plan = PLAN_DETAILS[state.planId];
  return `
    <div class="payments-panel" data-payments-panel="payment" hidden>
      <div class="payments-panel-heading"><h2>Registrar pago</h2><button class="icon-button" type="button" data-payments-action="close" aria-label="Cerrar">×</button></div>
      <form class="payments-form" data-payments-form="payment">
        <div class="payments-form-grid">
          <label>Monto<input name="amount" type="number" min="0.01" step="0.01" required value="${plan.price}"></label>
          <label>Moneda<select name="currency">${CURRENCIES.map((currency) => `<option value="${currency}">${currency}</option>`).join('')}</select></label>
          <label>Fecha del pago<input name="paidAt" type="date" required value="${todayIso()}"></label>
          <label>Método<select name="method">${METHODS.map((method) => `<option>${method}</option>`).join('')}</select></label>
          <label>Referencia<input name="reference" maxlength="80" placeholder="N.º de transferencia o recibo"></label>
          <label>Nota<input name="note" maxlength="160" placeholder="Detalle opcional"></label>
          <label class="span-2">Comprobante (opcional)<input name="receipt" type="file" accept=".pdf,.png,.jpg,.jpeg,.webp"></label>
        </div>
        <p class="muted">El pago queda pendiente de verificación por el equipo de Vendors, S.A.</p>
        <div class="payments-form-actions">
          <button class="button secondary" type="button" data-payments-action="close">Cancelar</button>
          <button class="button primary" type="submit">Enviar pago</button>
        </div>
      </form>
    </div>`;
}

function renderRequestForm() {
  return `
    <div class="payments-panel" data-payments-panel="request" hidden>
      <div class="payments-panel-heading"><h2>Nueva solicitud</h2><button class="icon-button" type="button" data-payments-action="close" aria-label="Cerrar">×</button></div>
      <form class="payments-form" data-payments-form="request">
        <div class="payments-form-grid">
          <label>Tipo<select name="type">${REQUEST_TYPES.map((type) => `<option value="${type}">${type}</option>`).join('')}</select></label>
          <label>Asunto<input name="subject" maxlength="120" required></label>
          <label class="span-2" data-request-date hidden>Nueva fecha de pago deseada<input name="requestedDate" type="date"></label>
          <label class="span-2">Detalle<textarea name="message" rows="4" minlength="10" maxlength="2000" required placeholder="Cuéntanos qué necesitas..."></textarea></label>
        </div>
        <div class="payments-form-actions">
          <button class="button secondary" type="button" data-payments-action="close">Cancelar</button>
          <button class="button primary" type="submit">Enviar solicitud</button>
        </div>
      </form>
    </div>`;
}

function renderHistory(state: PortalState) {
  const approved = state.payments.filter((payment) => payment.status === 'Aprobado');
  const total = approved.reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
  return `
    <section class="payments-card">
      <div class="payments-card-heading"><h2>Historial de pagos</h2><span class="muted">Total aprobado: <strong>${formatMoney(total)}</strong></span></div>
      ${state.payments.length === 0
        ? '<p class="payments-empty">Aún no hay pagos registrados.</p>'
        : `<div class="payments-table-wrap"><table class="payments-table">
            <thead><tr><th>Fecha</th><th>Monto</th><th>Método</th><th>Referencia</th><th>Estado</th></tr></thead>
            <tbody>${state.payments.map((payment) => `
              <tr>
                <td>${formatDate(payment.paidAt)}</td>
                <td class="strong">${formatMoney(payment.amount, payment.currency)}</td>
                <td class="muted">${escapeHtml(payment.method || '—')}</td>
                <td class="muted">${escapeHtml(payment.reference || '—')}${payment.receiptName ? `<small class="receipt"> · ${escapeHtml(payment.receiptName)}</small>` : ''}</td>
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
              <div class="payments-request-top"><strong>${escapeHtml(request.subject)}</strong>${badge(request.status, request.status === 'Aprobada' ? 'green' : request.status === 'Rechazada' ? 'red' : request.status === 'En revisión' ? 'blue' : 'amber')}</div>
              <p>${escapeHtml(request.message)}</p>
              <small>${escapeHtml(request.type)}${request.requestedDate ? ` · fecha solicitada: ${formatDate(request.requestedDate)}` : ''} · ${formatDate(new Date(request.createdAt).toISOString().slice(0, 10))}</small>
            </li>`).join('')}</ul>`}
    </section>`;
}

function renderPlans(state: PortalState) {
  return `
    <section class="payments-plans-section">
      <div class="payments-section-heading"><h2>Planes disponibles</h2><p class="muted">Compara usuarios, alcance y soporte. Puedes solicitar un cambio cuando quieras.</p></div>
      <div class="payments-plans">
        ${PLAN_IDS.map((id) => {
          const plan = PLAN_DETAILS[id];
          const current = state.planId === id;
          return `
            <article class="payments-plan ${current ? 'current' : ''}">
              ${current ? '<span class="payments-plan-flag">Plan actual</span>' : ''}
              <p class="payments-plan-users">${plan.users}</p>
              <h3>${SALES_PLANS[id]}</h3>
              <p class="muted">${plan.scope}</p>
              <p class="payments-price"><strong>${formatMoney(plan.price)}</strong><span>/ mes</span></p>
              <dl class="payments-plan-meta">
                <div><dt>Soporte</dt><dd>${plan.support}</dd></div>
              </dl>
              <ul>${plan.features.map((feature) => `<li><span>✓</span>${feature}</li>`).join('')}</ul>
              ${current
                ? '<p class="payments-current">Plan actual</p>'
                : `<button class="button secondary" type="button" data-payments-action="request" data-request-type="Cambio de plan" data-plan="${id}">Solicitar este plan</button>`}
            </article>`;
        }).join('')}
      </div>
    </section>`;
}

function renderPortal(profile: UserProfile, companyName: string) {
  const state = loadState(profile.companyId);
  const plan = PLAN_DETAILS[state.planId];
  const status = planStatus(state);
  return `
    <div class="payments-status" data-payments-status role="status" aria-live="polite"></div>
    <header class="payments-heading">
      <div>
        <p class="eyebrow">FACTURACIÓN</p>
        <h1>Portal de pagos</h1>
        <p class="muted">Gestiona los pagos mensuales, el plan y las solicitudes de <strong>${escapeHtml(companyName)}</strong>.</p>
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
          <p class="payments-plan-name">${SALES_PLANS[state.planId]}</p>
          <p class="muted">${formatMoney(plan.price)} / mes · Próximo vencimiento: ${formatDate(state.dueDate)}</p>
        </div>
        <div class="payments-summary-badges">
          ${badge(status.label, status.tone)}
          <span class="payments-badge neutral">${plan.users}</span>
        </div>
      </div>
      <ul class="payments-summary-features">${plan.features.map((feature) => `<li><span>✓</span>${feature}</li>`).join('')}</ul>
    </section>

    ${renderPaymentForm(state)}
    ${renderRequestForm()}

    ${renderPlans(state)}

    <div class="payments-columns">
      ${renderHistory(state)}
      ${renderRequests(state)}
    </div>

    <p class="payments-note">Para temas de pago también puedes escribir a <a href="mailto:soporte@vendedores.site">soporte@vendedores.site</a> o visitar <a href="https://www.vendedores.site/" target="_blank" rel="noopener noreferrer">Vendedores.site</a>.</p>`;
}

export function renderPaymentsView(profile: UserProfile, companyName: string) {
  return `<div class="payments-portal" data-payments-root>${renderPortal(profile, companyName)}</div>`;
}

export function mountPaymentsView(profile: UserProfile, companyName: string) {
  const root = document.querySelector<HTMLElement>('[data-payments-root]');
  if (!root) return;

  const flash = (message: string, tone: 'success' | 'error') => {
    const element = root.querySelector<HTMLElement>('[data-payments-status]');
    if (!element) return;
    element.textContent = message;
    element.className = `payments-status visible ${tone}`;
  };

  const rerender = () => {
    root.innerHTML = renderPortal(profile, companyName);
  };

  const openPanel = (name: 'payment' | 'request', values?: { type?: string; subject?: string; message?: string }) => {
    root.querySelectorAll<HTMLElement>('[data-payments-panel]').forEach((panel) => {
      panel.hidden = panel.dataset.paymentsPanel !== name;
    });
    const form = root.querySelector<HTMLFormElement>(`[data-payments-form="${name}"]`);
    if (!form) return;
    if (values?.type) {
      const typeField = form.elements.namedItem('type');
      if (typeField instanceof HTMLSelectElement) typeField.value = values.type;
    }
    if (values?.subject) {
      const subjectField = form.elements.namedItem('subject');
      if (subjectField instanceof HTMLInputElement) subjectField.value = values.subject;
    }
    if (values?.message) {
      const messageField = form.elements.namedItem('message');
      if (messageField instanceof HTMLTextAreaElement) messageField.value = values.message;
    }
    updateRequestDate(form);
    form.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  const updateRequestDate = (form: HTMLFormElement) => {
    const type = form.elements.namedItem('type');
    const wrap = form.querySelector<HTMLElement>('[data-request-date]');
    const date = form.elements.namedItem('requestedDate');
    const isGrace = type instanceof HTMLSelectElement && type.value === 'Prórroga';
    if (wrap) wrap.hidden = !isGrace;
    if (date instanceof HTMLInputElement) date.required = isGrace;
  };

  root.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const button = target.closest<HTMLElement>('[data-payments-action]');
    if (!button) return;
    const action = button.dataset.paymentsAction;
    if (action === 'payment') {
      openPanel('payment');
    } else if (action === 'request') {
      const type = button.dataset.requestType ?? 'Consulta';
      const planId = button.dataset.plan as SalesPlanId | undefined;
      const plan = planId && PLAN_IDS.includes(planId) ? PLAN_DETAILS[planId] : null;
      openPanel('request', {
        type,
        subject: plan && planId ? `Cambio al plan ${SALES_PLANS[planId]}` : type === 'Prórroga' ? 'Solicitud de prórroga' : '',
        message: plan && planId ? `Quisiera cambiar al plan ${SALES_PLANS[planId]} (${formatMoney(plan.price)}/mes).` : '',
      });
    } else if (action === 'close') {
      root.querySelectorAll<HTMLElement>('[data-payments-panel]').forEach((panel) => { panel.hidden = true; });
    }
  });

  root.addEventListener('change', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLSelectElement) || target.name !== 'type') return;
    const form = target.closest<HTMLFormElement>('[data-payments-form="request"]');
    if (form) updateRequestDate(form);
  });

  root.addEventListener('submit', (event) => {
    event.preventDefault();
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    const state = loadState(profile.companyId);
    const data = new FormData(form);

    if (form.dataset.paymentsForm === 'payment') {
      const amount = Number(data.get('amount'));
      const paidAt = String(data.get('paidAt') ?? '');
      if (!Number.isFinite(amount) || amount <= 0 || !paidAt) {
        flash('Indica un monto y una fecha de pago válidos.', 'error');
        return;
      }
      const receipt = data.get('receipt');
      state.payments.unshift({
        id: `pay-${Date.now()}`,
        amount,
        currency: String(data.get('currency') ?? 'USD'),
        paidAt,
        method: String(data.get('method') ?? ''),
        reference: String(data.get('reference') ?? '').trim(),
        note: String(data.get('note') ?? '').trim(),
        receiptName: receipt instanceof File && receipt.name ? receipt.name : '',
        status: 'Pendiente',
        createdAt: Date.now(),
      });
      saveState(profile.companyId, state);
      rerender();
      flash('Pago registrado. Queda pendiente de verificación por Vendors, S.A.', 'success');
      return;
    }

    if (form.dataset.paymentsForm === 'request') {
      const subject = String(data.get('subject') ?? '').trim();
      const message = String(data.get('message') ?? '').trim();
      const type = String(data.get('type') ?? 'Consulta') as RequestType;
      if (!subject || message.length < 10) {
        flash('Completa el asunto y un detalle de al menos 10 caracteres.', 'error');
        return;
      }
      state.requests.unshift({
        id: `req-${Date.now()}`,
        type: REQUEST_TYPES.includes(type) ? type : 'Consulta',
        subject,
        message,
        requestedDate: String(data.get('requestedDate') ?? ''),
        status: 'Pendiente',
        createdAt: Date.now(),
      });
      saveState(profile.companyId, state);
      rerender();
      flash('Solicitud enviada. El equipo de cartera te contactará.', 'success');
    }
  });
}
