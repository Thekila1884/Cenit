import { formatDate, formatMoney, timestampMillis } from './payments-shared';

export const SERVICE_APPS = ['Cenit', 'FacturaPro', 'Nexo', 'SGC', 'Otro'] as const;
export type ServiceApp = (typeof SERVICE_APPS)[number];

export const CONTRACT_STATUSES = ['Borrador', 'Enviado', 'Activo', 'Finalizado', 'Cancelado'] as const;
export type ContractStatus = (typeof CONTRACT_STATUSES)[number];

export const INVOICE_STATUSES = ['Pendiente', 'Pagada', 'Vencida', 'Anulada'] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

export const BILLING_CYCLES = ['Mensual', 'Anual'] as const;
export type BillingCycle = (typeof BILLING_CYCLES)[number];

export interface ServiceContract {
  id: string;
  companyId: string;
  companyName: string;
  app: ServiceApp;
  title: string;
  amount: number;
  currency: string;
  billingCycle: BillingCycle;
  startDate: string;
  endDate: string;
  status: ContractStatus;
  description: string;
  clauses: string;
  clientEmail: string;
  createdAt: number | null;
  updatedAt: number | null;
  createdByUid: string;
  createdByName: string;
  sentAt: number | null;
  sentTo: string;
}

export interface ContractInvoice {
  id: string;
  contractId: string;
  companyId: string;
  companyName: string;
  invoiceNumber: string;
  period: string;
  amount: number;
  currency: string;
  issueDate: string;
  dueDate: string;
  status: InvoiceStatus;
  paidAt: number | null;
  notes: string;
  createdAt: number | null;
  updatedAt: number | null;
  createdByUid: string;
  createdByName: string;
}

export function contractStatusTone(status: ContractStatus) {
  return status === 'Activo' ? 'green'
    : status === 'Enviado' ? 'blue'
      : status === 'Borrador' ? 'amber'
        : status === 'Cancelado' ? 'red' : 'neutral';
}

export function invoiceStatusTone(status: InvoiceStatus) {
  return status === 'Pagada' ? 'green'
    : status === 'Pendiente' ? 'amber'
      : status === 'Vencida' ? 'red' : 'neutral';
}

function isContractStatus(value: unknown): value is ContractStatus {
  return typeof value === 'string' && (CONTRACT_STATUSES as readonly string[]).includes(value);
}

function isInvoiceStatus(value: unknown): value is InvoiceStatus {
  return typeof value === 'string' && (INVOICE_STATUSES as readonly string[]).includes(value);
}

function isServiceApp(value: unknown): value is ServiceApp {
  return typeof value === 'string' && (SERVICE_APPS as readonly string[]).includes(value);
}

export function contractFromDoc(id: string, data: Record<string, unknown>): ServiceContract {
  return {
    id,
    companyId: String(data.companyId ?? ''),
    companyName: String(data.companyName ?? ''),
    app: isServiceApp(data.app) ? data.app : 'Otro',
    title: String(data.title ?? ''),
    amount: Number(data.amount) || 0,
    currency: String(data.currency ?? 'USD'),
    billingCycle: data.billingCycle === 'Anual' ? 'Anual' : 'Mensual',
    startDate: String(data.startDate ?? ''),
    endDate: String(data.endDate ?? ''),
    status: isContractStatus(data.status) ? data.status : 'Borrador',
    description: String(data.description ?? ''),
    clauses: String(data.clauses ?? ''),
    clientEmail: String(data.clientEmail ?? ''),
    createdAt: timestampMillis(data.createdAt),
    updatedAt: timestampMillis(data.updatedAt),
    createdByUid: String(data.createdByUid ?? ''),
    createdByName: String(data.createdByName ?? ''),
    sentAt: timestampMillis(data.sentAt),
    sentTo: String(data.sentTo ?? ''),
  };
}

export function invoiceFromDoc(id: string, data: Record<string, unknown>): ContractInvoice {
  return {
    id,
    contractId: String(data.contractId ?? ''),
    companyId: String(data.companyId ?? ''),
    companyName: String(data.companyName ?? ''),
    invoiceNumber: String(data.invoiceNumber ?? ''),
    period: String(data.period ?? ''),
    amount: Number(data.amount) || 0,
    currency: String(data.currency ?? 'USD'),
    issueDate: String(data.issueDate ?? ''),
    dueDate: String(data.dueDate ?? ''),
    status: isInvoiceStatus(data.status) ? data.status : 'Pendiente',
    paidAt: timestampMillis(data.paidAt),
    notes: String(data.notes ?? ''),
    createdAt: timestampMillis(data.createdAt),
    updatedAt: timestampMillis(data.updatedAt),
    createdByUid: String(data.createdByUid ?? ''),
    createdByName: String(data.createdByName ?? ''),
  };
}

export function invoiceNumberFor(date = new Date()) {
  const stamp = `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}`;
  return `FAC-${stamp}-${String(date.getTime()).slice(-5)}`;
}

export function currentPeriod() {
  return new Date().toISOString().slice(0, 7);
}

export function addDaysIso(days: number) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return date.toISOString().slice(0, 10);
}

export function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

export { formatDate, formatMoney };
