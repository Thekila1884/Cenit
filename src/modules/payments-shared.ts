export type PlanId = 'basico' | 'profesional' | 'empresarial';
export type PaymentStatus = 'Pendiente' | 'Aprobado' | 'Rechazado';
export type RequestStatus = 'Pendiente' | 'En revisión' | 'Aprobada' | 'Rechazada';
export type RequestType = 'Consulta' | 'Cambio de plan' | 'Prórroga' | 'Otro';

export interface PlanDetails {
  name: string;
  price: number;
  users: string;
  scope: string;
  support: string;
  features: string[];
}

export const PLAN_IDS: PlanId[] = ['basico', 'profesional', 'empresarial'];

export const PLAN_CATALOG: Record<PlanId, PlanDetails> = {
  basico: {
    name: 'Básico',
    price: 25,
    users: '1–3 usuarios',
    scope: 'El orden esencial para comenzar a atender solicitudes.',
    support: 'Correo',
    features: ['Registro centralizado de solicitudes', 'Seguimiento de estado y fecha límite', 'Comentarios en cada ticket'],
  },
  profesional: {
    name: 'Profesional',
    price: 50,
    users: '5–10 usuarios',
    scope: 'Coordinación clara para equipos de soporte en crecimiento.',
    support: 'WhatsApp y correo',
    features: ['Todo lo incluido en Básico', 'Cola compartida y asignación a agentes', 'Gestión de prioridades y actividad'],
  },
  empresarial: {
    name: 'Empresarial',
    price: 100,
    users: '20 usuarios o más',
    scope: 'Control de acceso y seguimiento para equipos amplios.',
    support: 'Prioritario',
    features: ['Todo lo incluido en Profesional', 'Roles de administrador, agente y solicitante', 'Gestión centralizada de los tickets'],
  },
};

export const DEFAULT_PLAN: PlanId = 'profesional';
export const CURRENCIES = ['USD', 'COP', 'MXN', 'EUR'];
export const METHODS = ['Transferencia', 'Tarjeta', 'Efectivo', 'Yappy', 'Otro'];
export const REQUEST_TYPES: RequestType[] = ['Consulta', 'Cambio de plan', 'Prórroga', 'Otro'];

export interface PaymentRecord {
  id: string;
  companyId: string;
  companyName: string;
  amount: number;
  currency: string;
  paidAt: string;
  method: string;
  reference: string;
  note: string;
  receiptName: string;
  status: PaymentStatus;
  source: string;
  reportedByUid: string;
  reportedByName: string;
  createdAt: number | null;
  reviewedAt?: number | null;
  reviewedByUid?: string;
  reviewedByName?: string;
  reviewNote?: string;
}

export interface PaymentRequest {
  id: string;
  companyId: string;
  companyName: string;
  type: RequestType;
  subject: string;
  message: string;
  requestedDate: string;
  status: RequestStatus;
  createdByUid: string;
  createdByName: string;
  createdAt: number | null;
  responseNote?: string;
  respondedAt?: number | null;
  respondedByUid?: string;
  respondedByName?: string;
}

export interface SubscriptionInfo {
  companyId: string;
  planId: PlanId;
  dueDate: string;
  updatedAt: number | null;
}

export function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

export function nextDueDate() {
  const date = new Date();
  date.setMonth(date.getMonth() + 1, 1);
  return date.toISOString().slice(0, 10);
}

export function timestampMillis(value: unknown): number | null {
  if (!value) return null;
  if (typeof value === 'number') return value;
  if (typeof value === 'object' && value !== null && 'toMillis' in value
    && typeof (value as { toMillis: () => number }).toMillis === 'function') {
    return (value as { toMillis: () => number }).toMillis();
  }
  if (typeof value === 'object' && value !== null && 'seconds' in value) {
    return Number((value as { seconds: number }).seconds) * 1000;
  }
  return null;
}

export function formatMoney(amount: number, currency = 'USD') {
  try {
    return new Intl.NumberFormat('es-PA', { style: 'currency', currency, maximumFractionDigits: 2 }).format(Number(amount) || 0);
  } catch {
    return `$${(Number(amount) || 0).toFixed(2)}`;
  }
}

export function formatDate(value: string) {
  if (!value) return '—';
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('es', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function formatDateTime(value: number | null) {
  if (!value) return '—';
  return new Date(value).toLocaleString('es', { dateStyle: 'medium', timeStyle: 'short' });
}

export function planName(planId: PlanId) {
  return PLAN_CATALOG[planId]?.name ?? PLAN_CATALOG[DEFAULT_PLAN].name;
}

export function isPlanId(value: unknown): value is PlanId {
  return typeof value === 'string' && (PLAN_IDS as string[]).includes(value);
}

export function subscriptionFromDoc(id: string, data: Record<string, unknown>): SubscriptionInfo {
  return {
    companyId: id,
    planId: isPlanId(data.planId) ? data.planId : DEFAULT_PLAN,
    dueDate: typeof data.dueDate === 'string' && data.dueDate ? data.dueDate : nextDueDate(),
    updatedAt: timestampMillis(data.updatedAt),
  };
}

export function subscriptionStatus(subscription: SubscriptionInfo, payments: PaymentRecord[]) {
  if (subscription.dueDate < todayIso()) return { label: 'Vencido', tone: 'red' as const };
  if (payments.some((payment) => payment.status === 'Pendiente')) {
    return { label: 'Pago en verificación', tone: 'amber' as const };
  }
  return { label: 'Al día', tone: 'green' as const };
}

export function paymentFromDoc(id: string, data: Record<string, unknown>): PaymentRecord {
  const validStatus = data.status === 'Aprobado' || data.status === 'Rechazado' ? data.status : 'Pendiente';
  return {
    id,
    companyId: String(data.companyId ?? ''),
    companyName: String(data.companyName ?? ''),
    amount: Number(data.amount) || 0,
    currency: String(data.currency ?? 'USD'),
    paidAt: String(data.paidAt ?? ''),
    method: String(data.method ?? ''),
    reference: String(data.reference ?? ''),
    note: String(data.note ?? ''),
    receiptName: String(data.receiptName ?? ''),
    status: validStatus,
    source: String(data.source ?? 'Cenit'),
    reportedByUid: String(data.reportedByUid ?? ''),
    reportedByName: String(data.reportedByName ?? ''),
    createdAt: timestampMillis(data.createdAt),
    reviewedAt: timestampMillis(data.reviewedAt),
    reviewedByUid: typeof data.reviewedByUid === 'string' ? data.reviewedByUid : '',
    reviewedByName: typeof data.reviewedByName === 'string' ? data.reviewedByName : '',
    reviewNote: typeof data.reviewNote === 'string' ? data.reviewNote : '',
  };
}

export function requestFromDoc(id: string, data: Record<string, unknown>): PaymentRequest {
  const status = data.status === 'Aprobada' || data.status === 'Rechazada' || data.status === 'En revisión'
    ? data.status
    : 'Pendiente';
  const type = (REQUEST_TYPES as string[]).includes(String(data.type)) ? data.type as RequestType : 'Consulta';
  return {
    id,
    companyId: String(data.companyId ?? ''),
    companyName: String(data.companyName ?? ''),
    type,
    subject: String(data.subject ?? ''),
    message: String(data.message ?? ''),
    requestedDate: String(data.requestedDate ?? ''),
    status,
    createdByUid: String(data.createdByUid ?? ''),
    createdByName: String(data.createdByName ?? ''),
    createdAt: timestampMillis(data.createdAt),
    responseNote: typeof data.responseNote === 'string' ? data.responseNote : '',
    respondedAt: timestampMillis(data.respondedAt),
    respondedByUid: typeof data.respondedByUid === 'string' ? data.respondedByUid : '',
    respondedByName: typeof data.respondedByName === 'string' ? data.respondedByName : '',
  };
}
