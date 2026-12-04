import type { Timestamp } from 'firebase/firestore';

export type Role = 'admin' | 'agent' | 'user';
export type TicketStatus = 'abierto' | 'progreso' | 'revision' | 'resuelto' | 'anulado';
export type Priority = 'baja' | 'media' | 'alta' | 'critica';

export interface UserProfile {
  uid: string;
  companyId: string;
  name: string;
  email: string;
  department: string;
  role: Role;
  active: boolean;
  createdAt?: Timestamp | string | null;
  deletedAt?: Timestamp | string | null;
  deletedBy?: string;
  lastDeactivatedAt?: Timestamp | string | null;
  lastDeactivatedBy?: string;
  lastReactivatedAt?: Timestamp | string | null;
  lastSignInAt?: string | null;
  mfaEnabled?: boolean;
  mfaEnrolledAt?: Timestamp | null;
}

export interface CompanySummary {
  companyId: string;
  name: string;
  status: 'active' | 'paused' | 'deleted';
  createdAt: number | null;
}

export type NotificationEvent = 'newTicket' | 'newComment' | 'assignment' | 'statusChange' | 'errorReport';
export type NotificationChannel = 'email' | 'inApp';
export type NotificationRole = 'admin' | 'agent' | 'user';

export interface NotificationPreference {
  events: Record<NotificationEvent, boolean>;
  channels: Record<NotificationChannel, boolean>;
}

export interface AdditionalNotificationRecipients extends NotificationPreference {
  userIds: string[];
  emails: string[];
}

export interface CompanyNotificationSettings {
  roles: Record<NotificationRole, NotificationPreference>;
  additionalRecipients: AdditionalNotificationRecipients;
}

export interface UserNotification {
  id: string;
  companyId: string;
  eventType: NotificationEvent;
  title: string;
  message: string;
  relatedRecordId: string;
  read: boolean;
  createdAt: Timestamp | null;
}

export interface Ticket {
  id: string;
  companyId: string;
  companyCode?: string;
  ticketNumber?: number;
  title: string;
  description: string;
  category: string;
  categoryType?: string;
  issue?: string;
  priority: Priority;
  status: TicketStatus;
  createdBy: string;
  createdByName: string;
  assignedTo: string | null;
  assignedToIds?: string[];
  assignedTeamIds?: string[];
  linkedAssetId?: string | null;
  cancelledAt?: Timestamp | null;
  cancelledByUid?: string;
  cancelledByName?: string;
  cancellationReason?: string;
  createdAt: Timestamp | null;
  dueDate: string;
  updatedAt: Timestamp | null;
  closedAt: Timestamp | null;
}

export interface TicketTypeOption {
  name: string;
  issues: string[];
}

export interface TicketCategoryOption {
  name: string;
  types: TicketTypeOption[];
}

export type TicketCategoryMap = Record<string, Record<string, string[]>>;

export interface TicketTeam {
  id: string;
  name: string;
  memberIds: string[];
}

export interface TicketRoutingRule {
  teamIds: string[];
  userIds: string[];
}

export type TicketRoutingMap = Record<string, Record<string, Record<string, TicketRoutingRule>>>;

export type InventoryStatus = 'available' | 'assigned' | 'maintenance' | 'repair' | 'retired' | 'lost';
export type InventoryArchiveFilter = 'active' | 'archived' | 'all';
export type InventorySpecificationType = 'text' | 'number' | 'date' | 'checkbox';

export interface InventorySpecificationField {
  name: string;
  type: InventorySpecificationType;
}

export interface InventoryAsset {
  id: string;
  assetTag: string;
  name: string;
  categoryId: string;
  categoryName: string;
  manufacturer: string;
  model: string;
  serialNumber: string;
  status: InventoryStatus;
  assignedToUid: string | null;
  assignedToName: string | null;
  locationId: string;
  locationName: string;
  purchaseDate: string;
  lastMaintenanceDate: string;
  lastInspectionDate: string;
  notes: string;
  specifications: Record<string, string>;
  specificationTypes?: Record<string, InventorySpecificationType>;
  attachments?: InventoryAttachment[];
  createdByUid: string;
  createdByName: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
  archivedAt?: Timestamp | null;
  archivedByUid?: string;
  archivedByName?: string;
  archiveReason?: string;
  archiveEventId?: string;
  restoreEventId?: string;
  latestEquipmentContractId?: string;
}

export interface InventoryCategory {
  id: string;
  name: string;
  description: string;
  specificationFields: InventorySpecificationField[];
  active: boolean;
}

export interface InventoryLocation {
  id: string;
  name: string;
  description: string;
  active: boolean;
}

export interface InventoryHistoryEntry {
  id: string;
  type: 'created' | 'updated' | 'maintenance' | 'inspection' | 'category' | 'archived' | 'restored' | 'delivery';
  description: string;
  contractId?: string;
  attachments?: InventoryAttachment[];
  actorUid: string;
  actorName: string;
  createdAt: Timestamp | null;
}

export type EquipmentCondition = 'new' | 'good' | 'fair' | 'damaged';

export interface EquipmentContractDraft {
  companyId: string;
  companyName: string;
  contractNumber: string;
  assetId: string;
  assetTag: string;
  assetName: string;
  categoryName: string;
  manufacturer: string;
  model: string;
  serialNumber: string;
  specifications: Record<string, string>;
  recipientUid: string;
  recipientName: string;
  recipientEmail: string;
  recipientDepartment: string;
  previousRecipientUid: string | null;
  previousRecipientName: string | null;
  deliveredByUid: string;
  deliveredByName: string;
  condition: EquipmentCondition;
  accessories: string;
  observations: string;
  clauses: string;
  preparedAt: Date;
}

export interface EquipmentContract extends Omit<EquipmentContractDraft, 'preparedAt'> {
  id: string;
  historyEntryId: string;
  recipientSignature: string;
  delivererSignature: string;
  deliveredAt: Timestamp | null;
}

export interface TicketComment {
  id: string;
  authorId: string;
  authorName: string;
  text: string;
  attachments?: TicketAttachment[];
  createdAt: Timestamp | null;
}

export interface TicketAttachment {
  path: string;
  name: string;
  contentType: string;
  size: number;
}

export type InventoryAttachment = TicketAttachment;

export interface ErrorReport {
  id: string;
  companyId: string;
  companyName?: string;
  description: string;
  solution?: string;
  attachments?: TicketAttachment[];
  reporterEmail: string | null;
  reporterUid: string | null;
  route: string;
  createdAt: Timestamp | null;
  emailStatus: 'sending' | 'sent' | 'failed';
  reviewStatus: 'pending' | 'reviewed';
}

export const STATUS_LABELS: Record<TicketStatus, string> = {
  abierto: 'Abierto',
  progreso: 'En progreso',
  revision: 'En revisión',
  resuelto: 'Resuelto',
  anulado: 'Anulado',
};

export const PRIORITY_LABELS: Record<Priority, string> = {
  baja: 'Baja',
  media: 'Media',
  alta: 'Alta',
  critica: 'Crítica',
};

export const DEFAULT_TICKET_CATEGORIES: TicketCategoryOption[] = [
  {
    name: 'Periféricos',
    types: [
      { name: 'Mouse', issues: ['Dañado', 'Sin batería', 'No funciona'] },
      { name: 'Teclado', issues: ['Dañado', 'No funciona', 'Teclas no responden'] },
      { name: 'Monitor', issues: ['Dañado', 'Sin señal', 'No enciende'] },
    ],
  },
  { name: 'Soporte TI', types: [{ name: 'General', issues: ['No funciona', 'Error', 'Otro'] }] },
  { name: 'Infraestructura', types: [{ name: 'General', issues: ['Sin conexión', 'Intermitente', 'Otro'] }] },
  { name: 'Recursos humanos', types: [{ name: 'General', issues: ['Consulta', 'Actualización', 'Otro'] }] },
  { name: 'Finanzas', types: [{ name: 'General', issues: ['Consulta', 'Otro'] }] },
  { name: 'Mantenimiento', types: [{ name: 'General', issues: ['Dañado', 'No funciona', 'Otro'] }] },
  { name: 'Otro', types: [{ name: 'General', issues: ['Otro'] }] },
];
