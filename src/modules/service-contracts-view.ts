import { collection, onSnapshot, query, where, type Unsubscribe } from 'firebase/firestore';
import { db } from '../firebase';
import type { UserProfile } from '../types';
import { escapeHtml } from './escape-html';
import {
  contractFromDoc,
  contractStatusTone,
  formatDate,
  formatMoney,
  invoiceFromDoc,
  invoiceStatusTone,
  type ContractInvoice,
  type ServiceContract,
} from './service-contracts-shared';

let contracts: ServiceContract[] = [];
let invoices: ContractInvoice[] = [];
let unsubscribers: Unsubscribe[] = [];
let loading = true;
let loadError = '';

const badge = (label: string, tone: string) => `<span class="payments-badge ${tone}">${escapeHtml(label)}</span>`;

function renderInvoicesTable(rows: ContractInvoice[], contractTitle: (id: string) => string) {
  if (!rows.length) return '<p class="payments-empty">Sin facturas registradas.</p>';
  return `
    <div class="payments-table-wrap"><table class="payments-table">
      <thead><tr><th>Factura</th><th>Contrato</th><th>Período</th><th>Monto</th><th>Emitida</th><th>Vence</th><th>Estado</th></tr></thead>
      <tbody>${rows.map((invoice) => `
        <tr>
          <td class="strong">${escapeHtml(invoice.invoiceNumber)}</td>
          <td class="muted">${escapeHtml(contractTitle(invoice.contractId))}</td>
          <td>${escapeHtml(invoice.period)}</td>
          <td class="strong">${formatMoney(invoice.amount, invoice.currency)}</td>
          <td class="muted">${formatDate(invoice.issueDate)}</td>
          <td class="muted">${formatDate(invoice.dueDate)}</td>
          <td>${badge(invoice.status, invoiceStatusTone(invoice.status))}</td>
        </tr>`).join('')}</tbody>
    </table></div>`;
}

function renderPortal() {
  const activeContracts = contracts.filter((contract) => contract.status === 'Activo' || contract.status === 'Enviado');
  const pendingInvoices = invoices.filter((invoice) => invoice.status === 'Pendiente' || invoice.status === 'Vencida');
  const pendingTotal = pendingInvoices.reduce((sum, invoice) => sum + invoice.amount, 0);
  const titleFor = (contractId: string) => contracts.find((contract) => contract.id === contractId)?.title ?? 'Contrato';

  return `
    <header class="payments-heading">
      <div>
        <p class="eyebrow">SERVICIOS Y FACTURACIÓN</p>
        <h1>Mis contratos</h1>
        <p class="muted">Consulta los contratos de tus servicios y las facturas asociadas, en tiempo real.</p>
      </div>
      <div class="payments-actions"><span class="payments-badge blue">● Tiempo real</span></div>
    </header>

    ${loadError ? `<div class="notice error" role="alert">No se pudieron cargar tus contratos: ${escapeHtml(loadError)}</div>` : ''}

    <section class="payments-card payments-summary">
      <div class="payments-summary-main">
        <div>
          <p class="payments-label">Resumen de tu cuenta</p>
          <p class="payments-plan-name">${activeContracts.length} contrato(s) vigente(s)</p>
          <p class="muted">${pendingInvoices.length} factura(s) pendiente(s) · ${formatMoney(pendingTotal)} por pagar</p>
        </div>
        <div class="payments-summary-badges">
          ${badge(pendingInvoices.length ? 'Pago pendiente' : 'Al día', pendingInvoices.length ? 'amber' : 'green')}
        </div>
      </div>
    </section>

    ${loading
      ? '<section class="payments-card"><p class="payments-empty">Cargando tus contratos…</p></section>'
      : contracts.length === 0
        ? '<section class="payments-card"><p class="payments-empty">Todavía no tienes contratos registrados. Cuando tu asesor cree uno, aparecerá aquí.</p></section>'
        : `<div class="contract-grid">${contracts.map((contract) => {
          const ownInvoices = invoices.filter((invoice) => invoice.contractId === contract.id);
          return `
            <article class="payments-card contract-card">
              <div class="contract-card-head">
                <div>
                  <p class="payments-plan-users">${escapeHtml(contract.app)}</p>
                  <h2>${escapeHtml(contract.title)}</h2>
                </div>
                ${badge(contract.status, contractStatusTone(contract.status))}
              </div>
              <p class="contract-amount">${formatMoney(contract.amount, contract.currency)} <span>/ ${contract.billingCycle === 'Anual' ? 'año' : 'mes'}</span></p>
              <dl class="contract-meta">
                <div><dt>Vigencia</dt><dd>${formatDate(contract.startDate)}${contract.endDate ? ` al ${formatDate(contract.endDate)}` : ' en adelante'}</dd></div>
                <div><dt>Facturas</dt><dd>${ownInvoices.length} registrada(s)</dd></div>
                ${contract.sentTo ? `<div><dt>Enviado a</dt><dd>${escapeHtml(contract.sentTo)}</dd></div>` : ''}
              </dl>
              ${contract.description ? `<p class="contract-description">${escapeHtml(contract.description)}</p>` : ''}
              ${contract.clauses ? `<details class="contract-clauses"><summary>Condiciones del contrato</summary><p>${escapeHtml(contract.clauses)}</p></details>` : ''}
              <div class="contract-invoices">
                <h3>Facturas del contrato</h3>
                ${renderInvoicesTable(ownInvoices, titleFor)}
              </div>
            </article>`;
        }).join('')}</div>`}

    <section class="payments-card">
      <div class="payments-card-heading"><h2>Todas mis facturas</h2><span class="muted">${invoices.length} en total</span></div>
      ${loading ? '<p class="payments-empty">Cargando…</p>' : renderInvoicesTable(invoices, titleFor)}
    </section>

    <p class="payments-note">¿Dudas sobre un contrato o una factura? Escribe a <a href="mailto:soporte@vendedores.site">soporte@vendedores.site</a> o visita <a href="https://www.vendedores.site/" target="_blank" rel="noopener noreferrer">Vendedores.site</a>.</p>`;
}

export function renderServiceContractsView(_profile: UserProfile) {
  return '<div class="payments-portal" data-service-contracts-root><section class="payments-card"><p class="payments-empty">Cargando tus contratos…</p></section></div>';
}

export function mountServiceContractsView(profile: UserProfile) {
  contracts = [];
  invoices = [];
  loading = true;
  loadError = '';
  unsubscribers.forEach((unsubscribe) => unsubscribe());
  unsubscribers = [];

  const root = document.querySelector<HTMLElement>('[data-service-contracts-root]');
  if (!root) return;
  const render = () => { root.innerHTML = renderPortal(); };
  const stillMounted = () => root.isConnected;

  unsubscribers.push(onSnapshot(
    query(collection(db, 'serviceContracts'), where('companyId', '==', profile.companyId)),
    (snapshot) => {
      if (!stillMounted()) return;
      contracts = snapshot.docs
        .map((item) => contractFromDoc(item.id, item.data() as Record<string, unknown>))
        .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
      loading = false;
      render();
    },
    (error) => {
      if (!stillMounted()) return;
      loadError = error.message;
      loading = false;
      render();
    },
  ));

  unsubscribers.push(onSnapshot(
    query(collection(db, 'contractInvoices'), where('companyId', '==', profile.companyId)),
    (snapshot) => {
      if (!stillMounted()) return;
      invoices = snapshot.docs
        .map((item) => invoiceFromDoc(item.id, item.data() as Record<string, unknown>))
        .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
      render();
    },
    (error) => {
      if (!stillMounted()) return;
      loadError = error.message;
      render();
    },
  ));

  render();
}
