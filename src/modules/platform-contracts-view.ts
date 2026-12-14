import {
  addDoc,
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db } from '../firebase';
import type { CompanySummary, UserProfile } from '../types';
import { escapeHtml } from './escape-html';
import { formatDateTime } from './payments-shared';
import {
  BILLING_CYCLES,
  SERVICE_APPS,
  addDaysIso,
  contractFromDoc,
  contractStatusTone,
  currentPeriod,
  formatDate,
  formatMoney,
  invoiceFromDoc,
  invoiceNumberFor,
  invoiceStatusTone,
  todayIso,
  type ContractInvoice,
  type ServiceContract,
} from './service-contracts-shared';

type Tab = 'contratos' | 'facturas';

let mountedProfile: UserProfile | null = null;
let mountedCompanies: CompanySummary[] = [];
let contracts: ServiceContract[] = [];
let invoices: ContractInvoice[] = [];
let unsubscribers: Unsubscribe[] = [];
let tab: Tab = 'contratos';
let createOpen = false;
let search = '';
let loading = true;
let loadError = '';
let saving = false;

const badge = (label: string, tone: string) => `<span class="payments-badge ${tone}">${escapeHtml(label)}</span>`;

function companyOptions() {
  const active = mountedCompanies.filter((company) => company.status === 'active');
  if (!active.length) return '<option value="">No hay empresas activas cargadas</option>';
  return active
    .map((company) => `<option value="${escapeHtml(company.companyId)}">${escapeHtml(company.name)} · ${escapeHtml(company.companyId)}</option>`)
    .join('');
}

function renderCreateForm() {
  return `
    <section class="payments-card payments-panel">
      <div class="payments-panel-heading"><h2>Nuevo contrato de servicio</h2><button class="icon-button" type="button" data-contracts-action="close-create" aria-label="Cerrar">×</button></div>
      <form data-contracts-form="create">
        <div class="payments-form-grid">
          <label>Empresa<select name="companyId" required>${companyOptions()}</select></label>
          <label>Servicio / app<select name="app">${SERVICE_APPS.map((app) => `<option>${app}</option>`).join('')}</select></label>
          <label>Título del contrato<input name="title" maxlength="120" required placeholder="Ej. Suscripción FacturaPro Profesional"></label>
          <label>Monto<input name="amount" type="number" min="0.01" step="0.01" required value="50"></label>
          <label>Moneda<select name="currency"><option>USD</option><option>COP</option><option>MXN</option><option>EUR</option></select></label>
          <label>Ciclo<select name="billingCycle">${BILLING_CYCLES.map((cycle) => `<option>${cycle}</option>`).join('')}</select></label>
          <label>Inicio<input name="startDate" type="date" required value="${todayIso()}"></label>
          <label>Fin (opcional)<input name="endDate" type="date"></label>
          <label>Correo del cliente (opcional)<input name="clientEmail" type="email" maxlength="254" placeholder="Si se deja vacío se usa el admin de la empresa"></label>
          <label class="span-2">Descripción<textarea name="description" rows="3" maxlength="2000" placeholder="Alcance del servicio contratado"></textarea></label>
          <label class="span-2">Condiciones / cláusulas<textarea name="clauses" rows="4" maxlength="4000" placeholder="Una condición por línea"></textarea></label>
        </div>
        <div class="payments-form-actions">
          <button class="button secondary" type="button" data-contracts-action="close-create">Cancelar</button>
          <button class="button primary" type="submit" ${saving ? 'disabled' : ''}>${saving ? 'Creando…' : 'Crear contrato'}</button>
        </div>
      </form>
    </section>`;
}

function filteredContracts() {
  const term = search.trim().toLowerCase();
  return contracts.filter((contract) => !term
    || contract.companyName.toLowerCase().includes(term)
    || contract.companyId.includes(term)
    || contract.title.toLowerCase().includes(term)
    || contract.app.toLowerCase().includes(term));
}

function filteredInvoices() {
  const term = search.trim().toLowerCase();
  return invoices.filter((invoice) => !term
    || invoice.companyName.toLowerCase().includes(term)
    || invoice.companyId.includes(term)
    || invoice.invoiceNumber.toLowerCase().includes(term)
    || invoice.period.includes(term));
}

function renderBody() {
  const body = document.querySelector<HTMLElement>('[data-contracts-body]');
  if (!body) return;

  const activeContracts = contracts.filter((contract) => contract.status === 'Activo');
  const pendingInvoices = invoices.filter((invoice) => invoice.status === 'Pendiente' || invoice.status === 'Vencida');
  const monthlyTotal = activeContracts.reduce((sum, contract) => sum + (contract.billingCycle === 'Anual' ? contract.amount / 12 : contract.amount), 0);
  const companiesWithContracts = new Set(contracts.map((contract) => contract.companyId)).size;

  const kpis = `
    <div class="payments-kpis">
      <div class="payments-kpi"><span>Contratos activos</span><strong>${activeContracts.length}</strong><small>de ${contracts.length} en total</small></div>
      <div class="payments-kpi"><span>Facturas pendientes</span><strong>${pendingInvoices.length}</strong><small>${formatMoney(pendingInvoices.reduce((sum, invoice) => sum + invoice.amount, 0))} por cobrar</small></div>
      <div class="payments-kpi"><span>Ingreso mensual activo</span><strong>${formatMoney(monthlyTotal)}</strong><small>contratos activos normalizados</small></div>
      <div class="payments-kpi"><span>Clientes con contrato</span><strong>${companiesWithContracts}</strong><small>empresas distintas</small></div>
    </div>`;

  let content = '';
  if (tab === 'contratos') {
    const list = filteredContracts();
    content = `
      <div class="payments-table-wrap"><table class="payments-table admin-table">
        <thead><tr><th>Empresa</th><th>Contrato</th><th>Servicio</th><th>Monto</th><th>Vigencia</th><th>Estado</th><th>Acciones</th></tr></thead>
        <tbody>${list.length === 0
          ? '<tr><td colspan="7" class="payments-empty-cell">No hay contratos creados.</td></tr>'
          : list.map((contract) => `
            <tr>
              <td><strong>${escapeHtml(contract.companyName)}</strong><br><small class="muted">${escapeHtml(contract.companyId)}</small></td>
              <td><strong>${escapeHtml(contract.title)}</strong><br><small class="muted">${escapeHtml(contract.description || '')}</small>${contract.sentTo ? `<br><small class="muted">Enviado a ${escapeHtml(contract.sentTo)}</small>` : ''}</td>
              <td>${escapeHtml(contract.app)}</td>
              <td class="strong">${formatMoney(contract.amount, contract.currency)}<br><small class="muted">/ ${contract.billingCycle === 'Anual' ? 'año' : 'mes'}</small></td>
              <td class="muted">${formatDate(contract.startDate)}${contract.endDate ? `<br>al ${formatDate(contract.endDate)}` : ''}</td>
              <td>${badge(contract.status, contractStatusTone(contract.status))}</td>
              <td class="admin-actions">
                <button class="button primary small" type="button" data-contracts-action="email" data-id="${contract.id}">Enviar por correo</button>
                <button class="button secondary small" type="button" data-contracts-action="invoice" data-id="${contract.id}">Factura</button>
                ${contract.status !== 'Activo' && contract.status !== 'Cancelado' ? `<button class="button secondary small" type="button" data-contracts-action="activate" data-id="${contract.id}">Activar</button>` : ''}
                ${contract.status !== 'Cancelado' ? `<button class="button secondary small" type="button" data-contracts-action="cancel" data-id="${contract.id}">Cancelar</button>` : ''}
              </td>
            </tr>`).join('')}
        </tbody>
      </table></div>`;
  } else {
    const list = filteredInvoices();
    content = `
      <div class="payments-table-wrap"><table class="payments-table admin-table">
        <thead><tr><th>Factura</th><th>Empresa</th><th>Período</th><th>Monto</th><th>Vence</th><th>Estado</th><th>Acciones</th></tr></thead>
        <tbody>${list.length === 0
          ? '<tr><td colspan="7" class="payments-empty-cell">No hay facturas generadas.</td></tr>'
          : list.map((invoice) => `
            <tr>
              <td><strong>${escapeHtml(invoice.invoiceNumber)}</strong><br><small class="muted">Emitida ${formatDate(invoice.issueDate)}</small></td>
              <td><strong>${escapeHtml(invoice.companyName)}</strong><br><small class="muted">${escapeHtml(invoice.companyId)}</small></td>
              <td>${escapeHtml(invoice.period)}</td>
              <td class="strong">${formatMoney(invoice.amount, invoice.currency)}</td>
              <td class="muted">${formatDate(invoice.dueDate)}</td>
              <td>${badge(invoice.status, invoiceStatusTone(invoice.status))}</td>
              <td class="admin-actions">${invoice.status === 'Pendiente' || invoice.status === 'Vencida'
                ? `<button class="button primary small" type="button" data-contracts-action="mark-paid" data-id="${invoice.id}">Marcar pagada</button>
                   <button class="button secondary small" type="button" data-contracts-action="void-invoice" data-id="${invoice.id}">Anular</button>`
                : `<small class="muted">${invoice.status === 'Pagada' && invoice.paidAt ? `Pagada ${formatDateTime(invoice.paidAt)}` : 'Sin acciones'}</small>`}</td>
            </tr>`).join('')}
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
        <h1>Contratos de clientes</h1>
        <p class="muted">Crea contratos para los clientes de tus apps, envíalos por correo y gestiona sus facturas.</p>
      </div>
      <div class="payments-actions">
        <button class="button primary" type="button" data-contracts-action="open-create"><span>＋</span> Nuevo contrato</button>
      </div>
    </header>
    ${loadError ? `<div class="notice error" role="alert">No se pudieron cargar los contratos: ${escapeHtml(loadError)}</div>` : ''}
    ${createOpen ? renderCreateForm() : ''}
    <div class="payments-admin-toolbar">
      <div class="payments-admin-tabs" role="tablist">
        ${([['contratos', 'Contratos'], ['facturas', 'Facturas']] as [Tab, string][]).map(([id, label]) => `<button type="button" class="${tab === id ? 'selected' : ''}" data-contracts-tab="${id}" role="tab" aria-selected="${tab === id}">${label}</button>`).join('')}
      </div>
      <input class="admin-input" type="search" placeholder="Buscar empresa, contrato o factura" value="${escapeHtml(search)}" data-contracts-search>
    </div>
    ${loading ? '<p class="payments-empty">Cargando contratos…</p>' : '<div data-contracts-body></div>'}`;
  renderBody();
}

async function sendContractEmail(contractId: string) {
  const user = auth.currentUser;
  if (!user) return window.alert('La sesión expiró. Vuelve a iniciar sesión.');
  const contract = contracts.find((item) => item.id === contractId);
  if (!contract) return;
  if (!window.confirm(`Se enviará el contrato "${contract.title}" al cliente por correo. ¿Continuar?`)) return;
  try {
    const idToken = await user.getIdToken();
    const response = await fetch('/api/contract-email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
      body: JSON.stringify({ contractId }),
    });
    const result = await response.json().catch(() => null);
    if (!response.ok) throw new Error(result?.error || 'No se pudo enviar el contrato.');
    window.alert(`Contrato enviado a ${result?.to ?? 'el cliente'}.`);
  } catch (error) {
    window.alert(error instanceof Error ? error.message : 'No se pudo enviar el contrato.');
  }
}

async function createInvoice(contractId: string) {
  const contract = contracts.find((item) => item.id === contractId);
  if (!contract || !mountedProfile) return;
  const period = window.prompt('Período de la factura (AAAA-MM):', currentPeriod());
  if (!period) return;
  if (!/^\d{4}-\d{2}$/.test(period.trim())) return window.alert('El período debe tener el formato AAAA-MM.');
  const amountText = window.prompt('Monto de la factura:', String(contract.amount));
  if (amountText === null) return;
  const amount = Number(amountText);
  if (!Number.isFinite(amount) || amount <= 0) return window.alert('El monto no es válido.');
  const dueDate = window.prompt('Fecha de vencimiento (AAAA-MM-DD):', addDaysIso(15));
  if (!dueDate) return;
  try {
    await addDoc(collection(db, 'contractInvoices'), {
      contractId: contract.id,
      companyId: contract.companyId,
      companyName: contract.companyName,
      invoiceNumber: invoiceNumberFor(),
      period: period.trim(),
      amount,
      currency: contract.currency,
      issueDate: todayIso(),
      dueDate: dueDate.trim(),
      status: 'Pendiente',
      paidAt: null,
      notes: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdByUid: mountedProfile.uid,
      createdByName: mountedProfile.name,
    });
  } catch (error) {
    window.alert(error instanceof Error ? error.message : 'No se pudo crear la factura.');
  }
}

function bind(root: HTMLElement) {
  root.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const tabButton = target.closest<HTMLElement>('[data-contracts-tab]');
    if (tabButton?.dataset.contractsTab) {
      tab = tabButton.dataset.contractsTab as Tab;
      renderShell(root);
      return;
    }
    const button = target.closest<HTMLElement>('[data-contracts-action]');
    if (!button) return;
    const action = button.dataset.contractsAction;
    const id = button.dataset.id;
    if (action === 'open-create') {
      createOpen = true;
      renderShell(root);
    } else if (action === 'close-create') {
      createOpen = false;
      renderShell(root);
    } else if (action === 'email' && id) {
      void sendContractEmail(id);
    } else if (action === 'invoice' && id) {
      void createInvoice(id);
    } else if (action === 'activate' && id) {
      void updateDoc(doc(db, 'serviceContracts', id), { status: 'Activo', updatedAt: serverTimestamp() });
    } else if (action === 'cancel' && id) {
      if (window.confirm('¿Cancelar este contrato? El cliente seguirá viendo su historial.')) {
        void updateDoc(doc(db, 'serviceContracts', id), { status: 'Cancelado', updatedAt: serverTimestamp() });
      }
    } else if (action === 'mark-paid' && id) {
      void updateDoc(doc(db, 'contractInvoices', id), { status: 'Pagada', paidAt: serverTimestamp(), updatedAt: serverTimestamp() });
    } else if (action === 'void-invoice' && id) {
      if (window.confirm('¿Anular esta factura?')) {
        void updateDoc(doc(db, 'contractInvoices', id), { status: 'Anulada', updatedAt: serverTimestamp() });
      }
    }
  });

  root.addEventListener('input', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement) || !target.matches('[data-contracts-search]')) return;
    search = target.value;
    renderBody();
    const input = root.querySelector<HTMLInputElement>('[data-contracts-search]');
    input?.focus();
    input?.setSelectionRange(search.length, search.length);
  });

  root.addEventListener('submit', (event) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement) || form.dataset.contractsForm !== 'create') return;
    event.preventDefault();
    if (!mountedProfile) return;
    const data = new FormData(form);
    const companyId = String(data.get('companyId') ?? '');
    const company = mountedCompanies.find((item) => item.companyId === companyId);
    const title = String(data.get('title') ?? '').trim();
    const amount = Number(data.get('amount'));
    if (!company || !title || !Number.isFinite(amount) || amount <= 0) {
      window.alert('Selecciona una empresa, escribe un título y un monto válido.');
      return;
    }
    saving = true;
    renderShell(root);
    void addDoc(collection(db, 'serviceContracts'), {
      companyId,
      companyName: company.name,
      app: String(data.get('app') ?? 'Cenit'),
      title,
      amount,
      currency: String(data.get('currency') ?? 'USD'),
      billingCycle: String(data.get('billingCycle') ?? 'Mensual'),
      startDate: String(data.get('startDate') ?? todayIso()),
      endDate: String(data.get('endDate') ?? ''),
      status: 'Borrador',
      description: String(data.get('description') ?? '').trim(),
      clauses: String(data.get('clauses') ?? '').trim(),
      clientEmail: String(data.get('clientEmail') ?? '').trim().toLowerCase(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdByUid: mountedProfile.uid,
      createdByName: mountedProfile.name,
      sentAt: null,
      sentTo: '',
    }).then(() => {
      saving = false;
      createOpen = false;
      renderShell(root);
    }).catch((error: unknown) => {
      saving = false;
      renderShell(root);
      window.alert(error instanceof Error ? error.message : 'No se pudo crear el contrato.');
    });
  });
}

export function renderPlatformContractsView() {
  return '<div class="payments-portal" data-platform-contracts-root><section class="payments-card"><p class="payments-empty">Cargando contratos…</p></section></div>';
}

export function mountPlatformContractsView(profile: UserProfile, companies: CompanySummary[]) {
  const root = document.querySelector<HTMLElement>('[data-platform-contracts-root]');
  if (!root) return;
  mountedProfile = profile;
  mountedCompanies = companies;
  unsubscribers.forEach((unsubscribe) => unsubscribe());
  unsubscribers = [];
  const stillMounted = () => root.isConnected;

  const handleError = (error: Error) => {
    if (!stillMounted()) return;
    loadError = error.message;
    loading = false;
    renderShell(root);
  };

  unsubscribers.push(onSnapshot(query(collection(db, 'serviceContracts'), limit(300)), (snapshot) => {
    if (!stillMounted()) return;
    contracts = snapshot.docs
      .map((item) => contractFromDoc(item.id, item.data() as Record<string, unknown>))
      .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
    loading = false;
    renderShell(root);
  }, handleError));

  unsubscribers.push(onSnapshot(query(collection(db, 'contractInvoices'), limit(500)), (snapshot) => {
    if (!stillMounted()) return;
    invoices = snapshot.docs
      .map((item) => invoiceFromDoc(item.id, item.data() as Record<string, unknown>))
      .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
    renderBody();
  }, handleError));

  if (root.dataset.bound !== 'true') {
    bind(root);
    root.dataset.bound = 'true';
  }
  renderShell(root);
}
