import {
  addDoc,
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from '../firebase';
import type { UserProfile } from '../types';
import { escapeHtml } from './escape-html';
import {
  CURRENCIES,
  DEFAULT_PLAN,
  METHODS,
  PLAN_CATALOG,
  PLAN_IDS,
  REQUEST_TYPES,
  formatDate,
  formatDateTime,
  formatMoney,
  nextDueDate,
  paymentFromDoc,
  planName,
  requestFromDoc,
  subscriptionFromDoc,
  subscriptionStatus,
  type PaymentRecord,
  type PaymentRequest,
  type RequestType,
  type SubscriptionInfo,
} from './payments-shared';

let mountedProfile: UserProfile | null = null;
let mountedCompanyName = '';
let payments: PaymentRecord[] = [];
let requests: PaymentRequest[] = [];
let subscription: SubscriptionInfo = { companyId: '', planId: DEFAULT_PLAN, dueDate: nextDueDate(), updatedAt: null };
let unsubscribers: Unsubscribe[] = [];
let openPanel: 'payment' | 'request' | null = null;
let requestDraft = { type: 'Consulta' as RequestType, subject: '', message: '' };
let statusMessage: { text: string; tone: 'success' | 'error' } | null = null;
let loading = true;
let loadError = '';
let saving = false;

const badge = (label: string, tone: string) => `<span class="payments-badge ${tone}">${escapeHtml(label)}</span>`;

function paymentBadge(status: string) {
  return badge(status, status === 'Aprobado' ? 'green' : status === 'Rechazado' ? 'red' : 'amber');
}

function requestBadge(status: string) {
  return badge(status, status === 'Aprobada' ? 'green' : status === 'Rechazada' ? 'red' : status === 'En revisión' ? 'blue' : 'amber');
}

function renderPaymentForm() {
  const plan = PLAN_CATALOG[subscription.planId];
  return `
    <div class="payments-panel">
      <div class="payments-panel-heading"><h2>Registrar pago</h2><button class="icon-button" type="button" data-payments-action="close" aria-label="Cerrar">×</button></div>
      <form class="payments-form" data-payments-form="payment">
        <div class="payments-form-grid">
          <label>Monto<input name="amount" type="number" min="0.01" step="0.01" required value="${plan.price}"></label>
          <label>Moneda<select name="currency">${CURRENCIES.map((currency) => `<option value="${currency}">${currency}</option>`).join('')}</select></label>
          <label>Fecha del pago<input name="paidAt" type="date" required value="${new Date().toISOString().slice(0, 10)}"></label>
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
          <label>Tipo<select name="type">${REQUEST_TYPES.map((type) => `<option value="${type}" ${requestDraft.type === type ? 'selected' : ''}>${type}</option>`).join('')}</select></label>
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

function renderHistory() {
  const approved = payments.filter((payment) => payment.status === 'Aprobado');
  const total = approved.reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
  return `
    <section class="payments-card">
      <div class="payments-card-heading"><h2>Historial de pagos</h2><span class="muted">Total aprobado: <strong>${formatMoney(total)}</strong></span></div>
      ${payments.length === 0
        ? '<p class="payments-empty">Aún no hay pagos registrados.</p>'
        : `<div class="payments-table-wrap"><table class="payments-table">
            <thead><tr><th>Fecha</th><th>Monto</th><th>Método</th><th>Origen</th><th>Estado</th></tr></thead>
            <tbody>${payments.map((payment) => `
              <tr>
                <td>${formatDate(payment.paidAt)}</td>
                <td class="strong">${formatMoney(payment.amount, payment.currency)}</td>
                <td class="muted">${escapeHtml(payment.method || '—')}${payment.reference ? ` · ${escapeHtml(payment.reference)}` : ''}${payment.receiptName ? `<small class="receipt"> · ${escapeHtml(payment.receiptName)}</small>` : ''}</td>
                <td class="muted">${escapeHtml(payment.source || 'Cenit')}</td>
                <td>${paymentBadge(payment.status)}</td>
              </tr>`).join('')}</tbody>
          </table></div>`}
      ${payments.some((payment) => payment.status === 'Rechazado')
        ? `<p class="muted" style="margin-top:10px">${payments.filter((payment) => payment.status === 'Rechazado').length} pago(s) rechazado(s). Revisa la nota del equipo o envía una nueva referencia.</p>`
        : ''}
    </section>`;
}

function renderRequests() {
  return `
    <section class="payments-card">
      <div class="payments-card-heading"><h2>Mis solicitudes</h2><button class="link-button" type="button" data-payments-action="request" data-request-type="Consulta">Nueva</button></div>
      ${requests.length === 0
        ? '<p class="payments-empty">No has enviado solicitudes todavía.</p>'
        : `<ul class="payments-request-list">${requests.map((request) => `
            <li>
              <div class="payments-request-top"><strong>${escapeHtml(request.subject)}</strong>${requestBadge(request.status)}</div>
              <p>${escapeHtml(request.message)}</p>
              <small>${escapeHtml(request.type)}${request.requestedDate ? ` · fecha solicitada: ${formatDate(request.requestedDate)}` : ''} · ${formatDateTime(request.createdAt)}</small>
              ${request.responseNote ? `<p class="request-response"><b>Respuesta:</b> ${escapeHtml(request.responseNote)}</p>` : ''}
            </li>`).join('')}</ul>`}
    </section>`;
}

function renderPlans() {
  return `
    <section class="payments-plans-section">
      <div class="payments-section-heading"><h2>Planes disponibles</h2><p class="muted">Compara usuarios, alcance y soporte. Puedes solicitar un cambio cuando quieras.</p></div>
      <div class="payments-plans">
        ${PLAN_IDS.map((id) => {
          const plan = PLAN_CATALOG[id];
          const current = subscription.planId === id;
          return `
            <article class="payments-plan ${current ? 'current' : ''}">
              ${current ? '<span class="payments-plan-flag">Plan actual</span>' : ''}
              <p class="payments-plan-users">${plan.users}</p>
              <h3>${plan.name}</h3>
              <p class="muted">${plan.scope}</p>
              <p class="payments-price"><strong>${formatMoney(plan.price)}</strong><span>/ mes</span></p>
              <dl class="payments-plan-meta"><div><dt>Soporte</dt><dd>${plan.support}</dd></div></dl>
              <ul>${plan.features.map((feature) => `<li><span>✓</span>${feature}</li>`).join('')}</ul>
              ${current
                ? '<p class="payments-current">Plan actual</p>'
                : `<button class="button secondary" type="button" data-payments-action="request" data-request-type="Cambio de plan" data-plan="${id}">Solicitar este plan</button>`}
            </article>`;
        }).join('')}
      </div>
    </section>`;
}

function renderPortal() {
  const plan = PLAN_CATALOG[subscription.planId];
  const status = subscriptionStatus(subscription, payments);
  return `
    ${statusMessage ? `<div class="payments-status visible ${statusMessage.tone}" role="status">${escapeHtml(statusMessage.text)}</div>` : ''}
    <header class="payments-heading">
      <div>
        <p class="eyebrow">FACTURACIÓN</p>
        <h1>Portal de pagos</h1>
        <p class="muted">Gestiona los pagos mensuales, el plan y las solicitudes de <strong>${escapeHtml(mountedCompanyName)}</strong>.</p>
      </div>
      <div class="payments-actions">
        <button class="button primary" type="button" data-payments-action="payment"><span>＋</span> Registrar pago</button>
        <button class="button secondary" type="button" data-payments-action="request" data-request-type="Prórroga">Solicitar prórroga</button>
        <button class="button secondary" type="button" data-payments-action="request" data-request-type="Consulta">Nueva solicitud</button>
      </div>
    </header>

    ${loadError ? `<div class="notice error" role="alert">No se pudo cargar la información de pagos: ${escapeHtml(loadError)}. Verifica tu conexión e inténtalo de nuevo.</div>` : ''}

    <section class="payments-card payments-summary">
      <div class="payments-summary-main">
        <div>
          <p class="payments-label">Tu plan actual</p>
          <p class="payments-plan-name">${planName(subscription.planId)}</p>
          <p class="muted">${formatMoney(plan.price)} / mes · Próximo vencimiento: ${formatDate(subscription.dueDate)}</p>
        </div>
        <div class="payments-summary-badges">
          ${badge(status.label, status.tone)}
          <span class="payments-badge neutral">${plan.users}</span>
          <span class="payments-badge blue">En tiempo real</span>
        </div>
      </div>
      <ul class="payments-summary-features">${plan.features.map((feature) => `<li><span>✓</span>${feature}</li>`).join('')}</ul>
    </section>

    ${openPanel === 'payment' ? renderPaymentForm() : openPanel === 'request' ? renderRequestForm() : ''}

    ${renderPlans()}

    <div class="payments-columns">
      ${loading ? '<section class="payments-card"><p class="payments-empty">Cargando tus pagos…</p></section>' : renderHistory()}
      ${renderRequests()}
    </div>

    <p class="payments-note">Para temas de pago también puedes escribir a <a href="mailto:soporte@vendedores.site">soporte@vendedores.site</a> o visitar <a href="https://www.vendedores.site/" target="_blank" rel="noopener noreferrer">Vendedores.site</a>.</p>`;
}

function render(root: HTMLElement) {
  root.innerHTML = renderPortal();
}

async function submitPayment(form: HTMLFormElement, root: HTMLElement) {
  if (!mountedProfile) return;
  const data = new FormData(form);
  const amount = Number(data.get('amount'));
  const paidAt = String(data.get('paidAt') ?? '');
  if (!Number.isFinite(amount) || amount <= 0 || !paidAt) {
    statusMessage = { text: 'Indica un monto y una fecha de pago válidos.', tone: 'error' };
    render(root);
    return;
  }
  saving = true;
  render(root);
  try {
    const receipt = data.get('receipt');
    await addDoc(collection(db, 'paymentReports'), {
      companyId: mountedProfile.companyId,
      companyName: mountedCompanyName,
      amount,
      currency: String(data.get('currency') ?? 'USD'),
      paidAt,
      method: String(data.get('method') ?? 'Transferencia'),
      reference: String(data.get('reference') ?? '').trim(),
      note: String(data.get('note') ?? '').trim(),
      receiptName: receipt instanceof File ? receipt.name : '',
      status: 'Pendiente',
      source: 'Cenit',
      reportedByUid: mountedProfile.uid,
      reportedByName: mountedProfile.name,
      createdAt: serverTimestamp(),
    });
    statusMessage = { text: 'Pago registrado. Queda pendiente de verificación por Vendors, S.A.', tone: 'success' };
    openPanel = null;
  } catch (error) {
    statusMessage = { text: error instanceof Error ? error.message : 'No se pudo registrar el pago.', tone: 'error' };
  } finally {
    saving = false;
    render(root);
  }
}

async function submitRequest(form: HTMLFormElement, root: HTMLElement) {
  if (!mountedProfile) return;
  const data = new FormData(form);
  const subject = String(data.get('subject') ?? '').trim();
  const message = String(data.get('message') ?? '').trim();
  const type = String(data.get('type') ?? 'Consulta');
  if (!subject || message.length < 10) {
    statusMessage = { text: 'Completa el asunto y un detalle de al menos 10 caracteres.', tone: 'error' };
    render(root);
    return;
  }
  saving = true;
  render(root);
  try {
    await addDoc(collection(db, 'paymentRequests'), {
      companyId: mountedProfile.companyId,
      companyName: mountedCompanyName,
      type: (REQUEST_TYPES as string[]).includes(type) ? type : 'Consulta',
      subject,
      message,
      requestedDate: String(data.get('requestedDate') ?? ''),
      status: 'Pendiente',
      createdByUid: mountedProfile.uid,
      createdByName: mountedProfile.name,
      createdAt: serverTimestamp(),
    });
    statusMessage = { text: 'Solicitud enviada. El equipo de cartera te contactará.', tone: 'success' };
    requestDraft = { type: 'Consulta', subject: '', message: '' };
    openPanel = null;
  } catch (error) {
    statusMessage = { text: error instanceof Error ? error.message : 'No se pudo enviar la solicitud.', tone: 'error' };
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
      const plan = planId && (PLAN_IDS as string[]).includes(planId)
        ? PLAN_CATALOG[planId as keyof typeof PLAN_CATALOG]
        : null;
      requestDraft = {
        type: REQUEST_TYPES.includes(type) ? type : 'Consulta',
        subject: plan && planId ? `Cambio al plan ${plan.name}` : type === 'Prórroga' ? 'Solicitud de prórroga' : '',
        message: plan && planId ? `Quisiera cambiar al plan ${plan.name} (${formatMoney(plan.price)}/mes).` : '',
      };
      openPanel = 'request';
    } else if (action === 'close') {
      openPanel = null;
    }
    statusMessage = null;
    render(root);
  });

  root.addEventListener('submit', (event) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    if (form.dataset.paymentsForm !== 'payment' && form.dataset.paymentsForm !== 'request') return;
    event.preventDefault();
    if (form.dataset.paymentsForm === 'payment') void submitPayment(form, root);
    else void submitRequest(form, root);
  });
}

export function renderPaymentsView(_profile: UserProfile, _companyName: string) {
  return '<div class="payments-portal" data-payments-root><section class="payments-card"><p class="payments-empty">Cargando el portal de pagos…</p></section></div>';
}

export function mountPaymentsView(profile: UserProfile, companyName: string) {
  const root = document.querySelector<HTMLElement>('[data-payments-root]');
  if (!root) return;

  if (mountedProfile?.companyId !== profile.companyId) {
    payments = [];
    requests = [];
    subscription = { companyId: profile.companyId, planId: DEFAULT_PLAN, dueDate: nextDueDate(), updatedAt: null };
    openPanel = null;
    statusMessage = null;
    loading = true;
    loadError = '';
  }
  mountedProfile = profile;
  mountedCompanyName = companyName;

  unsubscribers.forEach((unsubscribe) => unsubscribe());
  unsubscribers = [];
  const stillMounted = () => root.isConnected;

  unsubscribers.push(onSnapshot(
    query(collection(db, 'paymentReports'), where('companyId', '==', profile.companyId)),
    (snapshot) => {
      if (!stillMounted()) return;
      payments = snapshot.docs
        .map((item) => paymentFromDoc(item.id, item.data() as Record<string, unknown>))
        .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
      loading = false;
      render(root);
    },
    (error) => {
      if (!stillMounted()) return;
      loadError = error.message;
      loading = false;
      render(root);
    },
  ));

  unsubscribers.push(onSnapshot(
    query(collection(db, 'paymentRequests'), where('companyId', '==', profile.companyId)),
    (snapshot) => {
      if (!stillMounted()) return;
      requests = snapshot.docs
        .map((item) => requestFromDoc(item.id, item.data() as Record<string, unknown>))
        .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
      render(root);
    },
    (error) => {
      if (!stillMounted()) return;
      loadError = error.message;
      render(root);
    },
  ));

  unsubscribers.push(onSnapshot(
    doc(db, 'paymentSubscriptions', profile.companyId),
    (snapshot) => {
      if (!stillMounted()) return;
      subscription = snapshot.exists()
        ? subscriptionFromDoc(snapshot.id, snapshot.data() as Record<string, unknown>)
        : { companyId: profile.companyId, planId: DEFAULT_PLAN, dueDate: nextDueDate(), updatedAt: null };
      render(root);
    },
    (error) => {
      if (!stillMounted()) return;
      loadError = error.message;
      render(root);
    },
  ));

  if (root.dataset.bound !== 'true') {
    bind(root);
    root.dataset.bound = 'true';
  }
  render(root);
}
