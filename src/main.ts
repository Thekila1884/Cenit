import './styles.css';
import {
  EmailAuthProvider,
  onIdTokenChanged,
  reauthenticateWithCredential,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithCustomToken,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteField,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, configurationError, db } from './firebase';
import { supabaseStorage, supabaseStorageBucket } from './supabase';
import {
  renderAdminEmailVerificationView,
  renderAdminMfaEnrollmentView,
  renderLoginView,
  renderMfaChallengeView,
} from './modules/auth-view';
import { escapeHtml } from './modules/escape-html';
import { renderHomeView } from './modules/home-view';
import { renderCompanies } from './modules/companies-view';
import { buildCompanyContractsCsv, buildCompanyInventoryCsv } from './modules/company-panel-export';
import {
  renderCompanyPanelPreview,
  type CompanyPanelAsset,
  type CompanyPanelContract,
  type CompanyPanelSnapshot,
  type CompanyPanelTicket,
  type CompanyPanelUser,
} from './modules/company-panel-view';
import { renderNotifications } from './modules/notifications-view';
import { mountPaymentsView, renderPaymentsView } from './modules/payments-view';
import { mountPlatformPaymentsView, renderPlatformPaymentsView } from './modules/platform-payments-view';
import { mountServiceContractsView, renderServiceContractsView } from './modules/service-contracts-view';
import { mountPlatformContractsView, renderPlatformContractsView } from './modules/platform-contracts-view';
import { getConsoleErrorSnapshot, installConsoleErrorCapture } from './modules/console-error-capture';
import {
  renderEquipmentContractForm,
  renderEquipmentContractPreview,
  renderEquipmentContractsPage,
  renderEquipmentContractAccessoryField,
  type EquipmentContractFormValues,
} from './modules/equipment-contracts-view';
import {
  buildReportsCsv,
  renderErrorReportDialog,
  renderErrorReports,
  renderSystemReports,
  type ErrorReportsView,
} from './modules/reports-view';
import {
  inventoryAssetIdFromHash,
  inventoryCompanyIdFromHash,
  companyIdFromHash,
  companyPanelHref,
  companyPanelModuleFromHash,
  routeFromHash,
  routeHref,
  type AuthenticatedRoute,
  type CompanyPanelModule,
} from './modules/router';
import { isSalesPlanId, renderSalesContactDialog, type SalesPlanId } from './modules/sales-view';
import { renderDepartmentField, renderTeamEditor, renderTicketSettings } from './modules/settings-view';
import {
  defaultCompanyNotificationSettings,
  notificationEvents,
  notificationSettingsFromForm,
  parseCompanyNotificationSettings,
} from './modules/notification-settings';
import {
  renderNewTicketDialog,
  renderTicketAssetSearchResults,
  renderTicketAssetSelection,
  renderTicketCancellationDialog,
  renderTicketDetailDialog,
  renderTicketRows,
} from './modules/ticket-view';
import { companyTicketCode } from './modules/ticket-number';
import {
  INVENTORY_STATUS_LABELS,
  renderInventoryAssetForm,
  renderInventoryCategoryHistoryDialog,
  renderInventoryCustomSpecificationRow,
  renderInventoryDefinitionForm,
  renderInventoryDetailDialog,
  renderInventoryArchiveDialog,
  renderInventoryPage,
  renderInventoryQrDialog,
  renderInventoryRestoreDialog,
  renderInventoryScannerDialog,
  renderInventorySpecificationDefinitionRow,
  inventorySpecificationFieldsFromForm,
  inventorySpecificationsFromForm,
  normalizeInventorySpecificationFields,
  updateInventorySpecificationFields,
  updateInventorySpecificationType,
} from './modules/inventory-view';
import {
  inventoryAttachmentContentType,
  inventoryAttachmentPath,
  isInventoryAttachment,
  validateInventoryAttachments,
} from './modules/inventory-attachments';
import {
  isTicketAttachment,
  ticketAttachmentPath,
  ticketAttachmentContentType,
  validateTicketAttachments,
} from './modules/ticket-attachments';
import {
  errorReportAttachmentPath,
  isErrorReportAttachment,
  validateErrorReportAttachments,
  validateErrorReportImages,
} from './modules/error-report-attachments';
import {
  isSupportUser,
  parseTicketRouting,
  parseTicketTeams,
  pruneTicketRouting,
  routeForTicket,
  ticketAssigneeIds,
  ticketRoutingFromClassificationForm,
  ticketRoutingFromForm,
  ticketRoutingToMap,
  ticketRoutingWithAssignee,
  ticketTeamsFromForm,
  ticketTeamsToMap,
} from './modules/ticket-flow';
import {
  parseTicketCategoryMap,
  ticketCategoriesFromForm,
  ticketCategoriesToMap,
} from './modules/ticket-settings';
import { departmentsFromForm, parseDepartments } from './modules/department-settings';
import {
  buildUsersHistoryCsv,
  filterUsers,
  renderInviteConfirmation as renderInviteConfirmationView,
  renderInviteDialog,
  renderUserDepartmentDialog as renderUserDepartmentDialogView,
  renderUsersTable,
  type UserListFilters,
} from './modules/users-view';
import {
  DEFAULT_TICKET_CATEGORIES,
  type InventoryAsset,
  type InventoryArchiveFilter,
  type InventoryAttachment,
  type InventoryCategory,
  type InventoryHistoryEntry,
  type InventoryLocation,
  type InventoryStatus,
  type EquipmentContract,
  type EquipmentContractDraft,
  STATUS_LABELS,
  type Priority,
  type Role,
  type CompanySummary,
  type CompanyNotificationSettings,
  type ErrorReport,
  type NotificationEvent,
  type Ticket,
  type TicketAttachment,
  type TicketCategoryOption,
  type TicketComment,
  type TicketRoutingMap,
  type TicketTeam,
  type TicketStatus,
  type UserProfile,
  type UserNotification,
} from './types';

const root = document.querySelector<HTMLDivElement>('#app');
if (!root) throw new Error('No se encontró el contenedor principal.');

installConsoleErrorCapture();

const PLATFORM_COMPANY_ID = '2391046346';
const appThemeStorageKey = 'cenit-theme';
type AppTheme = 'dark' | 'light';

function readAppTheme(): AppTheme {
  try {
    return window.localStorage.getItem(appThemeStorageKey) === 'light' ? 'light' : 'dark';
  } catch (error) {
    console.error('Could not read the saved Cenit theme preference.', error);
    return 'dark';
  }
}

function defaultTicketCategoryOptions(): TicketCategoryOption[] {
  return DEFAULT_TICKET_CATEGORIES.map((category) => ({
    ...category,
    types: category.types.map((type) => ({ ...type, issues: [...type.issues] })),
  }));
}

let currentUser: User | null = null;
let pendingTotpSecret: string | null = null;
let profile: UserProfile | null = null;
let tickets: Ticket[] = [];
let users: UserProfile[] = [];
let usersHistoryLoadError = '';
let userFilters: UserListFilters = { search: '', status: 'all', role: '', department: '' };
let reports: ErrorReport[] = [];
let reportsLoadError = '';
let errorReportsView: ErrorReportsView = 'companies';
let errorReportsCompanyFilter = '';
let pendingErrorReportId = '';
let companies: CompanySummary[] = [];
let companiesLoadError = '';
let companyPanel: CompanyPanelSnapshot | null = null;
let companyPanelLoading = false;
let companyPanelLoadError = '';
let companyPanelCompanyId = '';
let companyPanelRequestId = 0;
let companyPanelModule: CompanyPanelModule = 'overview';
let companyNotificationSettings: CompanyNotificationSettings = defaultCompanyNotificationSettings();
let userNotifications: UserNotification[] = [];
let notificationsLoadError = '';
let notificationSubscription: Unsubscribe | null = null;
let notificationSubscriptionUid = '';
let notificationSubscriptionCompanyId = '';
let activeView: AuthenticatedRoute = 'mine';
let platformAdminAccess = false;
let appTheme = readAppTheme();
let companyName = '';
let ticketCategories = defaultTicketCategoryOptions();
let ticketTeams: TicketTeam[] = [];
let ticketRouting: TicketRoutingMap = {};
let ticketSettingsError = '';
let departments: string[] = [];
let expandedTicketCategoryIndex = -1;
let settingsClassificationExpanded = false;
let settingsFlowExpanded = false;
let settingsDepartmentsExpanded = false;
let inventoryAssets: InventoryAsset[] = [];
const ticketAssetDrafts = new Map<string, string>();
let inventoryCategories: InventoryCategory[] = [];
let inventoryLocations: InventoryLocation[] = [];
let inventoryLoadError = '';
let inventoryLoading = false;
let inventorySearch = '';
let inventoryStatusFilter: InventoryStatus | '' = '';
let inventoryCategoryFilter = '';
let inventoryArchiveFilter: InventoryArchiveFilter = 'active';
let pendingInventoryAssetId = '';
let inventorySubscriptions: Unsubscribe[] = [];
let inventorySubscriptionCompanyId = '';
let equipmentContracts: EquipmentContract[] = [];
let equipmentContractsLoadError = '';
let equipmentContractsLoading = false;
let equipmentContractsSubscription: Unsubscribe | null = null;
let equipmentContractsSubscriptionCompanyId = '';
let equipmentContractDraft: EquipmentContractDraft | null = null;
let equipmentContractFormValues: EquipmentContractFormValues | null = null;
let equipmentContractSaving = false;
let inventoryScannerStop: (() => void) | null = null;
let inventoryScannerGeneration = 0;
let loginCompanyId = '';
let pendingLoginMessage = '';
let pendingLoginEmail = '';
let pendingLoginCompanyId = '';
let search = '';
let statusFilter: TicketStatus | '' = '';
let toastTimer = 0;
let authProcessingGeneration = 0;
let lastProcessedIdToken = '';
let mfaSetupInProgress = false;

const today = () => {
  const date = new Date();
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 10);
};
const maxNotificationTestAttachmentBytes = 2 * 1024 * 1024;
const maxNotificationTestAttachments = 5;

const isStaff = () => profile?.role === 'admin' || profile?.role === 'agent';
const isAdmin = () => profile?.role === 'admin';
const isPlatformAdmin = () => platformAdminAccess
  && profile?.role === 'admin'
  && profile.companyId === PLATFORM_COMPANY_ID;
const isLate = (ticket: Ticket) => ticket.status !== 'resuelto' && ticket.dueDate < today();
const showToast = (message: string) => {
  const toast = document.querySelector<HTMLDivElement>('#toast');
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add('visible');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove('visible'), 3200);
};

function errorText(error: unknown): string {
  const code = typeof error === 'object' && error && 'code' in error ? String(error.code) : '';
  const messages: Record<string, string> = {
    'auth/invalid-credential': 'Correo o contraseña incorrectos.',
    'auth/invalid-verification-code': 'El código de autenticación no es válido.',
    'auth/requires-recent-login': 'Vuelve a ingresar tu contraseña para confirmar esta acción.',
    'auth/too-many-requests': 'Demasiados intentos. Espera un momento e inténtalo de nuevo.',
    'auth/user-disabled': 'Esta cuenta está desactivada. Contacta al administrador.',
    'auth/network-request-failed': 'No se pudo conectar. Revisa tu conexión.',
    'permission-denied': 'Firestore rechazó la operación. Verifica los permisos de la cuenta y las reglas desplegadas.',
    'firestore/permission-denied': 'Firestore rechazó la operación. Verifica los permisos de la cuenta y las reglas desplegadas.',
    'resource-exhausted': 'Firestore está limitando solicitudes temporalmente. Espera un minuto y vuelve a intentar guardar.',
    'firestore/resource-exhausted': 'Firestore está limitando solicitudes temporalmente. Espera un minuto y vuelve a intentar guardar.',
    'functions/failed-precondition': 'La invitación no pudo completarse. Verifica la configuración de Firebase.',
    'functions/permission-denied': 'No tienes permiso para realizar esta acción.',
    'functions/unauthenticated': 'Tu sesión venció. Inicia sesión nuevamente.',
    'functions/resource-exhausted': 'Espera un minuto antes de enviar otra solicitud.',
    'functions/unavailable': 'No se pudo enviar la solicitud ahora. Inténtalo más tarde.',
    'functions/already-exists': 'Ya existe una cuenta con ese correo.',
    'functions/invalid-argument': 'Verifica los datos ingresados.',
  };
  return messages[code] ?? (error instanceof Error ? error.message : 'Ocurrió un error inesperado.');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function clearCompanyPanel() {
  companyPanelRequestId += 1;
  companyPanel = null;
  companyPanelLoading = false;
  companyPanelLoadError = '';
  companyPanelCompanyId = '';
  companyPanelModule = 'overview';
}

async function postVercelApi(
  path: string,
  payload: Record<string, unknown>,
  idToken?: string,
): Promise<Record<string, unknown>> {
  const response = await fetch(path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
    },
    body: JSON.stringify(payload),
  });

  let result: unknown;
  try {
    result = await response.json();
  } catch {
    throw new Error('El servicio de correo respondió en un formato inesperado.');
  }

  if (!response.ok) {
    const message = isRecord(result) && typeof result.error === 'string'
      ? result.error
      : 'No se pudo completar la solicitud.';
    if (path === '/api/invite-user') {
      const code = isRecord(result) && typeof result.code === 'string' ? result.code : 'unavailable';
      const detailCode = isRecord(result) && typeof result.detailCode === 'string'
        ? result.detailCode
        : 'unavailable';
      const causeCode = isRecord(result) && typeof result.causeCode === 'string'
        ? result.causeCode
        : 'unavailable';
      console.error('Cenit invite-user request failed', {
        status: response.status,
        code,
        detailCode,
        causeCode,
      });
      throw new Error(`${message} (etapa: ${code}; detalle: ${detailCode}; causa: ${causeCode})`);
    }
    throw new Error(message);
  }
  if (!isRecord(result)) {
    throw new Error('El servicio respondió en un formato inesperado.');
  }
  return result;
}

async function sendPlatformNotification(
  eventType: 'newTicket' | 'newComment' | 'assignment' | 'statusChange',
  ticketId: string,
  extra: { commentId?: string; eventId?: string } = {},
) {
  if (!currentUser) throw new Error('Inicia sesión nuevamente para enviar la notificación.');
  const result = await postVercelApi('/api/send-platform-notification', {
    eventType,
    ticketId,
    ...extra,
  }, await currentUser.getIdToken());
  if (result.sent !== true) throw new Error('El servicio no confirmó el envío de la notificación.');
}

async function postTicketAttachmentApi(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (!currentUser) throw new Error('Inicia sesión para continuar.');
  const response = await fetch('/api/ticket-attachments', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${await currentUser.getIdToken()}`,
    },
    body: JSON.stringify(payload),
  });

  let result: unknown;
  try {
    result = await response.json();
  } catch {
    throw new Error('El servicio de archivos respondió en un formato inesperado.');
  }
  if (!response.ok) {
    throw new Error(isRecord(result) && typeof result.error === 'string'
      ? result.error
      : 'No se pudo completar la operación del archivo.');
  }
  if (!isRecord(result)) throw new Error('El servicio de archivos respondió en un formato inesperado.');
  return result;
}

async function uploadTicketAttachments(
  ticketId: string,
  commentId: string,
  files: File[],
  companyId: string,
  uid: string,
  uploadedPaths: string[],
): Promise<TicketAttachment[]> {
  if (!supabaseStorage || !supabaseStorageBucket) {
    throw new Error('Los adjuntos no están configurados. Define las variables de Supabase Storage.');
  }
  const uploadResults = await postTicketAttachmentApi({
    action: 'create-upload',
    ticketId,
    commentId,
    files: files.map((file) => ({
      name: file.name,
      contentType: ticketAttachmentContentType(file),
      size: file.size,
    })),
  });
  const uploads = Array.isArray(uploadResults.uploads) ? uploadResults.uploads : [];
  if (uploads.length !== files.length) {
    throw new Error('Supabase no preparó todos los archivos para la carga.');
  }

  const attachments: TicketAttachment[] = [];
  for (const [index, file] of files.entries()) {
    const contentType = ticketAttachmentContentType(file);
    const upload = uploads[index];
    const path = ticketAttachmentPath(companyId, ticketId, uid, `${commentId}-${index}`);
    if (!contentType || !isRecord(upload) || upload.path !== path || typeof upload.token !== 'string') {
      throw new Error(`No se pudo validar el archivo ${file.name}.`);
    }
    uploadedPaths.push(path);
    const { error } = await supabaseStorage
      .from(supabaseStorageBucket)
      .uploadToSignedUrl(path, upload.token, file, { contentType, upsert: false });
    if (error) throw error;
    attachments.push({ path, name: file.name, contentType, size: file.size });
  }
  return attachments;
}

async function cleanupTicketAttachmentUploads(ticketId: string, commentId: string, paths: string[]) {
  if (!paths.length) return;
  try {
    await postTicketAttachmentApi({
      action: 'delete-uploads',
      ticketId,
      commentId,
      paths,
    });
  } catch {
    console.error('Could not remove uploaded ticket attachments after message failure', { ticketId });
  }
}

async function sendVercelEmail(path: string, payload: Record<string, string>) {
  const result = await postVercelApi(path, payload);
  if (result.sent !== true) {
    throw new Error('El servicio de correo no confirmó el envío.');
  }
}

async function postInventoryAttachmentApi(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (!currentUser) throw new Error('Inicia sesión para continuar.');
  let response: Response;
  try {
    response = await fetch('/api/inventory-attachments', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${await currentUser.getIdToken()}`,
      },
      body: JSON.stringify(payload),
    });
  } catch (error) {
    if (error instanceof TypeError) {
      throw new Error('No se pudo contactar el servicio de archivos. Verifica que la API esté desplegada y que un bloqueador del navegador no haya detenido la solicitud.');
    }
    throw error;
  }

  let result: unknown;
  try {
    result = await response.json();
  } catch {
    throw new Error('El servicio de archivos del inventario respondió en un formato inesperado.');
  }
  if (!response.ok) {
    throw new Error(isRecord(result) && typeof result.error === 'string'
      ? result.error
      : 'No se pudo completar la operación del archivo.');
  }
  if (!isRecord(result)) throw new Error('El servicio de archivos respondió en un formato inesperado.');
  return result;
}

async function postErrorReportAttachmentApi(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
  let response: Response;
  try {
    response = await fetch('/api/error-report-attachments', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(currentUser ? { Authorization: `Bearer ${await currentUser.getIdToken()}` } : {}),
      },
      body: JSON.stringify(payload),
    });
  } catch (error) {
    if (error instanceof TypeError) {
      throw new Error('No se pudo contactar el servicio de archivos. Verifica que la API esté desplegada y que un bloqueador del navegador no haya detenido la solicitud.');
    }
    throw error;
  }

  let result: unknown;
  try {
    result = await response.json();
  } catch {
    throw new Error('El servicio de archivos respondió en un formato inesperado.');
  }
  if (!response.ok) {
    throw new Error(isRecord(result) && typeof result.error === 'string'
      ? result.error
      : 'No se pudo completar la operación del archivo.');
  }
  if (!isRecord(result)) throw new Error('El servicio de archivos respondió en un formato inesperado.');
  return result;
}

async function uploadInventoryAttachments(
  assetId: string,
  kind: 'reports' | 'history',
  recordId: string,
  batchId: string,
  files: File[],
  companyId: string,
  uid: string,
  uploadedPaths: string[],
): Promise<InventoryAttachment[]> {
  if (!supabaseStorage || !supabaseStorageBucket) {
    throw new Error('Los adjuntos del inventario no están configurados.');
  }
  const contentTypes = files.map(inventoryAttachmentContentType);
  if (contentTypes.some((contentType) => !contentType)) {
    throw new Error(kind === 'history'
      ? 'Uno de los archivos adjuntos de la bitácora tiene un tipo no permitido.'
      : 'Uno de los reportes tiene un tipo de archivo no permitido.');
  }
  const uploadResults = await postInventoryAttachmentApi({
    action: 'create-upload',
    assetId,
    kind,
    recordId,
    batchId,
    files: files.map((file, index) => ({
      name: file.name,
      contentType: contentTypes[index],
      size: file.size,
    })),
  });
  const uploads = Array.isArray(uploadResults.uploads) ? uploadResults.uploads : [];
  if (uploads.length !== files.length) {
    throw new Error('Supabase no preparó todos los archivos del inventario.');
  }

  const attachments: InventoryAttachment[] = [];
  for (const [index, file] of files.entries()) {
    const contentType = contentTypes[index];
    const upload = uploads[index];
    const path = inventoryAttachmentPath(
      companyId,
      assetId,
      kind,
      recordId,
      uid,
      `${batchId}-${index}`,
    );
    if (!contentType || !isRecord(upload) || upload.path !== path || typeof upload.token !== 'string') {
      throw new Error(`No se pudo validar el archivo ${file.name}.`);
    }
    uploadedPaths.push(path);
    const { error } = await supabaseStorage
      .from(supabaseStorageBucket)
      .uploadToSignedUrl(path, upload.token, file, { contentType, upsert: false });
    if (error) throw error;
    attachments.push({ path, name: file.name, contentType, size: file.size });
  }
  return attachments;
}

async function cleanupInventoryAttachmentUploads(
  assetId: string,
  kind: 'reports' | 'history',
  recordId: string,
  batchId: string,
  paths: string[],
) {
  if (!paths.length) return;
  try {
    await postInventoryAttachmentApi({
      action: 'delete-uploads',
      assetId,
      kind,
      recordId,
      batchId,
      paths,
    });
  } catch {
    console.error('Could not remove uploaded inventory attachments after record failure', { assetId, kind });
  }
}

function setBusy(value: boolean) {
  root!.querySelectorAll<HTMLButtonElement>('button[type="submit"]').forEach((button) => {
    button.disabled = value;
  });
}

async function loadProfile(user: User): Promise<UserProfile> {
  const [token, snapshot] = await Promise.all([user.getIdTokenResult(), getDoc(doc(db, 'users', user.uid))]);
  platformAdminAccess = token.claims.platformAdmin === true;
  if (!snapshot.exists()) throw new Error('Tu cuenta aún no tiene un perfil autorizado. Contacta al administrador.');
  const data = snapshot.data() as UserProfile;
  const claimRole = token.claims.role;
  const claimCompanyId = token.claims.companyId;
  if (!data.active || token.claims.active !== true || data.uid !== user.uid
    || data.role !== claimRole || data.companyId !== claimCompanyId) {
    throw new Error('La cuenta no está activa o sus permisos requieren revisión. Contacta al administrador.');
  }
  if (!['admin', 'agent', 'user'].includes(data.role)) throw new Error('El perfil tiene un rol no válido.');
  if (!/^(\d{4}|\d{10})$/.test(data.companyId)) throw new Error('El perfil no tiene un ID de empresa válido. Contacta al administrador.');
  return data;
}

async function syncProfileOnLogin(user: User): Promise<Record<string, unknown>> {
  const idToken = await user.getIdToken();
  return postVercelApi('/api/sync-user-profile', {}, idToken);
}

async function loadCompany() {
  if (!profile) return;
  const snapshot = await getDoc(doc(db, 'companies', profile.companyId));
  if (!snapshot.exists() || snapshot.get('companyId') !== profile.companyId || snapshot.get('active') !== true) {
    throw new Error('La empresa asociada no está configurada. Contacta al administrador.');
  }
  const name = snapshot.get('name');
  if (typeof name !== 'string' || !name.trim()) throw new Error('El perfil de empresa no es válido.');
  companyName = name;
}

async function loadTicketSettings() {
  if (!profile) return;
  try {
    const snapshot = await getDoc(doc(db, 'companySettings', profile.companyId));
    ticketCategories = snapshot.exists()
      ? parseTicketCategoryMap(snapshot.get('ticketCategories'))
      : defaultTicketCategoryOptions();
    ticketTeams = snapshot.exists() ? parseTicketTeams(snapshot.get('ticketTeams')) : [];
    ticketRouting = snapshot.exists() ? parseTicketRouting(snapshot.get('ticketRouting')) : {};
    departments = snapshot.exists() ? parseDepartments(snapshot.get('departments')) : [];
    companyNotificationSettings = defaultCompanyNotificationSettings();
    if (isAdmin()) {
      const notificationSnapshot = await getDoc(doc(db, 'companyNotificationSettings', profile.companyId));
      if (notificationSnapshot.exists()) {
        companyNotificationSettings = parseCompanyNotificationSettings(notificationSnapshot.get('settings'));
      }
    }
    ticketSettingsError = '';
  } catch (error) {
    ticketSettingsError = errorText(error);
    ticketCategories = [];
    ticketTeams = [];
    ticketRouting = {};
    departments = [];
    companyNotificationSettings = defaultCompanyNotificationSettings();
  }
}

function stopNotificationListener() {
  notificationSubscription?.();
  notificationSubscription = null;
  notificationSubscriptionUid = '';
  notificationSubscriptionCompanyId = '';
  userNotifications = [];
  notificationsLoadError = '';
}

function updateNotificationBadge() {
  const badge = root!.querySelector<HTMLElement>('[data-notification-count]');
  if (!badge) return;
  const unreadCount = userNotifications.filter((notification) => !notification.read).length;
  badge.textContent = unreadCount ? String(unreadCount) : '';
  badge.hidden = unreadCount === 0;
}

function startNotificationListener() {
  if (!profile || !currentUser
    || (notificationSubscriptionUid === currentUser.uid
      && notificationSubscriptionCompanyId === profile.companyId)) return;
  stopNotificationListener();
  notificationSubscriptionUid = currentUser.uid;
  notificationSubscriptionCompanyId = profile.companyId;
  const notificationsQuery = query(
    collection(db, 'users', currentUser.uid, 'notifications'),
    orderBy('createdAt', 'desc'),
  );
  notificationSubscription = onSnapshot(notificationsQuery, (snapshot) => {
    try {
      userNotifications = snapshot.docs.map((item) => {
        const data = item.data();
        if (typeof data.companyId !== 'string'
          || data.companyId !== profile?.companyId
          || typeof data.eventType !== 'string'
          || !notificationEvents.includes(data.eventType as NotificationEvent)
          || typeof data.title !== 'string'
          || typeof data.message !== 'string'
          || typeof data.relatedRecordId !== 'string'
          || typeof data.read !== 'boolean'
          || (data.createdAt !== null && !(data.createdAt instanceof Timestamp))) {
          throw new Error('La lista de notificaciones contiene datos no válidos.');
        }
        return {
          id: item.id,
          companyId: data.companyId,
          eventType: data.eventType as NotificationEvent,
          title: data.title,
          message: data.message,
          relatedRecordId: data.relatedRecordId,
          read: data.read,
          createdAt: data.createdAt,
        };
      });
      notificationsLoadError = '';
    } catch (error) {
      userNotifications = [];
      notificationsLoadError = errorText(error);
    }
    if (activeView === 'notifications') renderApp();
    else updateNotificationBadge();
  }, (error) => {
    notificationsLoadError = errorText(error);
    if (activeView === 'notifications') renderApp();
  });
}

function supportUserIds() {
  return users.filter(isSupportUser).map((user) => user.uid);
}

async function loadTickets() {
  if (!currentUser || !profile) return;
  const source = collection(db, 'tickets');
  const tenantQuery = isStaff()
    ? query(source, where('companyId', '==', profile.companyId))
    : query(source, where('companyId', '==', profile.companyId), where('createdBy', '==', currentUser.uid));
  const result = await getDocs(tenantQuery);
  tickets = result.docs.map((snapshot) => ({ id: snapshot.id, ...snapshot.data() }) as Ticket);
  tickets.sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
}

async function loadUsers() {
  if (!isStaff() || !profile) return;
  const result = await getDocs(query(collection(db, 'users'), where('companyId', '==', profile.companyId)));
  users = result.docs.map((snapshot) => snapshot.data() as UserProfile);
  usersHistoryLoadError = '';
  if (!isAdmin() || !currentUser) return;

  try {
    const historyResult = await postVercelApi(
      '/api/users-history',
      {},
      await currentUser.getIdToken(),
    );
    if (!Array.isArray(historyResult.users)) {
      throw new Error('El servicio devolvió un histórico de usuarios no válido.');
    }
    users = historyResult.users.map((entry): UserProfile => {
      if (!isRecord(entry)
        || typeof entry.uid !== 'string'
        || typeof entry.name !== 'string'
        || typeof entry.email !== 'string'
        || entry.companyId !== profile!.companyId
        || typeof entry.department !== 'string'
        || (entry.role !== 'admin' && entry.role !== 'agent' && entry.role !== 'user')
        || typeof entry.active !== 'boolean'
        || (entry.lastSignInAt !== null && typeof entry.lastSignInAt !== 'string')) {
        throw new Error('El servicio devolvió un perfil de usuario no válido.');
      }
      return {
        uid: entry.uid,
        name: entry.name,
        email: entry.email,
        companyId: entry.companyId,
        department: entry.department,
        role: entry.role,
        active: entry.active,
        createdAt: typeof entry.createdAt === 'string' ? entry.createdAt : null,
        deletedAt: typeof entry.deletedAt === 'string' ? entry.deletedAt : null,
        deletedBy: typeof entry.deletedBy === 'string' ? entry.deletedBy : '',
        lastDeactivatedAt: typeof entry.lastDeactivatedAt === 'string' ? entry.lastDeactivatedAt : null,
        lastDeactivatedBy: typeof entry.lastDeactivatedBy === 'string' ? entry.lastDeactivatedBy : '',
        lastReactivatedAt: typeof entry.lastReactivatedAt === 'string' ? entry.lastReactivatedAt : null,
        lastSignInAt: typeof entry.lastSignInAt === 'string' ? entry.lastSignInAt : null,
      };
    });
  } catch (error) {
    usersHistoryLoadError = errorText(error);
  }
}

function stopInventoryListeners() {
  inventorySubscriptions.forEach((unsubscribe) => unsubscribe());
  inventorySubscriptions = [];
  inventorySubscriptionCompanyId = '';
}

function stopEquipmentContractsListener() {
  equipmentContractsSubscription?.();
  equipmentContractsSubscription = null;
  equipmentContractsSubscriptionCompanyId = '';
}

function startEquipmentContractsListener() {
  if (!profile || !isStaff() || equipmentContractsSubscriptionCompanyId === profile.companyId) return;
  stopEquipmentContractsListener();
  equipmentContractsSubscriptionCompanyId = profile.companyId;
  equipmentContractsLoading = true;
  equipmentContractsLoadError = '';
  equipmentContractsSubscription = onSnapshot(
    collection(db, 'companies', profile.companyId, 'equipmentContracts'),
    (snapshot) => {
      equipmentContracts = snapshot.docs.map((item) => ({ id: item.id, ...item.data() }) as EquipmentContract);
      equipmentContracts.sort(
        (a, b) => (b.deliveredAt?.toMillis() ?? 0) - (a.deliveredAt?.toMillis() ?? 0),
      );
      equipmentContractsLoading = false;
      equipmentContractsLoadError = '';
      updateEquipmentContractsPage();
    },
    (error) => {
      console.error('Equipment contracts listener failed', error);
      equipmentContractsLoadError = errorText(error);
      equipmentContractsLoading = false;
      updateEquipmentContractsPage();
    },
  );
}

function startInventoryListeners() {
  if (!profile || !currentUser || inventorySubscriptionCompanyId === profile.companyId) return;
  stopInventoryListeners();
  inventorySubscriptionCompanyId = profile.companyId;
  inventoryLoading = true;
  inventoryLoadError = '';
  const assetCollection = collection(db, 'companies', profile.companyId, 'inventoryAssets');
  const assetQuery = isStaff()
    ? assetCollection
    : query(assetCollection, where('assignedToUid', '==', currentUser.uid));
  inventorySubscriptions.push(onSnapshot(assetQuery, (snapshot) => {
    inventoryAssets = snapshot.docs.map((item) => ({ id: item.id, ...item.data() }) as InventoryAsset);
    inventoryAssets.sort((a, b) => (b.updatedAt?.toMillis() ?? 0) - (a.updatedAt?.toMillis() ?? 0));
    inventoryLoading = false;
    inventoryLoadError = '';
    if (activeView === 'contracts') updateEquipmentContractsPage();
    if (activeView === 'inventory') {
      updateInventoryPage();
      if (pendingInventoryAssetId) {
        const target = inventoryAssets.find((asset) => asset.id === pendingInventoryAssetId);
        const requestedId = pendingInventoryAssetId;
        pendingInventoryAssetId = '';
        if (target) void openInventoryAsset(requestedId);
        else showToast('No tienes acceso a ese equipo o ya no existe.');
      }
    }
  }, (error) => {
    inventoryLoadError = errorText(error);
    inventoryLoading = false;
    if (activeView === 'contracts') updateEquipmentContractsPage();
    if (activeView === 'inventory') updateInventoryPage();
  }));
  const categoryCollection = collection(db, 'companies', profile.companyId, 'inventoryCategories');
  inventorySubscriptions.push(onSnapshot(categoryCollection, (snapshot) => {
    inventoryCategories = snapshot.docs.map((item) => {
      const data = item.data();
      return {
        id: item.id,
        ...data,
        specificationFields: normalizeInventorySpecificationFields(data.specificationFields),
      } as InventoryCategory;
    });
    inventoryCategories.sort((a, b) => a.name.localeCompare(b.name, 'es'));
    if (activeView === 'inventory') updateInventoryPage();
  }, (error) => {
    inventoryLoadError = errorText(error);
    if (activeView === 'inventory') updateInventoryPage();
  }));
  const locationCollection = collection(db, 'companies', profile.companyId, 'inventoryLocations');
  inventorySubscriptions.push(onSnapshot(locationCollection, (snapshot) => {
    inventoryLocations = snapshot.docs.map((item) => ({ id: item.id, ...item.data() }) as InventoryLocation);
    inventoryLocations.sort((a, b) => a.name.localeCompare(b.name, 'es'));
    if (activeView === 'inventory') updateInventoryPage();
  }, (error) => {
    inventoryLoadError = errorText(error);
    if (activeView === 'inventory') updateInventoryPage();
  }));
}

async function loadReports() {
  if (!isAdmin() || !profile) return;
  if (isPlatformAdmin() && currentUser) {
    const idToken = await currentUser.getIdToken();
    const result = await postVercelApi('/api/platform-error-reports', { action: 'list' }, idToken);
    if (!Array.isArray(result.reports)) throw new Error('La respuesta de reportes de errores no es válida.');
    reports = result.reports.map((entry) => {
      if (!isRecord(entry)
        || typeof entry.id !== 'string'
        || typeof entry.companyId !== 'string'
        || typeof entry.companyName !== 'string'
        || typeof entry.description !== 'string'
        || typeof entry.solution !== 'string'
        || !Array.isArray(entry.attachments)
        || (entry.reporterEmail !== null && typeof entry.reporterEmail !== 'string')
        || (entry.reporterUid !== null && typeof entry.reporterUid !== 'string')
        || typeof entry.route !== 'string'
        || (entry.createdAt !== null && (typeof entry.createdAt !== 'number' || !Number.isFinite(entry.createdAt)))
        || (entry.emailStatus !== 'sending' && entry.emailStatus !== 'sent' && entry.emailStatus !== 'failed')
        || (entry.reviewStatus !== 'pending' && entry.reviewStatus !== 'reviewed')) {
        throw new Error('La lista de reportes de errores contiene datos no válidos.');
      }
      const attachments = entry.attachments.map((attachment) => {
        if (!isErrorReportAttachment(attachment)) {
          throw new Error('La lista de adjuntos de un reporte contiene datos no válidos.');
        }
        return {
          path: attachment.path,
          name: attachment.name,
          contentType: attachment.contentType,
          size: attachment.size,
        };
      });
      return {
        id: entry.id,
        companyId: entry.companyId,
        companyName: entry.companyName,
        description: entry.description,
        solution: entry.solution,
        attachments,
        reporterEmail: entry.reporterEmail,
        reporterUid: entry.reporterUid,
        route: entry.route,
        createdAt: typeof entry.createdAt === 'number' ? Timestamp.fromMillis(entry.createdAt) : null,
        emailStatus: entry.emailStatus,
        reviewStatus: entry.reviewStatus,
      };
    });
    return;
  }
  const result = await getDocs(query(
    collection(db, 'errorReports'),
    where('companyId', '==', profile.companyId),
    orderBy('createdAt', 'desc'),
  ));
  reports = result.docs.map((snapshot) => ({ id: snapshot.id, ...snapshot.data() }) as ErrorReport);
}

async function loadCompanies() {
  if (!isPlatformAdmin() || !currentUser) return;
  const idToken = await currentUser.getIdToken();
  const result = await postVercelApi('/api/platform-companies', { action: 'list' }, idToken);
  if (!Array.isArray(result.companies)) throw new Error('La respuesta de empresas no es válida.');

  companies = result.companies.map((entry) => {
    const status = isRecord(entry) ? entry.status : undefined;
    if (!isRecord(entry)
      || typeof entry.companyId !== 'string'
      || typeof entry.name !== 'string'
      || (status !== 'active' && status !== 'paused' && status !== 'deleted')
      || (entry.createdAt !== null && typeof entry.createdAt !== 'number')) {
      throw new Error('La lista de empresas contiene datos no válidos.');
    }
    return {
      companyId: entry.companyId,
      name: entry.name,
      status,
      createdAt: entry.createdAt,
    };
  });
  companiesLoadError = '';
}

function parseCompanyPanelSnapshot(value: unknown, companyId: string): CompanyPanelSnapshot {
  if (!isRecord(value)) throw new Error('La respuesta del panel de empresa no es válida.');
  const metrics = value.metrics;
  const rawTicketStatuses = value.ticketStatuses;
  const rawSettings = value.settings;
  if (value.companyId !== companyId
    || typeof value.companyName !== 'string'
    || (value.status !== 'active' && value.status !== 'paused' && value.status !== 'deleted')
    || (value.createdAt !== null && typeof value.createdAt !== 'number')
    || !isRecord(metrics)
    || !isRecord(rawTicketStatuses)
    || !isRecord(rawSettings)
    || !Array.isArray(value.tickets)
    || !Array.isArray(value.myTickets)
    || !Array.isArray(value.users)
    || !Array.isArray(value.assets)
    || !Array.isArray(value.contracts)
    || !Array.isArray(value.notifications)
    || !Array.isArray(value.errorReports)) {
    throw new Error('La respuesta del panel de empresa no es válida.');
  }
  const metric = (key: string) => {
    const result = metrics[key];
    if (typeof result !== 'number' || !Number.isFinite(result) || result < 0) {
      throw new Error('El panel de empresa contiene métricas no válidas.');
    }
    return result;
  };
  const stringValue = (record: Record<string, unknown>, key: string, label: string) => {
    const result = record[key];
    if (typeof result !== 'string') throw new Error(`${label} contiene datos no válidos.`);
    return result;
  };
  const timestampValue = (record: Record<string, unknown>, key: string, label: string) => {
    const result = record[key];
    if (result !== null && (typeof result !== 'number' || !Number.isFinite(result))) {
      throw new Error(`${label} contiene una fecha no válida.`);
    }
    return result;
  };
  const stringMap = (value: unknown, label: string) => {
    if (!isRecord(value)) throw new Error(`${label} contiene datos no válidos.`);
    const result: Record<string, string> = {};
    for (const [key, item] of Object.entries(value)) {
      if (typeof item !== 'string') throw new Error(`${label} contiene datos no válidos.`);
      result[key] = item;
    }
    return result;
  };
  const parseUser = (entry: unknown, label: string): CompanyPanelUser => {
    if (!isRecord(entry)
      || (entry.role !== 'admin' && entry.role !== 'agent' && entry.role !== 'user')
      || typeof entry.active !== 'boolean') {
      throw new Error(`${label} contiene usuarios no válidos.`);
    }
    return {
      uid: stringValue(entry, 'uid', label),
      name: stringValue(entry, 'name', label),
      email: stringValue(entry, 'email', label),
      department: stringValue(entry, 'department', label),
      role: entry.role,
      active: entry.active,
    };
  };
  const users = value.users.map((entry) => parseUser(entry, 'La lista de usuarios'));
  const primaryAdmin = value.primaryAdmin === null ? null : parseUser(value.primaryAdmin, 'El administrador');
  const parseTicket = (entry: unknown): CompanyPanelTicket => {
    if (!isRecord(entry)
      || (entry.ticketNumber !== null && typeof entry.ticketNumber !== 'number')) {
      throw new Error('La lista de tickets contiene datos no válidos.');
    }
    if ((entry.assignedTo !== null && typeof entry.assignedTo !== 'string')
      || !Array.isArray(entry.assignedToIds)
      || !entry.assignedToIds.every((uid) => typeof uid === 'string')
      || !Array.isArray(entry.assignedTeamIds)
      || !entry.assignedTeamIds.every((teamId) => typeof teamId === 'string')) {
      throw new Error('Las asignaciones de tickets no son válidas.');
    }
    return {
      id: stringValue(entry, 'id', 'La lista de tickets'),
      ticketNumber: entry.ticketNumber,
      title: stringValue(entry, 'title', 'La lista de tickets'),
      status: stringValue(entry, 'status', 'La lista de tickets'),
      priority: stringValue(entry, 'priority', 'La lista de tickets'),
      createdBy: stringValue(entry, 'createdBy', 'La lista de tickets'),
      createdByName: stringValue(entry, 'createdByName', 'La lista de tickets'),
      assignedTo: entry.assignedTo,
      assignedToIds: entry.assignedToIds,
      assignedTeamIds: entry.assignedTeamIds,
      category: stringValue(entry, 'category', 'La lista de tickets'),
      createdAt: timestampValue(entry, 'createdAt', 'La lista de tickets'),
    };
  };
  const tickets = value.tickets.map(parseTicket);
  const myTickets = value.myTickets.map(parseTicket);
  const ticketStatuses = Object.fromEntries(Object.entries(rawTicketStatuses).map(([status, count]) => {
    if (typeof count !== 'number' || !Number.isFinite(count) || count < 0) {
      throw new Error('El resumen de estados de ticket no es válido.');
    }
    return [status, count];
  }));
  const categories = rawSettings.ticketCategories;
  const teams = rawSettings.ticketTeams;
  const routing = rawSettings.ticketRouting;
  const departments = rawSettings.departments;
  if (!Array.isArray(categories) || !Array.isArray(teams) || !Array.isArray(routing)
    || !Array.isArray(departments) || !departments.every((item) => typeof item === 'string')) {
    throw new Error('Los ajustes de empresa contienen datos no válidos.');
  }
  const ticketCategories = categories.map((entry) => {
    if (!isRecord(entry) || typeof entry.name !== 'string' || !Array.isArray(entry.types)) {
      throw new Error('Las categorías del cliente no son válidas.');
    }
    return {
      name: entry.name,
      types: entry.types.map((type) => {
        if (!isRecord(type) || typeof type.name !== 'string'
          || !Array.isArray(type.issues) || !type.issues.every((issue) => typeof issue === 'string')) {
          throw new Error('Los tipos de categoría del cliente no son válidos.');
        }
        return { name: type.name, issues: type.issues };
      }),
    };
  });
  const ticketTeams = teams.map((entry) => {
    if (!isRecord(entry) || typeof entry.id !== 'string' || typeof entry.name !== 'string'
      || !Array.isArray(entry.memberIds) || !entry.memberIds.every((memberId) => typeof memberId === 'string')) {
      throw new Error('Los equipos de soporte del cliente no son válidos.');
    }
    return { id: entry.id, name: entry.name, memberIds: entry.memberIds };
  });
  const ticketRouting = routing.map((entry) => {
    if (!isRecord(entry)
      || typeof entry.category !== 'string'
      || typeof entry.type !== 'string'
      || typeof entry.issue !== 'string'
      || !Array.isArray(entry.teamNames)
      || !entry.teamNames.every((name) => typeof name === 'string')
      || !Array.isArray(entry.userNames)
      || !entry.userNames.every((name) => typeof name === 'string')) {
      throw new Error('Las reglas de asignación automática del cliente no son válidas.');
    }
    return {
      category: entry.category,
      type: entry.type,
      issue: entry.issue,
      teamNames: entry.teamNames,
      userNames: entry.userNames,
    };
  });
  const assets = value.assets.map((entry): CompanyPanelAsset => {
    if (!isRecord(entry)
      || typeof entry.archived !== 'boolean'
      || (entry.updatedAt !== null && typeof entry.updatedAt !== 'number')) {
      throw new Error('El inventario del cliente contiene datos no válidos.');
    }
    return {
      id: stringValue(entry, 'id', 'El inventario'),
      assetTag: stringValue(entry, 'assetTag', 'El inventario'),
      name: stringValue(entry, 'name', 'El inventario'),
      categoryName: stringValue(entry, 'categoryName', 'El inventario'),
      manufacturer: stringValue(entry, 'manufacturer', 'El inventario'),
      model: stringValue(entry, 'model', 'El inventario'),
      serialNumber: stringValue(entry, 'serialNumber', 'El inventario'),
      status: stringValue(entry, 'status', 'El inventario'),
      assignedToName: stringValue(entry, 'assignedToName', 'El inventario'),
      locationName: stringValue(entry, 'locationName', 'El inventario'),
      purchaseDate: stringValue(entry, 'purchaseDate', 'El inventario'),
      lastMaintenanceDate: stringValue(entry, 'lastMaintenanceDate', 'El inventario'),
      lastInspectionDate: stringValue(entry, 'lastInspectionDate', 'El inventario'),
      notes: stringValue(entry, 'notes', 'El inventario'),
      specifications: stringMap(entry.specifications, 'Las especificaciones de inventario'),
      archived: entry.archived,
      updatedAt: entry.updatedAt,
    };
  });
  const contracts = value.contracts.map((entry): CompanyPanelContract => {
    if (!isRecord(entry)
      || typeof entry.recipientSigned !== 'boolean'
      || typeof entry.delivererSigned !== 'boolean') {
      throw new Error('Los contratos del cliente contienen datos no válidos.');
    }
    return {
      id: stringValue(entry, 'id', 'Los contratos'),
      contractNumber: stringValue(entry, 'contractNumber', 'Los contratos'),
      assetTag: stringValue(entry, 'assetTag', 'Los contratos'),
      assetName: stringValue(entry, 'assetName', 'Los contratos'),
      categoryName: stringValue(entry, 'categoryName', 'Los contratos'),
      manufacturer: stringValue(entry, 'manufacturer', 'Los contratos'),
      model: stringValue(entry, 'model', 'Los contratos'),
      serialNumber: stringValue(entry, 'serialNumber', 'Los contratos'),
      specifications: stringMap(entry.specifications, 'Las especificaciones de contrato'),
      recipientName: stringValue(entry, 'recipientName', 'Los contratos'),
      recipientEmail: stringValue(entry, 'recipientEmail', 'Los contratos'),
      recipientDepartment: stringValue(entry, 'recipientDepartment', 'Los contratos'),
      previousRecipientName: stringValue(entry, 'previousRecipientName', 'Los contratos'),
      deliveredByName: stringValue(entry, 'deliveredByName', 'Los contratos'),
      condition: stringValue(entry, 'condition', 'Los contratos'),
      accessories: stringValue(entry, 'accessories', 'Los contratos'),
      observations: stringValue(entry, 'observations', 'Los contratos'),
      clauses: stringValue(entry, 'clauses', 'Los contratos'),
      recipientSigned: entry.recipientSigned,
      delivererSigned: entry.delivererSigned,
      deliveredAt: timestampValue(entry, 'deliveredAt', 'Los contratos'),
    };
  });
  const notifications = value.notifications.map((entry) => {
    if (!isRecord(entry) || typeof entry.read !== 'boolean') {
      throw new Error('Las notificaciones del cliente contienen datos no válidos.');
    }
    return {
      id: stringValue(entry, 'id', 'Las notificaciones'),
      eventType: stringValue(entry, 'eventType', 'Las notificaciones'),
      title: stringValue(entry, 'title', 'Las notificaciones'),
      message: stringValue(entry, 'message', 'Las notificaciones'),
      read: entry.read,
      createdAt: timestampValue(entry, 'createdAt', 'Las notificaciones'),
    };
  });
  const errorReports = value.errorReports.map((entry) => {
    if (!isRecord(entry)) throw new Error('Los reportes de error del cliente no son válidos.');
    return {
      id: stringValue(entry, 'id', 'Los reportes de error'),
      title: stringValue(entry, 'title', 'Los reportes de error'),
      status: stringValue(entry, 'status', 'Los reportes de error'),
      createdAt: timestampValue(entry, 'createdAt', 'Los reportes de error'),
    };
  });

  return {
    companyId,
    companyName: value.companyName,
    status: value.status,
    createdAt: value.createdAt,
    primaryAdmin,
    metrics: {
      tickets: metric('tickets'),
      openTickets: metric('openTickets'),
      activeUsers: metric('activeUsers'),
      assets: metric('assets'),
      assignedAssets: metric('assignedAssets'),
      contracts: metric('contracts'),
      errorReports: metric('errorReports'),
    },
    ticketStatuses,
    tickets,
    myTickets,
    users,
    settings: {
      ticketCategories,
      ticketTeams,
      ticketRouting,
      departments,
      notificationSettings: rawSettings.notificationSettings,
    },
    assets,
    contracts,
    notifications,
    errorReports,
  };
}

async function loadCompanyPanel(companyId: string) {
  const requestId = ++companyPanelRequestId;
  const signedInUser = currentUser;
  companyPanelCompanyId = companyId;
  companyPanel = null;
  companyPanelLoading = true;
  companyPanelLoadError = '';
  try {
    if (!isPlatformAdmin() || !signedInUser) throw new Error('No tienes permiso para consultar este panel.');
    if (!/^(\d{4}|\d{10})$/.test(companyId)) throw new Error('Selecciona una empresa válida.');
    const result = await postVercelApi(
      '/api/platform-companies',
      { action: 'panel', companyId },
      await signedInUser.getIdToken(),
    );
    if (requestId !== companyPanelRequestId
      || activeView !== 'company-panel'
      || companyPanelCompanyId !== companyId) return;
    companyPanel = parseCompanyPanelSnapshot(result.panel, companyId);
  } catch (error) {
    if (requestId === companyPanelRequestId
      && activeView === 'company-panel'
      && companyPanelCompanyId === companyId) {
      companyPanelLoadError = errorText(error);
    }
  } finally {
    if (requestId === companyPanelRequestId && companyPanelCompanyId === companyId) {
      companyPanelLoading = false;
    }
  }
}

function renderLogin(message = '', infoMessage = '', email = '', enteredCompanyId = '') {
  const routeCompanyId = inventoryCompanyIdFromHash(window.location.hash);
  const companyId = enteredCompanyId || routeCompanyId;
  const safeCompanyId = /^(\d{4}|\d{10})$/.test(companyId) ? companyId : '';
  root!.innerHTML = renderLoginView(configurationError, message, safeCompanyId, infoMessage, email);
}

function renderAdminMfaSetup(email: string) {
  root!.innerHTML = renderAdminMfaEnrollmentView(email);
}

function renderPublicRoute() {
  const hash = window.location.hash;
  const sectionId = ['#como-funciona', '#planes', '#empresa'].includes(hash) ? hash.slice(1) : '';
  if (sectionId) {
    if (!root!.querySelector('.landing')) {
      root!.innerHTML = renderHomeView();
      requestAnimationFrame(() => document.getElementById(sectionId)?.scrollIntoView());
    }
    return;
  }

  const route = routeFromHash(hash);
  if (route === 'login') renderLogin();
  else if (route === 'inventory') {
    renderLogin('', 'Inicia sesión con tu ID de empresa para abrir el equipo del código QR.');
  } else root!.innerHTML = renderHomeView();
}

function roleName(role: Role) {
  return ({ admin: 'Administrador', agent: 'Agente', user: 'Solicitante' })[role];
}

function visibleTickets() {
  const scopedTickets = activeView === 'mine'
    ? tickets.filter((ticket) => ticket.createdBy === currentUser?.uid
      || ticketAssigneeIds(ticket, ticketTeams).includes(currentUser?.uid ?? ''))
    : tickets;
  return scopedTickets.filter((ticket) => {
    const matchesSearch = !search || [
      ticket.title,
      ticket.id,
      ticket.description,
      ticket.category,
      ticket.categoryType ?? '',
      ticket.issue ?? '',
      ticket.createdByName,
    ]
      .some((value) => value.toLocaleLowerCase().includes(search.toLocaleLowerCase()));
    return matchesSearch && (!statusFilter || ticket.status === statusFilter);
  });
}

function renderCompanyPanelApp() {
  if (!profile || !currentUser || activeView !== 'company-panel') return false;
  root!.innerHTML = renderCompanyPanelPreview(
    companyPanel,
    companyPanelCompanyId,
    companyPanelModule,
    companyPanelLoading,
    companyPanelLoadError,
    profile.name,
  );
  return true;
}

function renderApp() {
  const signedInUser = currentUser;
  if (!profile || !signedInUser) return;
  if (activeView === 'users' && !isAdmin()) activeView = 'mine';
  if (activeView === 'error-reports' && !isAdmin()) activeView = 'mine';
  if (activeView === 'reports' && !isAdmin()) activeView = 'mine';
  if (activeView === 'companies' && !isPlatformAdmin()) activeView = 'mine';
  if (activeView === 'company-panel' && !isPlatformAdmin()) activeView = 'mine';
  if (activeView === 'payments-admin' && !isPlatformAdmin()) activeView = 'mine';
  if (activeView === 'contracts-admin' && !isPlatformAdmin()) activeView = 'mine';
  if (activeView === 'tickets' && !isStaff()) activeView = 'mine';
  if (activeView === 'settings' && !isAdmin()) activeView = 'mine';
  if (activeView === 'contracts' && !isStaff()) activeView = 'mine';
  if (renderCompanyPanelApp()) return;
  root!.dataset.theme = appTheme;

  const openCount = tickets.filter((ticket) => ticket.status !== 'resuelto').length;
  const myOpenCount = tickets.filter((ticket) => ticket.status !== 'resuelto'
    && (ticket.createdBy === signedInUser.uid || ticketAssigneeIds(ticket, ticketTeams).includes(signedInUser.uid))).length;
  const viewTitle = activeView === 'reports' || activeView === 'error-reports'
    ? 'Información'
    : activeView === 'companies'
      ? 'Gestión de empresas'
    : activeView === 'company-panel'
      ? 'Panel de cliente'
    : activeView === 'settings'
    ? 'Configuración'
    : activeView === 'notifications'
      ? 'Notificaciones'
    : activeView === 'inventory'
      ? 'Inventario'
    : activeView === 'contracts'
      ? 'Contratos de equipos'
    : activeView === 'payments'
      ? 'Portal de pagos'
    : activeView === 'payments-admin'
      ? 'Pagos de clientes'
    : activeView === 'my-contracts'
      ? 'Mis contratos'
    : activeView === 'contracts-admin'
      ? 'Contratos de clientes'
    : activeView === 'users'
      ? 'Usuarios'
      : activeView === 'tickets'
        ? 'Tickets del equipo'
        : 'Mis tickets';
  const pageTitle = viewTitle;
  const pageDescription = activeView === 'reports'
    ? 'Resumen del desempeño de tu operación en Cenit.'
    : activeView === 'error-reports'
      ? isPlatformAdmin()
        ? 'Consulta los errores agrupados por empresa o revisa todos los errores recibidos.'
        : 'Revisa los errores reportados por el equipo.'
    : activeView === 'companies'
      ? 'Crea empresas y administra su suscripción y acceso.'
    : activeView === 'company-panel'
      ? `Vista de inspección de ${companyPanel?.companyName ?? companyPanelCompanyId}.`
    : activeView === 'settings'
      ? 'Administra categorías, equipos y asignación automática de tickets en tu empresa.'
    : activeView === 'notifications'
      ? 'Consulta los avisos sobre solicitudes, conversaciones y cambios.'
    : activeView === 'inventory'
      ? 'Consulta equipos, responsables, ubicaciones y mantenimiento.'
    : activeView === 'contracts'
      ? 'Registra la entrega de equipos, personaliza las condiciones y conserva las firmas en el expediente del activo.'
    : activeView === 'payments'
      ? 'Registra tus pagos mensuales, consulta tu plan y envía solicitudes de facturación.'
    : activeView === 'payments-admin'
      ? 'Verifica los pagos y solicitudes de todos los clientes de la plataforma en tiempo real.'
    : activeView === 'my-contracts'
      ? 'Consulta tus contratos de servicio y las facturas asociadas.'
    : activeView === 'contracts-admin'
      ? 'Crea contratos para los clientes de tus apps, envíalos por correo y gestiona sus facturas.'
    : activeView === 'users'
      ? 'Filtra usuarios, administra su acceso y consulta la última conexión.'
      : activeView === 'tickets'
        ? 'Solicitudes de toda la organización.'
        : 'Tus solicitudes y su avance.';

  root!.innerHTML = `
    <div class="app-shell">
      <aside class="sidebar">
        <div class="brand"><span class="brand-mark">C</span><span>Cenit</span></div>
        <p class="side-label">ESPACIO DE TRABAJO</p>
        <nav class="navigation" aria-label="Navegación principal">
          ${activeView === 'company-panel' ? `
            <div class="company-preview-sidebar">
              <p class="side-label">VISTA DE CLIENTE</p>
              <strong>${escapeHtml(companyPanel?.companyName ?? companyPanelCompanyId)}</strong>
              <small>${escapeHtml(companyPanelCompanyId)}</small>
              <span>Solo lectura</span>
            </div>
            <a class="nav-item selected" href="${routeHref('company-panel')}?company=${encodeURIComponent(companyPanelCompanyId)}"><span>⌂</span>Panel del cliente</a>
            <a class="nav-item" href="${routeHref('companies')}"><span>↩</span>Panel global</a>
          ` : `
          <a class="nav-item ${activeView === 'mine' ? 'selected' : ''}" href="${routeHref('mine')}"><span>▤</span>Mis tickets<span class="nav-count">${myOpenCount}</span></a>
          ${isStaff() ? `<a class="nav-item ${activeView === 'tickets' ? 'selected' : ''}" href="${routeHref('tickets')}"><span>▣</span>Todos los tickets${openCount ? `<span class="nav-count">${openCount}</span>` : ''}</a>` : ''}
          ${isAdmin() ? `<a class="nav-item ${['reports', 'error-reports'].includes(activeView) ? 'selected' : ''}" href="${routeHref('reports')}"><span>▤</span>Información</a>` : ''}
          ${isPlatformAdmin() ? `<a class="nav-item ${activeView === 'payments-admin' ? 'selected' : ''}" href="${routeHref('payments-admin')}"><span>◫</span>Pagos de clientes</a>` : ''}
          ${isPlatformAdmin() ? `<a class="nav-item ${activeView === 'contracts-admin' ? 'selected' : ''}" href="${routeHref('contracts-admin')}"><span>▧</span>Contratos de clientes</a>` : ''}
          ${isAdmin() ? `<details class="nav-group" ${['settings', 'users', 'companies'].includes(activeView) ? 'open' : ''}>
            <summary class="nav-item ${['settings', 'users', 'companies'].includes(activeView) ? 'selected' : ''}"><span>⚙</span>Configuración<span class="nav-group-chevron" aria-hidden="true">⌄</span></summary>
            <div class="nav-group-links">
              <a class="nav-subitem ${activeView === 'settings' ? 'selected' : ''}" href="${routeHref('settings')}">Ajustes</a>
              <a class="nav-subitem ${activeView === 'users' ? 'selected' : ''}" href="${routeHref('users')}">Usuarios</a>
              ${isPlatformAdmin() ? `<a class="nav-subitem ${activeView === 'companies' ? 'selected' : ''}" href="${routeHref('companies')}">Empresas</a>` : ''}
            </div>
          </details>` : ''}
          <a class="nav-item ${activeView === 'notifications' ? 'selected' : ''}" href="${routeHref('notifications')}"><span>♢</span>Notificaciones<span class="nav-count" data-notification-count ${userNotifications.some((notification) => !notification.read) ? '' : 'hidden'}>${userNotifications.filter((notification) => !notification.read).length || ''}</span></a>
          <a class="nav-item ${activeView === 'inventory' ? 'selected' : ''}" href="${routeHref('inventory')}"><span>▤</span>Inventario</a>
          ${isStaff() ? `<a class="nav-item ${activeView === 'contracts' ? 'selected' : ''}" href="${routeHref('contracts')}"><span>▧</span>Contratos de equipos</a>` : ''}
          <a class="nav-item ${activeView === 'payments' ? 'selected' : ''}" href="${routeHref('payments')}"><span>▥</span>Portal de pagos</a>
          <a class="nav-item ${activeView === 'my-contracts' ? 'selected' : ''}" href="${routeHref('my-contracts')}"><span>▧</span>Mis contratos</a>
          `}
        </nav>
        <div class="sidebar-bottom">
          <div class="user-summary"><span class="avatar">${escapeHtml(profile.name.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase())}</span><span class="user-meta"><strong>${escapeHtml(profile.name)}</strong><small>${roleName(profile.role)}</small></span></div>
          <button class="nav-item signout" data-action="signout"><span>↪</span>Cerrar sesión</button>
        </div>
      </aside>
      <main class="workspace">
        <header class="topbar"><span class="breadcrumbs">Cenit <span>/</span> ${pageTitle}</span><div class="topbar-actions"><button class="button secondary theme-toggle" type="button" data-action="toggle-theme" aria-label="Cambiar a modo ${appTheme === 'dark' ? 'claro' : 'oscuro'}" aria-pressed="${appTheme === 'light'}"><span aria-hidden="true">${appTheme === 'dark' ? '☀' : '☾'}</span><span class="theme-toggle-label">Modo ${appTheme === 'dark' ? 'claro' : 'oscuro'}</span></button>${activeView === 'company-panel' ? '' : '<button class="button secondary" type="button" data-action="report-error">Reportar error</button>'}<span class="online"><i></i> Conectado</span></div></header>
        <section class="page-content">
          ${activeView === 'reports' || activeView === 'error-reports' ? `
            <div class="page-heading">
              <div><p class="eyebrow">INFORMACIÓN</p><h1>Información</h1><p class="muted">${pageDescription}</p></div>
            </div>
            <nav class="information-tabs" aria-label="Información de Cenit">
              <a class="information-tab ${activeView === 'reports' ? 'selected' : ''}" href="${routeHref('reports')}">Resumen de operación</a>
              <a class="information-tab ${activeView === 'error-reports' ? 'selected' : ''}" href="${routeHref('error-reports')}">Registros de errores</a>
            </nav>` : activeView === 'companies' || activeView === 'inventory' || activeView === 'contracts' || activeView === 'payments' || activeView === 'payments-admin' || activeView === 'my-contracts' || activeView === 'contracts-admin' ? '' : `<div class="page-heading"><div><p class="eyebrow">GESTIÓN DE SOPORTE</p><h1>${pageTitle}</h1><p class="muted">${pageDescription}</p></div>
            ${activeView === 'users' ? '<button class="button primary" data-action="invite"><span>＋</span> Invitar usuario</button>' : activeView === 'settings' ? '' : '<button class="button primary" data-action="new-ticket"><span>＋</span> Nueva solicitud</button>'}
          </div>`}
          ${activeView === 'users' ? `<p class="notice">Empresa: <strong>${escapeHtml(companyName)}</strong> · Código ${escapeHtml(profile.companyId)}</p>` : ''}
          ${activeView === 'users' && usersHistoryLoadError ? `<div class="notice error" role="alert">No se pudo cargar la última conexión de algunos usuarios: ${escapeHtml(usersHistoryLoadError)}. La lista sigue disponible; vuelve a cargar para intentarlo de nuevo.</div>` : ''}
          ${ticketSettingsError && activeView !== 'settings' ? `<div class="notice error" role="alert">No se pudo cargar la configuración de tickets: ${escapeHtml(ticketSettingsError)}</div>` : ''}
          ${activeView === 'companies' ? renderCompanies(companies, companiesLoadError, currentUser?.email ?? '')
            : activeView === 'inventory' ? renderInventoryPage(
              inventoryAssets,
              inventoryCategories,
              inventoryLocations,
              currentUser?.uid ?? '',
              isStaff(),
              inventoryLoadError,
              inventoryLoading,
              inventorySearch,
              inventoryStatusFilter,
              inventoryCategoryFilter,
              inventoryArchiveFilter,
            )
            : activeView === 'contracts' ? renderEquipmentContractsPage(
              equipmentContracts,
              equipmentContractsLoading || inventoryLoading,
              equipmentContractsLoadError || inventoryLoadError,
            )
            : activeView === 'settings' ? renderTicketSettings(
              ticketCategories,
              ticketTeams,
              ticketRouting,
              users,
              ticketSettingsError,
              expandedTicketCategoryIndex,
              settingsClassificationExpanded,
              settingsFlowExpanded,
              departments,
              settingsDepartmentsExpanded,
              companyNotificationSettings,
            )
            : activeView === 'notifications' ? renderNotifications(userNotifications, notificationsLoadError, (notification) =>
              notification.createdAt?.toDate().toLocaleString('es', {
                dateStyle: 'medium',
                timeStyle: 'short',
              }) ?? 'Recibido recientemente')
            : activeView === 'users' ? renderUsersTable(users, roleName, currentUser?.uid ?? '', isAdmin(), userFilters) : activeView === 'reports'
            ? renderSystemReports(tickets, users, ticketTeams) : activeView === 'error-reports'
            ? reportsLoadError
              ? `<div class="notice error" role="alert">${escapeHtml(reportsLoadError)}</div>`
              : renderErrorReports(reports, (report) => report.createdAt?.toDate().toLocaleString('es', {
                dateStyle: 'medium',
                timeStyle: 'short',
              }) ?? 'Recibido recientemente', isPlatformAdmin(), errorReportsView, Boolean(supabaseStorage && supabaseStorageBucket), errorReportsCompanyFilter)
            : activeView === 'payments' ? renderPaymentsView(profile, companyName)
            : activeView === 'payments-admin' ? renderPlatformPaymentsView()
            : activeView === 'my-contracts' ? renderServiceContractsView(profile)
            : activeView === 'contracts-admin' ? renderPlatformContractsView()
            : `
            <div class="toolbar">
              <label class="search"><span>⌕</span><input id="search" type="search" placeholder="Buscar solicitudes..." value="${escapeHtml(search)}"></label>
              <select id="status-filter" aria-label="Filtrar por estado"><option value="">Todos los estados</option>${Object.entries(STATUS_LABELS).map(([key, label]) => `<option value="${key}" ${statusFilter === key ? 'selected' : ''}>${label}</option>`).join('')}</select>
              <span class="result-count">${visibleTickets().length} solicitudes</span>
            </div>
            ${renderTicketRows(visibleTickets(), isLate, users, ticketTeams, activeView === 'tickets' && isAdmin())}`}
        </section>
      </main>
    </div>
    <dialog id="modal" class="modal"></dialog>
    <div id="toast" role="status" aria-live="polite"></div>`;
  if (activeView === 'payments') mountPaymentsView(profile, companyName);
  if (activeView === 'payments-admin') mountPlatformPaymentsView(profile);
  if (activeView === 'my-contracts') mountServiceContractsView(profile);
  if (activeView === 'contracts-admin') mountPlatformContractsView(profile, companies);
}

async function renderCurrentRoute() {
  if (!profile || !currentUser) return;

  const requestedRoute = routeFromHash(window.location.hash);
  let nextRoute: AuthenticatedRoute = requestedRoute === 'home' || requestedRoute === 'login'
    ? 'mine'
    : requestedRoute;
  const missingCompanyPanelId = nextRoute === 'company-panel'
    && isPlatformAdmin()
    && !/^(\d{4}|\d{10})$/.test(companyIdFromHash(window.location.hash));
  if (missingCompanyPanelId) nextRoute = 'companies';
  if (((nextRoute === 'users' || nextRoute === 'reports' || nextRoute === 'error-reports' || nextRoute === 'settings') && !isAdmin())
    || ((nextRoute === 'tickets' || nextRoute === 'contracts') && !isStaff())
    || ((nextRoute === 'companies' || nextRoute === 'company-panel' || nextRoute === 'payments-admin' || nextRoute === 'contracts-admin') && !isPlatformAdmin())) {
    nextRoute = 'mine';
  }
  activeView = nextRoute;
  if (activeView === 'inventory' || activeView === 'contracts') {
    pendingInventoryAssetId = activeView === 'inventory' ? inventoryAssetIdFromHash(window.location.hash) : '';
    startInventoryListeners();
    if (activeView === 'contracts') startEquipmentContractsListener();
    else stopEquipmentContractsListener();
  } else {
    stopInventoryScanner();
    pendingInventoryAssetId = '';
    stopInventoryListeners();
    stopEquipmentContractsListener();
  }
  reportsLoadError = '';
  companiesLoadError = '';
  if (activeView === 'error-reports') {
    try {
      await loadReports();
    } catch (error) {
      reportsLoadError = errorText(error);
    }
  }
  if (activeView === 'companies') {
    try {
      await loadCompanies();
    } catch (error) {
      companiesLoadError = errorText(error);
    }
  }
  if (activeView === 'contracts-admin' && !companies.length) {
    try {
      await loadCompanies();
    } catch (error) {
      companiesLoadError = errorText(error);
    }
  }
  if (activeView === 'company-panel') {
    const hash = window.location.hash;
    const requestedCompanyId = companyIdFromHash(hash);
    companyPanelModule = companyPanelModuleFromHash(hash);
    if (companyPanelCompanyId !== requestedCompanyId || !companyPanel) {
      const panelLoad = loadCompanyPanel(requestedCompanyId);
      renderApp();
      await panelLoad;
    }
  }
  renderApp();
  if (missingCompanyPanelId) showToast('Selecciona “Ver panel” junto a una empresa para abrir su vista.');
  if (activeView === 'error-reports' && pendingErrorReportId) {
    const reportCard = [...root!.querySelectorAll<HTMLElement>('[data-report-id]')]
      .find((card) => card.dataset.reportId === pendingErrorReportId);
    if (reportCard) {
      pendingErrorReportId = '';
      reportCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
      reportCard.focus({ preventScroll: true });
    } else if (!reportsLoadError) {
      pendingErrorReportId = '';
      showToast('No se encontró el reporte asociado a esta notificación.');
    }
  }
  if (activeView === 'inventory' && pendingInventoryAssetId) {
    const asset = inventoryAssets.find((item) => item.id === pendingInventoryAssetId);
    if (asset) {
      const assetId = pendingInventoryAssetId;
      pendingInventoryAssetId = '';
      void openInventoryAsset(assetId);
    }
  }
  if (reportsLoadError) showToast(`No se pudieron cargar los reportes. ${reportsLoadError}`);

  const requestedCompanyId = companyIdFromHash(window.location.hash);
  const expectedHash = nextRoute === 'inventory' && inventoryAssetIdFromHash(window.location.hash)
    ? window.location.hash
    : nextRoute === 'company-panel' && requestedCompanyId
      ? companyPanelHref(requestedCompanyId, companyPanelModule)
      : routeHref(nextRoute);
  if (window.location.hash !== expectedHash) window.location.hash = expectedHash;
}

async function renderNewTicket() {
  await loadTicketSettings();
  if (ticketSettingsError || !ticketCategories.length) {
    showToast('No se pudo cargar la configuración de categorías. Contacta al administrador.');
    return;
  }
  const dialog = root!.querySelector<HTMLDialogElement>('#modal')!;
  dialog.innerHTML = renderNewTicketDialog(today(), ticketCategories, Boolean(supabaseStorage && supabaseStorageBucket));
  dialog.showModal();
}

async function renderTicketDetail(id: string) {
  const ticket = tickets.find((item) => item.id === id);
  if (!ticket) return;
  const dialog = root!.querySelector<HTMLDialogElement>('#modal')!;
  dialog.classList.add('ticket-detail-modal');
  dialog.onclose = () => dialog.classList.remove('ticket-detail-modal');
  dialog.innerHTML = '<div class="ticket-detail-loading">Cargando conversación…</div>';
  if (!dialog.open) dialog.showModal();
  const commentsRequest = getDocs(query(collection(db, 'tickets', id, 'comments'), orderBy('createdAt', 'asc')));
  const assetsRequest = isStaff() && profile
    ? getDocs(collection(db, 'companies', profile.companyId, 'inventoryAssets'))
      .then((snapshot) => {
        inventoryAssets = snapshot.docs.map((item) => ({ id: item.id, ...item.data() }) as InventoryAsset);
        inventoryAssets.sort((a, b) => a.assetTag.localeCompare(b.assetTag, 'es'));
        return '';
      })
      .catch((error: unknown) => {
        inventoryAssets = [];
        return errorText(error);
      })
    : Promise.resolve('');
  const [commentsSnapshot, linkedAssetLoadError] = await Promise.all([commentsRequest, assetsRequest]);
  const comments = commentsSnapshot.docs.map((item) => {
    const data = item.data();
    return {
      id: item.id,
      ...data,
      attachments: Array.isArray(data.attachments) ? data.attachments.filter(isTicketAttachment) : [],
    } as TicketComment;
  });
  dialog.innerHTML = renderTicketDetailDialog(ticket, comments, {
    isStaff: isStaff(),
    isAdmin: isAdmin(),
    users,
    teams: ticketTeams,
    currentUserId: currentUser?.uid ?? '',
    currentUserEmail: currentUser?.email ?? '',
    assets: isStaff() ? inventoryAssets : [],
    linkedAssetId: ticketAssetDrafts.get(id) ?? ticket.linkedAssetId ?? '',
    linkedAssetLoadError,
    isLate,
    formatDate: (timestamp) => timestamp?.toDate().toLocaleString('es', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }) ?? 'Ahora',
  }, Boolean(supabaseStorage && supabaseStorageBucket));
  const messages = dialog.querySelector<HTMLElement>('.ticket-chat-messages');
  if (messages) messages.scrollTop = messages.scrollHeight;
}

function updateInventoryPage() {
  const content = root!.querySelector<HTMLElement>('.page-content');
  if (!content || activeView !== 'inventory') return;
  content.innerHTML = renderInventoryPage(
    inventoryAssets,
    inventoryCategories,
    inventoryLocations,
    currentUser?.uid ?? '',
    isStaff(),
    inventoryLoadError,
    inventoryLoading,
    inventorySearch,
    inventoryStatusFilter,
    inventoryCategoryFilter,
    inventoryArchiveFilter,
  );
}

function updateEquipmentContractsPage() {
  const content = root!.querySelector<HTMLElement>('.page-content');
  if (!content || activeView !== 'contracts') return;
  content.innerHTML = renderEquipmentContractsPage(
    equipmentContracts,
    equipmentContractsLoading || inventoryLoading,
    equipmentContractsLoadError || inventoryLoadError,
  );
}

function showInventoryModal(
  content: string,
  layout: 'default' | 'form' | 'detail' | 'equipment-contract' = 'default',
) {
  const dialog = root!.querySelector<HTMLDialogElement>('#modal');
  if (!dialog) return;
  dialog.classList.remove('ticket-detail-modal', 'inventory-form-modal', 'inventory-detail-modal', 'equipment-contract-modal');
  if (layout === 'form') dialog.classList.add('inventory-form-modal');
  if (layout === 'detail') dialog.classList.add('inventory-detail-modal');
  if (layout === 'equipment-contract') dialog.classList.add('equipment-contract-modal');
  dialog.onclose = null;
  dialog.innerHTML = content;
  if (!dialog.open) dialog.showModal();
}

async function openInventoryAsset(id: string) {
  const storedAsset = inventoryAssets.find((item) => item.id === id);
  if (!storedAsset || !profile) return showToast('No tienes acceso a ese equipo o ya no existe.');
  if (storedAsset.archivedAt && !isStaff()) return showToast('Este equipo fue retirado del inventario.');
  const asset = {
    ...storedAsset,
    categoryName: inventoryCategories.find((category) => category.id === storedAsset.categoryId)?.name
      ?? storedAsset.categoryName,
    locationName: inventoryLocations.find((location) => location.id === storedAsset.locationId)?.name
      ?? storedAsset.locationName,
    attachments: Array.isArray(storedAsset.attachments)
      ? storedAsset.attachments.filter(isInventoryAttachment)
      : [],
  };
  try {
    const historyRequest = getDocs(query(
      collection(db, 'companies', profile.companyId, 'inventoryAssets', id, 'history'),
      orderBy('createdAt', 'desc'),
    ));
    const linkedTicketQuery = isStaff()
      ? query(
        collection(db, 'tickets'),
        where('companyId', '==', profile.companyId),
        where('linkedAssetId', '==', id),
      )
      : currentUser
        ? query(
          collection(db, 'tickets'),
          where('companyId', '==', profile.companyId),
          where('linkedAssetId', '==', id),
          where('createdBy', '==', currentUser.uid),
        )
        : null;
    const linkedTicketsRequest = linkedTicketQuery ? getDocs(linkedTicketQuery) : Promise.resolve(null);
    const [historySnapshot, linkedTicketsSnapshot] = await Promise.all([historyRequest, linkedTicketsRequest]);
    const history = historySnapshot.docs.map((item) => {
      const data = item.data();
      return {
        id: item.id,
        ...data,
        attachments: Array.isArray(data.attachments) ? data.attachments.filter(isInventoryAttachment) : [],
      } as InventoryHistoryEntry;
    });
    const linkedTickets = linkedTicketsSnapshot?.docs.map((item) => ({
      id: item.id,
      ...item.data(),
    }) as Ticket) ?? [];
    linkedTickets.sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
    tickets = [...new Map([...tickets, ...linkedTickets].map((ticket) => [ticket.id, ticket])).values()];
    showInventoryModal(
      renderInventoryDetailDialog(
        asset,
        history,
        isStaff(),
        Boolean(supabaseStorage && supabaseStorageBucket),
        linkedTickets,
      ),
      'detail',
    );
  } catch (error) {
    showToast(`No se pudo cargar la bitácora. ${errorText(error)}`);
  }
}

async function openInventoryCategoryHistory(id: string) {
  const category = inventoryCategories.find((item) => item.id === id);
  if (!category || !profile) return showToast('No se pudo identificar la categoría.');
  try {
    const historySnapshot = await getDocs(query(
      collection(db, 'companies', profile.companyId, 'inventoryCategories', id, 'history'),
      orderBy('createdAt', 'desc'),
    ));
    const history = historySnapshot.docs.map((item) => ({ id: item.id, ...item.data() }) as InventoryHistoryEntry);
    showInventoryModal(renderInventoryCategoryHistoryDialog(category, history));
  } catch (error) {
    showToast(`No se pudo cargar la bitácora de categoría. ${errorText(error)}`);
  }
}

async function openInventoryQr(
  id: string,
  assetOverride?: Pick<InventoryAsset, 'id' | 'assetTag' | 'name'>,
) {
  const storedAsset = inventoryAssets.find((item) => item.id === id);
  if (storedAsset?.archivedAt) return showToast('No se puede generar un QR para un equipo retirado.');
  const asset = assetOverride ?? inventoryAssets.find((item) => item.id === id);
  if (!asset) return showToast('No se pudo identificar el equipo.');
  const assetUrl = `${window.location.origin}${window.location.pathname}${routeHref('inventory')}?asset=${encodeURIComponent(asset.id)}&company=${encodeURIComponent(profile?.companyId ?? '')}`;
  try {
    const { default: QRCode } = await import('qrcode');
    const qrDataUrl = await QRCode.toDataURL(assetUrl, {
      errorCorrectionLevel: 'M',
      margin: 2,
      width: 280,
    });
    showInventoryModal(renderInventoryQrDialog(asset, qrDataUrl, assetUrl));
  } catch (error) {
    showToast(`No se pudo generar el código QR. ${errorText(error)}`);
  }
}

function stopInventoryScanner() {
  inventoryScannerGeneration += 1;
  inventoryScannerStop?.();
  inventoryScannerStop = null;
}

function inventoryAssetFromQr(value: string) {
  const assetTag = value.trim().toUpperCase();
  if (/^IT-[A-F0-9]{8}$/.test(assetTag)) {
    const asset = inventoryAssets.find((item) => item.assetTag === assetTag);
    if (!asset) throw new Error('No tienes acceso a ese equipo o ya no existe.');
    return asset;
  }

  const url = new URL(value);
  if (url.origin !== window.location.origin || routeFromHash(url.hash) !== 'inventory') {
    throw new Error('El QR no pertenece al inventario de esta empresa.');
  }
  const companyId = inventoryCompanyIdFromHash(url.hash);
  if (companyId && companyId !== profile?.companyId) {
    throw new Error('Este QR pertenece a otra empresa.');
  }
  const assetId = inventoryAssetIdFromHash(url.hash);
  if (!assetId) throw new Error('El QR no contiene un equipo válido.');
  const asset = inventoryAssets.find((item) => item.id === assetId);
  if (!asset) throw new Error('No tienes acceso a ese equipo o ya no existe.');
  return asset;
}

function handleInventoryScanResult(value: string) {
  try {
    const asset = inventoryAssetFromQr(value);
    stopInventoryScanner();
    const destination = `${routeHref('inventory')}?asset=${encodeURIComponent(asset.id)}&company=${encodeURIComponent(profile?.companyId ?? '')}`;
    if (window.location.hash === destination) void openInventoryAsset(asset.id);
    else window.location.hash = destination;
  } catch (error) {
    showToast(errorText(error));
  }
}

async function openInventoryScanner(
  onAssetSelected?: (asset: InventoryAsset) => void,
  onCancel?: () => void,
) {
  stopInventoryScanner();
  const generation = inventoryScannerGeneration;
  showInventoryModal(renderInventoryScannerDialog());
  const dialog = root!.querySelector<HTMLDialogElement>('#modal');
  const video = dialog?.querySelector<HTMLVideoElement>('#inventory-scanner-video');
  const status = dialog?.querySelector<HTMLElement>('.inventory-scanner-status');
  if (!dialog || !video || !status) return;
  dialog.onclose = () => {
    stopInventoryScanner();
    onCancel?.();
  };
  if (!navigator.mediaDevices?.getUserMedia) {
    status.textContent = 'Este navegador no permite acceso a la cámara. Usa una cámara compatible y HTTPS.';
    return;
  }

  try {
    const { BrowserQRCodeReader } = await import('@zxing/browser');
    const reader = new BrowserQRCodeReader();
    const controls = await reader.decodeFromVideoDevice(undefined, video, (result, _error, scannerControls) => {
      if (!result) return;
      scannerControls.stop();
      if (!onAssetSelected) {
        handleInventoryScanResult(result.getText());
        return;
      }
      try {
        const asset = inventoryAssetFromQr(result.getText());
        stopInventoryScanner();
        onAssetSelected(asset);
      } catch (error) {
        stopInventoryScanner();
        status.textContent = `No se pudo vincular el equipo. ${errorText(error)} Cierra y vuelve a intentar.`;
        showToast(errorText(error));
      }
    });
    if (generation !== inventoryScannerGeneration || !dialog.open) {
      controls.stop();
      return;
    }
    inventoryScannerStop = () => controls.stop();
    status.textContent = 'Alinea el código QR dentro del recuadro.';
  } catch (error) {
    if (generation === inventoryScannerGeneration && dialog.open) {
      status.textContent = 'No se pudo iniciar la cámara. Revisa los permisos del navegador y vuelve a intentar.';
      showToast(errorText(error));
    }
  }
}

function renderInvite() {
  const dialog = root!.querySelector<HTMLDialogElement>('#modal')!;
  dialog.innerHTML = renderInviteDialog(companyName, profile?.companyId ?? '', departments);
  if (!dialog.open) dialog.showModal();
}

function renderErrorReport() {
  const dialog = root!.querySelector<HTMLDialogElement>('#modal');
  if (!dialog) return;
  const email = currentUser?.email
    ?? root!.querySelector<HTMLInputElement>('#login-form [name="email"]')?.value.trim()
    ?? '';
  const companyId = profile?.companyId
    ?? root!.querySelector<HTMLInputElement>('#login-form [name="companyId"]')?.value.trim()
    ?? '';
  dialog.innerHTML = renderErrorReportDialog(
    email,
    window.location.hash.slice(0, 120),
    companyId,
    Boolean(profile),
    Boolean(supabaseStorage && supabaseStorageBucket),
    getConsoleErrorSnapshot(),
  );
  dialog.showModal();
}

function renderSalesContact(plan: SalesPlanId) {
  const dialog = root!.querySelector<HTMLDialogElement>('#modal');
  if (!dialog) return;
  dialog.innerHTML = renderSalesContactDialog(plan);
  dialog.showModal();
}

function updateTicketTypeOptions(categorySelect: HTMLSelectElement) {
  const form = categorySelect.form;
  const typeSelect = form?.querySelector<HTMLSelectElement>('[data-ticket-type]');
  const issueSelect = form?.querySelector<HTMLSelectElement>('[data-ticket-issue]');
  if (!form || !typeSelect || !issueSelect) return;
  const category = ticketCategories.find((item) => item.name === categorySelect.value);
  const types = category?.types ?? [];
  typeSelect.innerHTML = types.map((type) => `<option value="${escapeHtml(type.name)}">${escapeHtml(type.name)}</option>`).join('');
  updateTicketIssueOptions(typeSelect);
}

function updateTicketIssueOptions(typeSelect: HTMLSelectElement) {
  const form = typeSelect.form;
  const categorySelect = form?.querySelector<HTMLSelectElement>('[data-ticket-category]');
  const issueSelect = form?.querySelector<HTMLSelectElement>('[data-ticket-issue]');
  if (!form || !categorySelect || !issueSelect) return;
  const category = ticketCategories.find((item) => item.name === categorySelect.value);
  const type = category?.types.find((item) => item.name === typeSelect.value);
  issueSelect.innerHTML = (type?.issues ?? []).map((issue) => `<option value="${escapeHtml(issue)}">${escapeHtml(issue)}</option>`).join('');
}

function renderInviteConfirmation(email: string) {
  const dialog = root!.querySelector<HTMLDialogElement>('#modal')!;
  dialog.innerHTML = renderInviteConfirmationView(email);
}

function renderUserDepartment(user: UserProfile) {
  const dialog = root!.querySelector<HTMLDialogElement>('#modal');
  if (!dialog) return;
  dialog.innerHTML = renderUserDepartmentDialogView(user, departments);
  if (!dialog.open) dialog.showModal();
}

async function handleLogin(form: HTMLFormElement) {
  const data = new FormData(form);
  const companyId = String(data.get('companyId') ?? '').trim();
  const email = String(data.get('email') ?? '').trim();
  const password = String(data.get('password') ?? '');
  if (!/^(\d{4}|\d{10})$/.test(companyId)) {
    renderLogin('Ingresa el ID de empresa de 4 dígitos o el ID anterior de 10 dígitos.', '', email);
    return;
  }
  loginCompanyId = companyId;
  pendingLoginEmail = email;
  pendingLoginCompanyId = companyId;
  setBusy(true);
  try {
    await signInWithEmailAndPassword(auth, email, password);
  } catch (error) {
    loginCompanyId = '';
    pendingLoginEmail = '';
    pendingLoginCompanyId = '';
    renderLogin(errorText(error), '', email, companyId);
  } finally {
    setBusy(false);
  }
}

async function handleMfaChallenge(form: HTMLFormElement) {
  const user = currentUser;
  if (!user) {
    return renderLogin('La verificación expiró. Inicia sesión nuevamente.', '', pendingLoginEmail, pendingLoginCompanyId);
  }
  const code = String(new FormData(form).get('code') ?? '').trim();
  if (!/^\d{6}$/.test(code)) {
    root!.innerHTML = renderMfaChallengeView(
      pendingLoginEmail,
      pendingLoginCompanyId,
      'Ingresa el código de 6 dígitos de tu aplicación autenticadora.',
    );
    return;
  }

  setBusy(true);
  try {
    const result = await postVercelApi(
      '/api/admin-mfa',
      { action: 'verify', code },
      await user.getIdToken(),
    );
    if (typeof result.customToken !== 'string') {
      throw new Error('El servicio no completó la verificación MFA.');
    }
    await signInWithCustomToken(auth, result.customToken);
  } catch (error) {
    root!.innerHTML = renderMfaChallengeView(
      pendingLoginEmail,
      pendingLoginCompanyId,
      errorText(error),
    );
  } finally {
    setBusy(false);
  }
}

async function handleAdminMfaEmailSend() {
  if (!currentUser) return showToast('Inicia sesión nuevamente para continuar.');
  setBusy(true);
  try {
    await sendEmailVerification(currentUser);
    showToast('Enviamos un enlace de verificación a tu correo.');
  } catch (error) {
    showToast(errorText(error));
  } finally {
    setBusy(false);
  }
}

async function handleAdminMfaEmailCheck() {
  if (!currentUser) return showToast('Inicia sesión nuevamente para continuar.');
  try {
    await currentUser.reload();
    if (!currentUser.emailVerified) {
      return showToast('Aún no se confirma el correo. Abre el enlace y vuelve a comprobarlo.');
    }
    pendingLoginEmail = currentUser.email ?? '';
    pendingLoginCompanyId = loginCompanyId || pendingLoginCompanyId;
    pendingLoginMessage = 'Correo verificado. Inicia sesión nuevamente para configurar tu segundo factor.';
    loginCompanyId = '';
    await signOut(auth);
  } catch (error) {
    showToast(errorText(error));
  }
}

async function handleAdminMfaSetupStart(form: HTMLFormElement) {
  const user = currentUser;
  if (!user?.email) return showToast('La cuenta no tiene un correo válido.');
  if (!user.emailVerified) return showToast('Verifica tu correo antes de configurar MFA.');

  const password = String(new FormData(form).get('password') ?? '');
  if (!password) return showToast('Ingresa tu contraseña actual.');
  setBusy(true);
  mfaSetupInProgress = true;
  try {
    const credential = EmailAuthProvider.credential(user.email, password);
    await reauthenticateWithCredential(user, credential);
    const result = await postVercelApi(
      '/api/admin-mfa',
      { action: 'start-enrollment' },
      await user.getIdToken(true),
    );
    if (typeof result.secret !== 'string' || typeof result.otpauthUri !== 'string') {
      throw new Error('El servicio no pudo iniciar la configuración MFA.');
    }
    const { default: QRCode } = await import('qrcode');
    const qrCodeDataUrl = await QRCode.toDataURL(result.otpauthUri, {
      errorCorrectionLevel: 'M',
      margin: 2,
      width: 240,
    });
    pendingTotpSecret = result.secret;
    lastProcessedIdToken = await user.getIdToken();
    root!.innerHTML = renderAdminMfaEnrollmentView(user.email, qrCodeDataUrl, result.secret);
  } catch (error) {
    showToast(errorText(error));
  } finally {
    mfaSetupInProgress = false;
    setBusy(false);
  }
}

async function handleAdminMfaEnroll(form: HTMLFormElement) {
  const user = currentUser;
  const secret = pendingTotpSecret;
  if (!user || !secret) return showToast('La configuración expiró. Inicia el proceso nuevamente.');
  const code = String(new FormData(form).get('code') ?? '').trim();
  if (!/^\d{6}$/.test(code)) return showToast('Ingresa el código actual de 6 dígitos.');

  setBusy(true);
  try {
    const result = await postVercelApi(
      '/api/admin-mfa',
      { action: 'complete-enrollment', code },
      await user.getIdToken(),
    );
    if (typeof result.customToken !== 'string') {
      throw new Error('El servicio no completó la configuración MFA.');
    }
    pendingTotpSecret = null;
    pendingLoginEmail = user.email ?? '';
    pendingLoginCompanyId = loginCompanyId || pendingLoginCompanyId;
    await signInWithCustomToken(auth, result.customToken);
  } catch (error) {
    showToast(errorText(error));
  } finally {
    setBusy(false);
  }
}

async function cancelMfaChallenge() {
  const email = pendingLoginEmail;
  const companyId = pendingLoginCompanyId;
  loginCompanyId = '';
  pendingLoginEmail = email;
  pendingLoginCompanyId = companyId;
  pendingLoginMessage = 'Inicia sesión nuevamente para continuar.';
  await signOut(auth);
}

async function handleErrorReport(form: HTMLFormElement) {
  const data = new FormData(form);
  const userDescription = String(data.get('description') ?? '').trim();
  if (!userDescription) return;
  if (String(data.get('website') ?? '').trim()) return showToast('No se pudo procesar el reporte.');
  const consoleErrors = String(data.get('consoleErrors') ?? '').trim();
  const includeConsoleErrors = data.get('includeConsoleErrors') === 'on' && Boolean(consoleErrors);
  const consoleSection = '\n\nErrores de consola:\n';
  if (includeConsoleErrors && userDescription.length + consoleSection.length >= 2000) {
    return showToast('Acorta la descripción para incluir los errores técnicos detectados.');
  }
  const description = includeConsoleErrors
    ? `${userDescription}${consoleSection}${consoleErrors.slice(0, 2000 - userDescription.length - consoleSection.length)}`
    : userDescription;
  const files = Array.from(form.querySelector<HTMLInputElement>('[name="errorReportAttachments"]')?.files ?? []);
  const companyId = String(data.get('companyId') ?? '').trim();
  const validationError = validateErrorReportImages(files);
  if (validationError) return showToast(validationError);
  if (files.length && (!supabaseStorage || !supabaseStorageBucket)) {
    return showToast('Los adjuntos no están configurados. Define las variables de Supabase Storage.');
  }

  setBusy(true);
  try {
    const reportId = form.dataset.reportId;
    if (reportId) {
      if (!files.length) throw new Error('Selecciona las imágenes que quieres adjuntar al reporte.');
      form.dataset.uploadBatchId ??= window.crypto.randomUUID();
      await uploadErrorReportFiles(
        reportId,
        form.dataset.reportCompanyId ?? companyId,
        form.dataset.attachmentOwnerId ?? currentUser?.uid ?? 'anonymous',
        files,
        form.dataset.uploadToken,
        true,
        form.dataset.uploadBatchId,
      );
      root!.querySelector<HTMLDialogElement>('#modal')?.close();
      let message = 'Las imágenes se adjuntaron al reporte.';
      if (activeView === 'error-reports') {
        try {
          await loadReports();
        } catch (error) {
          reportsLoadError = errorText(error);
          message += ' No se pudo actualizar la bandeja.';
        }
        renderApp();
      }
      showToast(message);
      return;
    }

    const idToken = currentUser ? await currentUser.getIdToken() : undefined;
    const result = await postVercelApi('/api/send-error-report', {
      companyId,
      description,
      email: String(data.get('email') ?? '').trim(),
      route: String(data.get('route') ?? ''),
      website: String(data.get('website') ?? ''),
      attachmentsRequested: files.length > 0,
    }, idToken);
    if (result.saved !== true || typeof result.sent !== 'boolean') {
      throw new Error('El servicio no confirmó que el reporte quedó guardado.');
    }

    let message = result.sent
      ? 'Reporte enviado y guardado en la bandeja de Cenit.'
      : typeof result.message === 'string'
        ? result.message
        : 'Reporte guardado en Cenit, pero no se pudo enviar el correo.';
    if (result.notificationsSent === false) {
      message += ' No se pudieron enviar los avisos configurados.';
    }
    if (files.length) {
      if (typeof result.reportId !== 'string' || !result.reportId) {
        throw new Error('El reporte se guardó, pero el servicio no confirmó su identificador para adjuntar las imágenes.');
      }
      form.dataset.reportId = result.reportId;
      form.dataset.reportCompanyId = companyId;
      form.dataset.attachmentOwnerId = currentUser?.uid ?? 'anonymous';
      form.dataset.uploadBatchId ??= window.crypto.randomUUID();
      if (typeof result.uploadToken === 'string') form.dataset.uploadToken = result.uploadToken;
      if (!currentUser && !form.dataset.uploadToken) {
        throw new Error('El reporte se guardó, pero no se pudo autorizar la carga de las imágenes. Puedes volver a intentarlo.');
      }
      try {
        await uploadErrorReportFiles(
          result.reportId,
          companyId,
          form.dataset.attachmentOwnerId,
          files,
          form.dataset.uploadToken,
          true,
          form.dataset.uploadBatchId,
        );
      } catch (error) {
        throw new Error(`El reporte quedó guardado, pero no se pudieron adjuntar las imágenes. ${errorText(error)}`);
      }
      message += ' Las imágenes se adjuntaron al reporte.';
    }

    root!.querySelector<HTMLDialogElement>('#modal')?.close();
    if (activeView === 'error-reports') {
      try {
        await loadReports();
      } catch (error) {
        reportsLoadError = errorText(error);
        message += ' No se pudo actualizar la bandeja.';
      }
      renderApp();
    }
    showToast(message);
  } catch (error) {
    if (form.dataset.reportId) {
      const submitButton = form.querySelector<HTMLButtonElement>('button[type="submit"]');
      if (submitButton) submitButton.textContent = 'Reintentar adjuntos';
    }
    showToast(errorText(error));
  } finally {
    setBusy(false);
  }
}

async function handleCompanyCreate(form: HTMLFormElement) {
  if (!isPlatformAdmin() || !currentUser) return;
  const data = new FormData(form);
  setBusy(true);
  try {
    const idToken = await currentUser.getIdToken();
    const result = await postVercelApi('/api/platform-companies', {
      action: 'create',
      name: String(data.get('name') ?? '').trim(),
      adminName: String(data.get('adminName') ?? '').trim(),
      adminEmail: String(data.get('adminEmail') ?? '').trim(),
    }, idToken);
    if (typeof result.companyId !== 'string') {
      throw new Error('El servicio no confirmó la creación de la empresa.');
    }
    await loadCompanies();
    renderApp();
    form.reset();
    showToast(`Empresa creada. ID ${result.companyId}; invitación enviada al administrador.`);
  } catch (error) {
    showToast(errorText(error));
  } finally {
    setBusy(false);
  }
}

function notificationTestAttachmentError(files: File[]) {
  if (files.length > maxNotificationTestAttachments) {
    return `Puedes adjuntar hasta ${maxNotificationTestAttachments} archivos por prueba.`;
  }
  let totalBytes = 0;
  for (const file of files) {
    if (!file.name || file.name.length > 255 || file.size <= 0 || !ticketAttachmentContentType(file)) {
      return `Verifica el nombre o tipo del archivo ${file.name || 'seleccionado'}.`;
    }
    totalBytes += file.size;
    if (totalBytes > maxNotificationTestAttachmentBytes) {
      return 'Los archivos de prueba no pueden superar 2 MiB en total.';
    }
  }
  return '';
}

async function fileToBase64(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

async function handleCompanyNotificationTest(form: HTMLFormElement) {
  if (!isPlatformAdmin() || !currentUser) return;
  const data = new FormData(form);
  const companyId = String(data.get('companyId') ?? '').trim();
  const eventType = String(data.get('eventType') ?? '');
  const input = form.querySelector<HTMLInputElement>('[name="attachments"]');
  const files = Array.from(input?.files ?? []);
  const validationError = notificationTestAttachmentError(files);
  if (!companyId) return showToast('Selecciona una empresa activa para probar.');
  if (validationError) return showToast(validationError);

  setBusy(true);
  try {
    const attachments = await Promise.all(files.map(async (file) => {
      const contentType = ticketAttachmentContentType(file);
      if (!contentType) throw new Error(`El tipo de archivo no está permitido: ${file.name}`);
      return {
        name: file.name,
        contentType,
        size: file.size,
        content: await fileToBase64(file),
      };
    }));
    const result = await postVercelApi('/api/platform-companies', {
      action: 'test-notification',
      companyId,
      eventType,
      attachments,
    }, await currentUser.getIdToken());
    if (result.sent !== true) throw new Error('El servicio no confirmó el envío del correo de prueba.');
    const recipient = typeof result.recipient === 'string' ? result.recipient : currentUser.email;
    form.reset();
    form.querySelector<HTMLElement>('[data-company-test-files]')?.replaceChildren();
    showToast(`Correo de prueba enviado a ${recipient ?? 'tu cuenta de plataforma'}.`);
  } catch (error) {
    showToast(errorText(error));
  } finally {
    setBusy(false);
  }
}

async function updateManagedCompany(button: HTMLButtonElement, action: 'pause' | 'resume' | 'delete') {
  if (!isPlatformAdmin() || !currentUser) return;
  const companyId = button.dataset.id;
  if (!companyId) return showToast('No se pudo identificar la empresa.');

  const confirmation = action === 'pause'
    ? 'Pausar la suscripción bloqueará el acceso a todos los usuarios de esta empresa. ¿Continuar?'
    : action === 'delete'
      ? 'La empresa se marcará como eliminada y todos sus usuarios perderán acceso. Los datos se conservarán. ¿Continuar?'
      : 'Reactivar la suscripción permitirá nuevamente el acceso a los usuarios activos. ¿Continuar?';
  if (!window.confirm(confirmation)) return;

  try {
    const idToken = await currentUser.getIdToken();
    await postVercelApi('/api/platform-companies', { action, companyId }, idToken);
    await loadCompanies();
    renderApp();
    showToast(action === 'pause' ? 'Suscripción pausada y acceso bloqueado.'
      : action === 'delete' ? 'Empresa eliminada. Los datos se conservaron.'
        : 'Suscripción reactivada.');
  } catch (error) {
    showToast(errorText(error));
  }
}

async function showPaymentToken(companyId: string) {
  if (!isPlatformAdmin() || !currentUser) return;
  if (!window.confirm('Se generará un nuevo token de integración y el anterior dejará de funcionar. ¿Continuar?')) return;
  try {
    const idToken = await currentUser.getIdToken();
    const result = await postVercelApi('/api/platform-companies', { action: 'payment-token', companyId }, idToken);
    const token = typeof result.token === 'string' ? result.token : '';
    const dialog = root!.querySelector<HTMLDialogElement>('#modal');
    if (!dialog || !token) return showToast('No se pudo generar el token de pagos.');
    dialog.innerHTML = `
      <form method="dialog" class="dialog-content">
        <div class="dialog-heading">
          <div><p class="eyebrow">INTEGRACIÓN DE PAGOS</p><h2>Token de pagos</h2></div>
          <button class="icon-button" value="cancel" aria-label="Cerrar">×</button>
        </div>
        <p class="muted">Empresa <strong>${escapeHtml(companyId)}</strong>. Este token permite que otros sistemas (FacturaPro, Nexo) reporten pagos a Cenit. Se muestra una sola vez: guárdalo en un lugar seguro.</p>
        <label>Token generado<textarea readonly rows="2" onclick="this.select()">${escapeHtml(token)}</textarea></label>
        <p class="notice">Si generas otro token, el anterior dejará de funcionar.</p>
        <div class="dialog-actions"><button class="button primary" value="close">Entendido</button></div>
      </form>`;
    if (!dialog.open) dialog.showModal();
  } catch (error) {
    showToast(errorText(error));
  }
}

async function handleSalesContact(form: HTMLFormElement) {
  const data = new FormData(form);
  const plan = String(data.get('plan') ?? '');
  if (!isSalesPlanId(plan)) return showToast('Selecciona uno de los planes disponibles.');
  if (String(data.get('website') ?? '').trim()) return showToast('No se pudo procesar la solicitud.');
  setBusy(true);
  try {
    await sendVercelEmail('/api/contact-sales', {
      name: String(data.get('name') ?? '').trim(),
      company: String(data.get('company') ?? '').trim(),
      email: String(data.get('email') ?? '').trim(),
      phone: String(data.get('phone') ?? '').trim(),
      message: String(data.get('message') ?? '').trim(),
      plan,
      website: String(data.get('website') ?? ''),
    });
    root!.querySelector<HTMLDialogElement>('#modal')?.close();
    showToast('Solicitud enviada a ventas. Nos pondremos en contacto contigo.');
  } catch (error) {
    showToast(errorText(error));
  } finally {
    setBusy(false);
  }
}

async function handleTicketTeamsSave(form: HTMLFormElement) {
  if (!profile || !isAdmin()) return;
  let teams: TicketTeam[];
  try {
    teams = ticketTeamsFromForm(form, users);
  } catch (error) {
    showToast(errorText(error));
    return;
  }
  const routing = pruneTicketRouting(ticketRouting, ticketCategories, teams, users);
  setBusy(true);
  try {
    await setDoc(doc(db, 'companySettings', profile.companyId), {
      companyId: profile.companyId,
      ticketCategories: ticketCategoriesToMap(ticketCategories),
      ticketTeams: ticketTeamsToMap(teams),
      ticketRouting: ticketRoutingToMap(routing),
      supportUserIds: supportUserIds(),
      updatedAt: serverTimestamp(),
    }, { merge: true });
    ticketTeams = teams;
    ticketRouting = routing;
    ticketSettingsError = '';
    renderApp();
    showToast('Equipos guardados. Revisa las reglas de asignación si cambió algún miembro.');
  } catch (error) {
    showToast(errorText(error));
  } finally {
    setBusy(false);
  }
}

async function handleTicketRoutingSave(form: HTMLFormElement) {
  if (!profile || !isAdmin()) return;
  let routing: TicketRoutingMap;
  try {
    routing = ticketRoutingFromForm(form, ticketCategories, ticketTeams, users, ticketRouting);
  } catch (error) {
    showToast(errorText(error));
    return;
  }
  setBusy(true);
  try {
    await setDoc(doc(db, 'companySettings', profile.companyId), {
      companyId: profile.companyId,
      ticketCategories: ticketCategoriesToMap(ticketCategories),
      ticketTeams: ticketTeamsToMap(ticketTeams),
      ticketRouting: ticketRoutingToMap(routing),
      supportUserIds: supportUserIds(),
      updatedAt: serverTimestamp(),
    }, { merge: true });
    ticketRouting = routing;
    ticketSettingsError = '';
    renderApp();
    showToast('Flujo de asignación guardado.');
  } catch (error) {
    showToast(errorText(error));
  } finally {
    setBusy(false);
  }
}

async function handleNotificationSettingsSave(form: HTMLFormElement) {
  if (!profile || !isAdmin()) return;
  let settings: CompanyNotificationSettings;
  try {
    settings = notificationSettingsFromForm(form, users);
  } catch (error) {
    showToast(errorText(error));
    return;
  }
  setBusy(true);
  try {
    await setDoc(doc(db, 'companyNotificationSettings', profile.companyId), {
      companyId: profile.companyId,
      settings,
      updatedAt: serverTimestamp(),
    });
    companyNotificationSettings = settings;
    renderApp();
    showToast('Configuración de notificaciones guardada.');
  } catch (error) {
    showToast(errorText(error));
  } finally {
    setBusy(false);
  }
}

async function handleTicketCreate(form: HTMLFormElement) {
  if (!currentUser || !profile || ticketSettingsError) return;
  const ticketCompanyId = profile.companyId;
  const ticketCreatorId = currentUser.uid;
  const ticketCreatorName = profile.name;
  const data = new FormData(form);
  const title = String(data.get('title') ?? '').trim();
  if (!title) return;
  const attachmentInput = form.querySelector<HTMLInputElement>('[name="attachments"]');
  const files = Array.from(attachmentInput?.files ?? []);
  const attachmentError = validateTicketAttachments(files);
  if (attachmentError) return showToast(attachmentError);
  if (files.length && (!supabaseStorage || !supabaseStorageBucket)) {
    return showToast('Los adjuntos no están configurados. Define las variables de Supabase Storage.');
  }
  const category = String(data.get('category') ?? '');
  const categoryType = String(data.get('categoryType') ?? '');
  const issue = String(data.get('issue') ?? '');
  const configuredType = ticketCategories.find((item) => item.name === category)
    ?.types.find((item) => item.name === categoryType);
  if (!configuredType?.issues.includes(issue)) {
    showToast('Selecciona una categoría, tipo y falla válidos.');
    return;
  }
  const route = routeForTicket(ticketRouting, category, categoryType, issue);
  const assignedToIds = route?.userIds ?? [];
  const assignedTeamIds = route?.teamIds ?? [];
  setBusy(true);
  let ticketId = '';
  let ticketCreated = false;
  let attachmentsSaved = files.length === 0;
  let notificationFailed = false;
  let attachmentCommentId = '';
  const uploadedPaths: string[] = [];
  try {
    const ticketRef = doc(collection(db, 'tickets'));
    ticketId = ticketRef.id;
    const companyCode = companyTicketCode(companyName);
    await runTransaction(db, async (transaction) => {
      const counterRef = doc(db, 'companies', ticketCompanyId, 'ticketCounters', 'tickets');
      const counter = await transaction.get(counterRef);
      const lastNumber = counter.exists() ? counter.get('lastNumber') : 0;
      if (typeof lastNumber !== 'number' || !Number.isSafeInteger(lastNumber) || lastNumber < 0) {
        throw new Error('El contador de tiquetes de esta empresa no es válido.');
      }
      const ticketNumber = lastNumber + 1;
      if (!Number.isSafeInteger(ticketNumber) || ticketNumber > 999999999) {
        throw new Error('Se alcanzó el límite de numeración de tiquetes de esta empresa.');
      }
      transaction.set(counterRef, {
        companyId: ticketCompanyId,
        lastNumber: ticketNumber,
        lastTicketId: ticketRef.id,
        updatedAt: serverTimestamp(),
      });
      transaction.set(ticketRef, {
        companyId: ticketCompanyId,
        companyCode,
        ticketNumber,
        title,
        description: String(data.get('description') ?? '').trim(),
        category,
        categoryType,
        issue,
        priority: String(data.get('priority') ?? 'media') as Priority,
        status: 'abierto',
        createdBy: ticketCreatorId,
        createdByName: ticketCreatorName,
        assignedTo: assignedToIds[0] ?? null,
        assignedToIds,
        assignedTeamIds,
        createdAt: serverTimestamp(),
        dueDate: String(data.get('dueDate') ?? today()),
        updatedAt: serverTimestamp(),
        closedAt: null,
      });
    });
    ticketCreated = true;
    if (files.length) {
      const commentRef = doc(collection(db, 'tickets', ticketRef.id, 'comments'));
      attachmentCommentId = commentRef.id;
      const attachments = await uploadTicketAttachments(
        ticketRef.id,
        commentRef.id,
        files,
        profile.companyId,
        currentUser.uid,
        uploadedPaths,
      );
      await setDoc(commentRef, {
        authorId: currentUser.uid,
        authorName: profile.name,
        text: '',
        createdAt: serverTimestamp(),
        attachments,
      });
      attachmentsSaved = true;
    }
    try {
      await sendPlatformNotification('newTicket', ticketId);
    } catch (error) {
      notificationFailed = true;
      console.error('Ticket was created but its notification failed.', error);
    }
    if (attachmentCommentId) {
      try {
        await sendPlatformNotification('newComment', ticketId, { commentId: attachmentCommentId });
      } catch (error) {
        notificationFailed = true;
        console.error('Ticket attachment comment was saved but its notification failed.', error);
      }
    }
    root!.querySelector<HTMLDialogElement>('#modal')?.close();
    await loadTickets();
    renderApp();
    const successMessage = files.length ? 'Solicitud creada con adjuntos.' : 'Solicitud creada.';
    showToast(notificationFailed
      ? `${successMessage} No se pudo enviar el aviso a los destinatarios.`
      : successMessage);
  } catch (error) {
    if (ticketCreated) {
      if (!attachmentsSaved) {
        await cleanupTicketAttachmentUploads(ticketId, attachmentCommentId, uploadedPaths);
      }
      root!.querySelector<HTMLDialogElement>('#modal')?.close();
      try {
        await loadTickets();
        renderApp();
      } catch (refreshError) {
        showToast(`La solicitud se creó, pero no se pudo actualizar la lista: ${errorText(refreshError)}`);
        return;
      }
      const successMessage = files.length ? 'Solicitud creada con adjuntos.' : 'Solicitud creada.';
      showToast(attachmentsSaved
        ? successMessage
        : `La solicitud se creó, pero no se pudieron guardar los adjuntos: ${errorText(error)}`);
      return;
    }
    showToast(errorText(error));
  } finally {
    setBusy(false);
  }
}

async function handleTicketSettingsSave(form: HTMLFormElement) {
  if (!profile || !isAdmin()) return;
  let categories: TicketCategoryOption[];
  let routing: TicketRoutingMap;
  try {
    categories = ticketCategoriesFromForm(form, ticketCategories);
    routing = ticketRoutingFromClassificationForm(form, categories, ticketTeams, users, ticketRouting);
  } catch (error) {
    showToast(errorText(error));
    return;
  }
  setBusy(true);
  try {
    await setDoc(doc(db, 'companySettings', profile.companyId), {
      companyId: profile.companyId,
      ticketCategories: ticketCategoriesToMap(categories),
      ticketTeams: ticketTeamsToMap(ticketTeams),
      ticketRouting: ticketRoutingToMap(routing),
      supportUserIds: supportUserIds(),
      updatedAt: serverTimestamp(),
    }, { merge: true });
    ticketCategories = categories;
    ticketRouting = routing;
    ticketSettingsError = '';
    renderApp();
    showToast('Configuración de tickets guardada.');
  } catch (error) {
    showToast(errorText(error));
  } finally {
    setBusy(false);
  }
}

async function handleDepartmentSettingsSave(form: HTMLFormElement) {
  if (!profile || !isAdmin()) return;
  let updatedDepartments: string[];
  try {
    updatedDepartments = departmentsFromForm(form);
  } catch (error) {
    showToast(errorText(error));
    return;
  }
  setBusy(true);
  try {
    await setDoc(doc(db, 'companySettings', profile.companyId), {
      companyId: profile.companyId,
      ticketCategories: ticketCategoriesToMap(ticketCategories),
      ticketTeams: ticketTeamsToMap(ticketTeams),
      ticketRouting: ticketRoutingToMap(ticketRouting),
      supportUserIds: supportUserIds(),
      departments: updatedDepartments,
      updatedAt: serverTimestamp(),
    }, { merge: true });
    departments = updatedDepartments;
    ticketSettingsError = '';
    renderApp();
    showToast('Departamentos guardados. Las asignaciones actuales se mantienen.');
  } catch (error) {
    showToast(errorText(error));
  } finally {
    setBusy(false);
  }
}

async function handleInventoryAssetSave(form: HTMLFormElement) {
  if (!profile || !currentUser || !isStaff()) return;
  const assetId = form.dataset.assetId ?? '';
  const existing = assetId ? inventoryAssets.find((asset) => asset.id === assetId) : undefined;
  if (assetId && (!existing || existing.archivedAt)) return showToast('El equipo ya no está disponible para editar.');
  const data = new FormData(form);
  const reportInput = form.querySelector<HTMLInputElement>('[name="inventoryReports"]');
  const reportFiles = Array.from(reportInput?.files ?? []);
  const existingAttachments = Array.isArray(existing?.attachments)
    ? existing.attachments.filter(isInventoryAttachment)
    : [];
  const attachmentError = validateInventoryAttachments(reportFiles, 'reports', existingAttachments.length);
  if (attachmentError) return showToast(attachmentError);
  if (reportFiles.length && (!supabaseStorage || !supabaseStorageBucket)) {
    return showToast('Los adjuntos del inventario no están configurados. Define las variables de Supabase Storage.');
  }
  const name = String(data.get('name') ?? '').trim();
  const categoryId = String(data.get('categoryId') ?? '');
  const locationId = String(data.get('locationId') ?? '');
  const assignedToUid = String(data.get('assignedToUid') ?? '') || null;
  const category = inventoryCategories.find((item) => item.id === categoryId && item.active);
  const location = inventoryLocations.find((item) => item.id === locationId && item.active);
  const assignee = assignedToUid ? users.find((user) => user.uid === assignedToUid && user.active) : undefined;
  const rawStatus = String(data.get('status') ?? '');
  if (!name || name.length > 100 || !category || !location
    || (assignedToUid && !assignee)
    || !Object.hasOwn(INVENTORY_STATUS_LABELS, rawStatus)) {
    showToast('Revisa el nombre, categoría, ubicación, responsable y estado del equipo.');
    return;
  }
  let specifications: Record<string, string>;
  let specificationTypes: NonNullable<InventoryAsset['specificationTypes']>;
  try {
    ({ specifications, specificationTypes } = inventorySpecificationsFromForm(form));
  } catch (error) {
    showToast(errorText(error));
    return;
  }
  let status = rawStatus as InventoryStatus;
  if (assignedToUid && status === 'available') status = 'assigned';
  if (!assignedToUid && status === 'assigned') status = 'available';
  const nextAsset = {
    assetTag: existing?.assetTag ?? '',
    name,
    categoryId,
    categoryName: category.name,
    manufacturer: String(data.get('manufacturer') ?? '').trim(),
    model: String(data.get('model') ?? '').trim(),
    serialNumber: String(data.get('serialNumber') ?? '').trim(),
    status,
    assignedToUid,
    assignedToName: assignee?.name ?? null,
    locationId,
    locationName: location.name,
    purchaseDate: String(data.get('purchaseDate') ?? ''),
    lastMaintenanceDate: String(data.get('lastMaintenanceDate') ?? ''),
    lastInspectionDate: String(data.get('lastInspectionDate') ?? ''),
    notes: String(data.get('notes') ?? '').trim(),
    specifications,
    specificationTypes,
    createdByUid: existing?.createdByUid ?? currentUser.uid,
    createdByName: existing?.createdByName ?? profile.name,
    createdAt: existing?.createdAt ?? serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  const changes = existing ? [
    { field: 'nombre', before: existing.name, after: nextAsset.name },
    { field: 'categoría', before: existing.categoryName, after: nextAsset.categoryName },
    { field: 'estado', before: INVENTORY_STATUS_LABELS[existing.status], after: INVENTORY_STATUS_LABELS[nextAsset.status] },
    { field: 'responsable', before: existing.assignedToName ?? 'Sin asignar', after: nextAsset.assignedToName ?? 'Sin asignar' },
    { field: 'ubicación', before: existing.locationName, after: nextAsset.locationName },
    { field: 'fabricante', before: existing.manufacturer, after: nextAsset.manufacturer },
    { field: 'modelo', before: existing.model, after: nextAsset.model },
    { field: 'número de serie', before: existing.serialNumber, after: nextAsset.serialNumber },
    { field: 'fecha de compra', before: existing.purchaseDate, after: nextAsset.purchaseDate },
    { field: 'último mantenimiento', before: existing.lastMaintenanceDate, after: nextAsset.lastMaintenanceDate },
    { field: 'última revisión', before: existing.lastInspectionDate, after: nextAsset.lastInspectionDate },
    { field: 'notas', before: existing.notes ? 'con notas' : 'sin notas', after: nextAsset.notes ? 'con notas' : 'sin notas' },
  ].filter((change) => change.before !== change.after) : [];
  const previousSpecifications = existing?.specifications ?? {};
  const specificationChanges = Boolean(existing) && (
    JSON.stringify(Object.entries(previousSpecifications).sort(([a], [b]) => a.localeCompare(b)))
      !== JSON.stringify(Object.entries(specifications).sort(([a], [b]) => a.localeCompare(b)))
    || JSON.stringify(Object.entries(existing?.specificationTypes ?? {}).sort(([a], [b]) => a.localeCompare(b)))
      !== JSON.stringify(Object.entries(specificationTypes).sort(([a], [b]) => a.localeCompare(b)))
  );
  if (existing && !changes.length && !specificationChanges && !reportFiles.length) {
    root!.querySelector<HTMLDialogElement>('#modal')?.close();
    return showToast('No hay cambios para guardar.');
  }

  setBusy(true);
  let assetSaved = false;
  let attachmentsSaved = reportFiles.length === 0;
  const uploadedPaths: string[] = [];
  const reportBatchId = crypto.randomUUID().replaceAll('-', '');
  let savedAssetId = assetId;
  try {
    const assetCollection = collection(db, 'companies', profile.companyId, 'inventoryAssets');
    const assetRef = existing
      ? doc(db, 'companies', profile.companyId, 'inventoryAssets', existing.id)
      : doc(assetCollection);
    savedAssetId = assetRef.id;
    const assetTag = existing?.assetTag
      ?? `IT-${crypto.randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase()}`;
    const generateQr = data.get('generateQr') === 'true';
    const historyRef = doc(collection(assetRef, 'history'));
    const batch = writeBatch(db);
    batch.set(assetRef, {
      ...nextAsset,
      assetTag,
    }, { merge: Boolean(existing) });
    batch.set(historyRef, {
      type: existing ? 'updated' : 'created',
      description: existing
        ? changes.length || specificationChanges
          ? `Actualizó ${nextAsset.name}: ${[
          ...changes.map((change) => `${change.field}: ${change.before || '—'} → ${change.after || '—'}`),
          ...(specificationChanges ? ['especificaciones actualizadas'] : []),
            ].join('; ').slice(0, 500)}`
          : `Actualizó el registro del equipo ${nextAsset.name}.`
        : `Registró el equipo ${nextAsset.name} en ${category.name}.`,
      actorUid: currentUser.uid,
      actorName: profile.name,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    assetSaved = true;
    if (reportFiles.length) {
      const attachments = await uploadInventoryAttachments(
        assetRef.id,
        'reports',
        assetRef.id,
        reportBatchId,
        reportFiles,
        profile.companyId,
        currentUser.uid,
        uploadedPaths,
      );
      await updateDoc(assetRef, {
        attachments: [...existingAttachments, ...attachments],
        updatedAt: serverTimestamp(),
      });
      attachmentsSaved = true;
    }
    root!.querySelector<HTMLDialogElement>('#modal')?.close();
    showToast(reportFiles.length
      ? 'Equipo guardado con sus reportes adjuntos.'
      : existing ? 'Equipo actualizado y bitácora registrada.' : 'Equipo registrado en el inventario.');
    if (generateQr) {
      await openInventoryQr(assetRef.id, { id: assetRef.id, assetTag, name: nextAsset.name });
    }
  } catch (error) {
    if (!attachmentsSaved) {
      if (savedAssetId) {
        await cleanupInventoryAttachmentUploads(
          savedAssetId,
          'reports',
          savedAssetId,
          reportBatchId,
          uploadedPaths,
        );
      }
    }
    if (assetSaved) {
      root!.querySelector<HTMLDialogElement>('#modal')?.close();
      showToast(reportFiles.length && !attachmentsSaved
        ? `El equipo se guardó, pero no se pudieron guardar sus reportes: ${errorText(error)}`
        : `El equipo se guardó, pero ocurrió un problema adicional: ${errorText(error)}`);
    } else {
      showToast(errorText(error));
    }
  } finally {
    setBusy(false);
  }
}

async function handleInventoryDefinitionSave(form: HTMLFormElement) {
  if (!profile || !currentUser || !isStaff()) return;
  const kind = form.dataset.kind;
  if (kind !== 'category' && kind !== 'location') return showToast('Tipo de configuración no válido.');
  const id = form.dataset.id ?? '';
  const data = new FormData(form);
  const name = String(data.get('name') ?? '').trim();
  const description = String(data.get('description') ?? '').trim();
  let specificationFields: InventoryCategory['specificationFields'] = [];
  try {
    if (kind === 'category') specificationFields = inventorySpecificationFieldsFromForm(form);
  } catch (error) {
    showToast(errorText(error));
    return;
  }
  if (!name || name.length > 80 || description.length > 250) {
    showToast('Revisa el nombre y la descripción.');
    return;
  }
  const existing = kind === 'category'
    ? inventoryCategories.find((item) => item.id === id)
    : inventoryLocations.find((item) => item.id === id);
  const duplicate = kind === 'category'
    ? inventoryCategories.some((item) => item.id !== id && item.name.toLocaleLowerCase() === name.toLocaleLowerCase())
    : inventoryLocations.some((item) => item.id !== id && item.name.toLocaleLowerCase() === name.toLocaleLowerCase());
  if (duplicate) return showToast(`Ya existe una ${kind === 'category' ? 'categoría' : 'ubicación'} con ese nombre.`);

  setBusy(true);
  try {
    const collectionName = kind === 'category' ? 'inventoryCategories' : 'inventoryLocations';
    const collectionRef = collection(db, 'companies', profile.companyId, collectionName);
    const itemRef = id
      ? doc(db, 'companies', profile.companyId, collectionName, id)
      : doc(collectionRef);
    const batch = writeBatch(db);
    batch.set(itemRef, {
      name,
      description,
      active: existing?.active ?? true,
      ...(kind === 'category' ? { specificationFields } : {}),
      ...(!existing ? { createdAt: serverTimestamp() } : {}),
      updatedAt: serverTimestamp(),
    }, { merge: true });
    if (kind === 'category') {
      const historyRef = doc(collection(itemRef, 'history'));
      const oldSpecificationFields = existing && 'specificationFields' in existing
        ? existing.specificationFields ?? []
        : [];
      const specificationFieldsChanged = JSON.stringify(oldSpecificationFields)
        !== JSON.stringify(specificationFields);
      const specificationNames = specificationFields
        .map((field) => `${field.name} (${field.type})`);
      const historyDescription = existing
        ? `Actualizó la categoría ${existing.name} a ${name}${specificationFieldsChanged ? `; especificaciones: ${specificationNames.join(', ') || 'ninguna'}` : ''}.`
        : `Creó la categoría ${name}${specificationFields.length ? `; especificaciones: ${specificationNames.join(', ')}` : ''}.`;
      batch.set(historyRef, {
        type: 'category',
        description: historyDescription.slice(0, 550),
        actorUid: currentUser.uid,
        actorName: profile.name,
        createdAt: serverTimestamp(),
      });
    }
    await batch.commit();
    root!.querySelector<HTMLDialogElement>('#modal')?.close();
    showToast(`${kind === 'category' ? 'Categoría' : 'Ubicación'} guardada.`);
  } catch (error) {
    showToast(errorText(error));
  } finally {
    setBusy(false);
  }
}

async function handleInventoryLogSave(form: HTMLFormElement) {
  if (!profile || !currentUser || !isStaff()) return;
  const id = form.dataset.id;
  const asset = inventoryAssets.find((item) => item.id === id);
  const data = new FormData(form);
  const type = String(data.get('type') ?? '');
  const date = String(data.get('date') ?? '');
  const description = String(data.get('description') ?? '').trim();
  const files = [
    ...Array.from(form.querySelector<HTMLInputElement>('[name="inventoryImages"]')?.files ?? []),
    ...Array.from(form.querySelector<HTMLInputElement>('[name="inventoryHistoryReports"]')?.files ?? []),
  ];
  if (!asset || asset.archivedAt || !id || (type !== 'maintenance' && type !== 'inspection')
    || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !description || description.length > 500) {
    showToast('Revisa el tipo, fecha y detalle de la bitácora.');
    return;
  }
  const attachmentError = validateInventoryAttachments(files, 'history');
  if (attachmentError) return showToast(attachmentError);
  if (files.length && (!supabaseStorage || !supabaseStorageBucket)) {
    return showToast('Los adjuntos del inventario no están configurados. Define las variables de Supabase Storage.');
  }
  setBusy(true);
  const uploadedPaths: string[] = [];
  const historyRef = doc(collection(doc(db, 'companies', profile.companyId, 'inventoryAssets', id), 'history'));
  const batchId = crypto.randomUUID().replaceAll('-', '');
  let historySaved = false;
  try {
    const assetRef = doc(db, 'companies', profile.companyId, 'inventoryAssets', id);
    const attachments = files.length
      ? await uploadInventoryAttachments(
        id,
        'history',
        historyRef.id,
        batchId,
        files,
        profile.companyId,
        currentUser.uid,
        uploadedPaths,
      )
      : [];
    const batch = writeBatch(db);
    batch.update(assetRef, {
      ...(type === 'maintenance' ? { lastMaintenanceDate: date } : { lastInspectionDate: date }),
      updatedAt: serverTimestamp(),
    });
    batch.set(historyRef, {
      type,
      description: `${type === 'maintenance' ? 'Mantenimiento' : 'Revisión'} (${date}): ${description}`,
      actorUid: currentUser.uid,
      actorName: profile.name,
      createdAt: serverTimestamp(),
      ...(attachments.length ? { attachments } : {}),
    });
    await batch.commit();
    historySaved = true;
    inventoryAssets = inventoryAssets.map((item) => item.id === id
      ? { ...item, ...(type === 'maintenance' ? { lastMaintenanceDate: date } : { lastInspectionDate: date }) }
      : item);
    showToast(files.length ? 'Actividad y archivos guardados en la bitácora.' : 'Actividad guardada y equipo actualizado.');
    await openInventoryAsset(id);
    updateInventoryPage();
  } catch (error) {
    if (!historySaved) {
      await cleanupInventoryAttachmentUploads(id, 'history', historyRef.id, batchId, uploadedPaths);
    }
    showToast(errorText(error));
  } finally {
    setBusy(false);
  }
}

async function handleInventoryArchive(form: HTMLFormElement) {
  if (!profile || !currentUser || !isStaff()) return;
  const actorUid = currentUser.uid;
  const actorName = profile.name;
  const id = form.dataset.id ?? '';
  const asset = inventoryAssets.find((item) => item.id === id);
  const reason = String(new FormData(form).get('reason') ?? '').trim();
  if (!asset || asset.archivedAt) return showToast('El equipo ya fue retirado o no está disponible.');
  if (!reason || reason.length > 500) return showToast('Escribe un motivo de hasta 500 caracteres.');

  setBusy(true);
  try {
    const assetRef = doc(db, 'companies', profile.companyId, 'inventoryAssets', id);
    const historyRef = doc(collection(assetRef, 'history'));
    const archivedAt = Timestamp.now();
    const batch = writeBatch(db);
    batch.update(assetRef, {
      archivedAt: serverTimestamp(),
      archivedByUid: actorUid,
      archivedByName: actorName,
      archiveReason: reason,
      archiveEventId: historyRef.id,
      updatedAt: serverTimestamp(),
    });
    batch.set(historyRef, {
      type: 'archived',
      description: reason,
      actorUid,
      actorName,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    inventoryAssets = inventoryAssets.map((item) => item.id === id ? {
      ...item,
      archivedAt,
      archivedByUid: actorUid,
      archivedByName: actorName,
      archiveReason: reason,
      archiveEventId: historyRef.id,
      updatedAt: archivedAt,
    } : item);
    root!.querySelector<HTMLDialogElement>('#modal')?.close();
    updateInventoryPage();
    showToast('Equipo retirado y registrado en su bitácora.');
  } catch (error) {
    showToast(errorText(error));
  } finally {
    setBusy(false);
  }
}

async function handleInventoryRestore(form: HTMLFormElement) {
  if (!profile || !currentUser || !isStaff()) return;
  const id = form.dataset.id ?? '';
  const asset = inventoryAssets.find((item) => item.id === id);
  if (!asset?.archivedAt) return showToast('El equipo no está retirado o ya fue reintegrado.');

  setBusy(true);
  try {
    const assetRef = doc(db, 'companies', profile.companyId, 'inventoryAssets', id);
    const historyRef = doc(collection(assetRef, 'history'));
    const restoredAt = Timestamp.now();
    const batch = writeBatch(db);
    batch.update(assetRef, {
      archivedAt: deleteField(),
      archivedByUid: deleteField(),
      archivedByName: deleteField(),
      archiveReason: deleteField(),
      archiveEventId: deleteField(),
      restoreEventId: historyRef.id,
      updatedAt: serverTimestamp(),
    });
    batch.set(historyRef, {
      type: 'restored',
      description: 'Equipo reintegrado al inventario',
      actorUid: currentUser.uid,
      actorName: profile.name,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    inventoryAssets = inventoryAssets.map((item) => {
      if (item.id !== id) return item;
      const restoredAsset = { ...item, restoreEventId: historyRef.id, updatedAt: restoredAt };
      delete restoredAsset.archivedAt;
      delete restoredAsset.archivedByUid;
      delete restoredAsset.archivedByName;
      delete restoredAsset.archiveReason;
      delete restoredAsset.archiveEventId;
      return restoredAsset;
    });
    root!.querySelector<HTMLDialogElement>('#modal')?.close();
    updateInventoryPage();
    showToast('Equipo reintegrado y registrado en su bitácora.');
  } catch (error) {
    showToast(errorText(error));
  } finally {
    setBusy(false);
  }
}

function isEquipmentCondition(value: string): value is EquipmentContractDraft['condition'] {
  return value === 'new' || value === 'good' || value === 'fair' || value === 'damaged';
}

function equipmentContractFormValuesFrom(form: HTMLFormElement): EquipmentContractFormValues {
  const data = new FormData(form);
  const condition = String(data.get('condition') ?? '');
  return {
    assetId: String(data.get('assetId') ?? ''),
    recipientUid: String(data.get('recipientUid') ?? ''),
    condition: isEquipmentCondition(condition) ? condition : 'good',
    accessories: data.getAll('accessories').map((value) => String(value).trim()).filter(Boolean),
    observations: String(data.get('observations') ?? ''),
    clauses: String(data.get('clauses') ?? ''),
  };
}

function updateEquipmentContractAccessoryRows(form: HTMLFormElement) {
  const list = form.querySelector<HTMLElement>('[data-equipment-accessories]');
  if (!list) return;
  const rows = [...list.querySelectorAll<HTMLElement>('[data-equipment-accessory-row]')];
  if (!rows.length) {
    list.innerHTML = renderEquipmentContractAccessoryField(0, '', false);
    return;
  }
  rows.forEach((row, index) => {
    row.querySelector<HTMLInputElement>('input[name="accessories"]')?.setAttribute(
      'aria-label',
      `Artículo accesorio ${index + 1}`,
    );
    const removeButton = row.querySelector<HTMLButtonElement>('[data-action="remove-contract-accessory"]');
    if (removeButton) {
      removeButton.hidden = rows.length === 1;
      removeButton.setAttribute('aria-label', `Quitar artículo accesorio ${index + 1}`);
    }
  });
}

function handleEquipmentContractPreview(form: HTMLFormElement) {
  if (!profile || !currentUser || !isStaff()) return showToast('Solo el personal de soporte puede preparar contratos.');
  const values = equipmentContractFormValuesFrom(form);
  const asset = inventoryAssets.find((item) => item.id === values.assetId);
  const recipient = users.find((item) => item.uid === values.recipientUid && item.active);
  const accessories = values.accessories.join('\n');
  const observations = values.observations.trim();
  const clauses = values.clauses.trim();
  if (!asset || asset.archivedAt || !['available', 'assigned'].includes(asset.status)) {
    return showToast('El equipo seleccionado ya no está disponible para entrega.');
  }
  if (!recipient || recipient.companyId !== profile.companyId) {
    return showToast('Selecciona una persona activa de esta empresa.');
  }
  if (values.accessories.some((item) => item.length > 100)
    || accessories.length > 500 || observations.length > 1000
    || !clauses || clauses.length > 4000) {
    return showToast('Revisa la condición, accesorios, observaciones y cláusulas del contrato.');
  }
  equipmentContractDraft = {
    companyId: profile.companyId,
    companyName: companyName || profile.companyId,
    contractNumber: `CT-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
    assetId: asset.id,
    assetTag: asset.assetTag,
    assetName: asset.name,
    categoryName: inventoryCategories.find((item) => item.id === asset.categoryId)?.name ?? asset.categoryName,
    manufacturer: asset.manufacturer,
    model: asset.model,
    serialNumber: asset.serialNumber,
    specifications: Object.fromEntries(Object.entries(asset.specifications ?? {})
      .filter(([name, value]) => name.length <= 60 && typeof value === 'string' && value.trim() && value.length <= 200)
      .slice(0, 30)),
    recipientUid: recipient.uid,
    recipientName: recipient.name,
    recipientEmail: recipient.email,
    recipientDepartment: recipient.department,
    previousRecipientUid: asset.assignedToUid,
    previousRecipientName: asset.assignedToName,
    deliveredByUid: currentUser.uid,
    deliveredByName: profile.name,
    condition: values.condition,
    accessories,
    observations,
    clauses,
    preparedAt: new Date(),
  };
  equipmentContractFormValues = null;
  showInventoryModal(renderEquipmentContractPreview(equipmentContractDraft, true), 'equipment-contract');
}

function equipmentContractSignatures() {
  const recipient = root!.querySelector<HTMLCanvasElement>('[data-equipment-signature="recipient"]');
  const deliverer = root!.querySelector<HTMLCanvasElement>('[data-equipment-signature="deliverer"]');
  if (!recipient?.dataset.signed || !deliverer?.dataset.signed) {
    showToast('Ambas personas deben dibujar su firma antes de guardar.');
    return null;
  }
  const recipientSignature = recipient.toDataURL('image/png');
  const delivererSignature = deliverer.toDataURL('image/png');
  if (recipientSignature.length > 100000 || delivererSignature.length > 100000) {
    showToast('Una firma supera el tamaño permitido. Vuelve a dibujarla con trazos más sencillos.');
    return null;
  }
  return { recipientSignature, delivererSignature };
}

async function handleEquipmentContractSave() {
  if (!profile || !currentUser || !isStaff() || !equipmentContractDraft) {
    return showToast('No se pudo identificar la entrega o no tienes permiso para guardarla.');
  }
  if (equipmentContractSaving) return;
  const signatures = equipmentContractSignatures();
  if (!signatures) return;
  const asset = inventoryAssets.find((item) => item.id === equipmentContractDraft!.assetId);
  if (!asset || asset.archivedAt || !['available', 'assigned'].includes(asset.status)) {
    return showToast('El equipo ya no está disponible. Actualiza la lista y prepara otra entrega.');
  }

  const draft = equipmentContractDraft;
  const contractRef = doc(collection(db, 'companies', profile.companyId, 'equipmentContracts'));
  const assetRef = doc(db, 'companies', profile.companyId, 'inventoryAssets', draft.assetId);
  const historyRef = doc(collection(assetRef, 'history'));
  const { preparedAt: _preparedAt, ...contractData } = draft;
  const saveButton = root!.querySelector<HTMLButtonElement>('[data-action="save-equipment-contract"]');
  equipmentContractSaving = true;
  if (saveButton) saveButton.disabled = true;
  setBusy(true);
  try {
    const recipientRef = doc(db, 'users', draft.recipientUid);
    const [currentAssetSnapshot, recipientSnapshot] = await Promise.all([
      getDoc(assetRef),
      getDoc(recipientRef),
    ]);
    if (!currentAssetSnapshot.exists() || !recipientSnapshot.exists()) {
      throw new Error('No se encontró el equipo o la persona receptora en Firestore. Recarga la página e inténtalo de nuevo.');
    }

    const currentAsset = currentAssetSnapshot.data() as InventoryAsset;
    const recipient = recipientSnapshot.data() as UserProfile;
    const staleFields = [
      currentAsset.assetTag !== draft.assetTag && 'código del equipo',
      currentAsset.name !== draft.assetName && 'nombre del equipo',
      currentAsset.manufacturer !== draft.manufacturer && 'fabricante',
      currentAsset.model !== draft.model && 'modelo',
      currentAsset.serialNumber !== draft.serialNumber && 'número de serie',
      currentAsset.assignedToUid !== draft.previousRecipientUid && 'responsable anterior',
      currentAsset.assignedToName !== draft.previousRecipientName && 'nombre del responsable anterior',
      recipient.active !== true && 'estado de la persona receptora',
      recipient.companyId !== draft.companyId && 'empresa de la persona receptora',
      recipient.name !== draft.recipientName && 'nombre de la persona receptora',
      recipient.email !== draft.recipientEmail && 'correo de la persona receptora',
      recipient.department !== draft.recipientDepartment && 'departamento de la persona receptora',
      currentAsset.archivedAt !== undefined && 'estado de archivo del equipo',
      !['available', 'assigned'].includes(currentAsset.status) && 'estado del equipo',
    ].filter((field): field is string => Boolean(field));
    if (staleFields.length) {
      throw new Error(`No se guardó porque cambiaron estos datos: ${staleFields.join(', ')}. Cierra la vista previa y prepara el contrato otra vez.`);
    }

    const batch = writeBatch(db);
    batch.update(assetRef, {
      status: 'assigned',
      assignedToUid: draft.recipientUid,
      assignedToName: draft.recipientName,
      latestEquipmentContractId: contractRef.id,
      updatedAt: serverTimestamp(),
    });
    batch.set(contractRef, {
      ...contractData,
      historyEntryId: historyRef.id,
      ...signatures,
      deliveredAt: serverTimestamp(),
    });
    batch.set(historyRef, {
      type: 'delivery',
      description: `Contrato ${draft.contractNumber} entregado a ${draft.recipientName}`,
      contractId: contractRef.id,
      actorUid: currentUser.uid,
      actorName: profile.name,
      createdAt: serverTimestamp(),
    });
    await batch.commit();

    const savedContract: EquipmentContract = {
      ...contractData,
      id: contractRef.id,
      historyEntryId: historyRef.id,
      ...signatures,
      deliveredAt: Timestamp.now(),
    };
    equipmentContracts = [savedContract, ...equipmentContracts.filter((item) => item.id !== savedContract.id)];
    inventoryAssets = inventoryAssets.map((item) => item.id === asset.id ? {
      ...item,
      status: 'assigned',
      assignedToUid: draft.recipientUid,
      assignedToName: draft.recipientName,
      latestEquipmentContractId: contractRef.id,
      updatedAt: savedContract.deliveredAt,
    } : item);
    updateEquipmentContractsPage();
    equipmentContractDraft = null;
    updateInventoryPage();
    showInventoryModal(renderEquipmentContractPreview(savedContract, false), 'equipment-contract');
    showToast('Contrato guardado; la asignación y la bitácora del equipo quedaron registradas.');
  } catch (error) {
    console.error('Equipment contract save failed', error);
    showToast(errorText(error));
  } finally {
    equipmentContractSaving = false;
    if (saveButton?.isConnected && equipmentContractDraft) saveButton.disabled = false;
    setBusy(false);
  }
}

async function openEquipmentContract(id: string) {
  if (!profile || !isStaff()) return showToast('No tienes permiso para consultar contratos.');
  try {
    const contract = equipmentContracts.find((item) => item.id === id);
    const savedContract = contract ?? await getDoc(doc(db, 'companies', profile.companyId, 'equipmentContracts', id))
      .then((snapshot) => snapshot.exists()
        ? { id: snapshot.id, ...snapshot.data() } as EquipmentContract
        : null);
    if (!savedContract) return showToast('No se encontró el contrato solicitado.');
    showInventoryModal(renderEquipmentContractPreview(savedContract, false), 'equipment-contract');
  } catch (error) {
    showToast(`No se pudo abrir el contrato. ${errorText(error)}`);
  }
}

function selectTicketAsset(button: HTMLButtonElement) {
  if (!isStaff()) return showToast('Solo un administrador o agente puede vincular un equipo.');
  const section = button.closest<HTMLElement>('.ticket-equipment-link');
  const ticketId = section?.dataset.ticketId;
  const asset = inventoryAssets.find((item) => item.id === button.dataset.id && !item.archivedAt);
  const linkedAssetField = section?.querySelector<HTMLInputElement>('[data-ticket-linked-asset-id]');
  const selectedAsset = section?.querySelector<HTMLElement>('[data-ticket-selected-asset]');
  const search = section?.querySelector<HTMLInputElement>('[data-ticket-asset-search]');
  const results = section?.querySelector<HTMLElement>('[data-ticket-asset-results]');
  if (!ticketId || !asset || !linkedAssetField || !selectedAsset || !search || !results) {
    return showToast('No se pudo seleccionar el equipo.');
  }
  ticketAssetDrafts.set(ticketId, asset.id);
  linkedAssetField.value = asset.id;
  selectedAsset.innerHTML = renderTicketAssetSelection(asset, asset.id, true);
  search.value = '';
  results.innerHTML = renderTicketAssetSearchResults(inventoryAssets, '');
}

function clearTicketAssetSelection(button: HTMLButtonElement) {
  if (!isStaff()) return showToast('Solo un administrador o agente puede quitar el vínculo.');
  const section = button.closest<HTMLElement>('.ticket-equipment-link');
  const ticketId = section?.dataset.ticketId;
  const linkedAssetField = section?.querySelector<HTMLInputElement>('[data-ticket-linked-asset-id]');
  const selectedAsset = section?.querySelector<HTMLElement>('[data-ticket-selected-asset]');
  if (!ticketId || !linkedAssetField || !selectedAsset) return;
  ticketAssetDrafts.set(ticketId, '');
  linkedAssetField.value = '';
  selectedAsset.innerHTML = renderTicketAssetSelection(undefined, '', true);
}

async function saveTicketAssetLink(button: HTMLButtonElement) {
  const id = button.dataset.id;
  const ticket = tickets.find((item) => item.id === id);
  const section = button.closest<HTMLElement>('.ticket-equipment-link');
  const linkedAssetField = section?.querySelector<HTMLInputElement>('[data-ticket-linked-asset-id]');
  if (!isStaff() || !currentUser || !id || !ticket || ticket.status === 'anulado' || !linkedAssetField) {
    return showToast('No tienes permiso para vincular un equipo.');
  }
  const linkedAssetId = linkedAssetField.value.trim();
  if (linkedAssetId && !inventoryAssets.some((asset) => asset.id === linkedAssetId && !asset.archivedAt)) {
    return showToast('El equipo seleccionado no está disponible en el inventario de tu empresa.');
  }
  if ((ticket.linkedAssetId ?? '') === linkedAssetId) {
    ticketAssetDrafts.delete(id);
    return showToast('El vínculo del equipo no tiene cambios.');
  }

  button.disabled = true;
  try {
    await updateDoc(doc(db, 'tickets', id), {
      linkedAssetId: linkedAssetId || null,
      updatedAt: serverTimestamp(),
    });
    ticketAssetDrafts.delete(id);
    await loadTickets();
    renderApp();
    await renderTicketDetail(id);
    showToast(linkedAssetId ? 'Equipo vinculado al ticket y agregado a su expediente.' : 'Vínculo del equipo eliminado.');
  } catch (error) {
    showToast(errorText(error));
  } finally {
    button.disabled = false;
  }
}

async function scanTicketAsset(button: HTMLButtonElement) {
  if (!isStaff()) return showToast('Solo un administrador o agente puede vincular un equipo.');
  const id = button.dataset.id;
  if (tickets.find((ticket) => ticket.id === id)?.status === 'anulado') {
    return showToast('No se puede vincular un equipo a un tiquete anulado.');
  }
  const section = button.closest<HTMLElement>('.ticket-equipment-link');
  const linkedAssetField = section?.querySelector<HTMLInputElement>('[data-ticket-linked-asset-id]');
  if (!id || !linkedAssetField) return showToast('No se pudo identificar el ticket.');
  ticketAssetDrafts.set(id, linkedAssetField.value);
  await openInventoryScanner(
    (asset) => {
      ticketAssetDrafts.set(id, asset.id);
      void renderTicketDetail(id);
    },
    () => {
      void renderTicketDetail(id);
    },
  );
}

async function handleDeleteUser(button: HTMLButtonElement) {
  if (!isAdmin() || !currentUser) return showToast('Solo un administrador puede eliminar usuarios.');
  const uid = button.dataset.id;
  const name = button.dataset.name?.trim();
  if (!uid || !name) return showToast('No se pudo identificar al usuario seleccionado.');
  if (!window.confirm(`¿Eliminar el acceso de ${name}? La cuenta se conservará para que pueda solicitar una revisión si cree que es un error.`)) {
    return;
  }

  button.disabled = true;
  try {
    const idToken = await currentUser.getIdToken();
    const result = await postVercelApi('/api/delete-user', { uid }, idToken);
    if (result.deleted !== true) throw new Error('El servicio no confirmó la eliminación del acceso.');
    try {
      await loadUsers();
      renderApp();
      showToast(result.alreadyDeleted === true ? 'El acceso de este usuario ya estaba eliminado.' : 'Acceso del usuario eliminado.');
    } catch (error) {
      users = users.map((user) => user.uid === uid ? { ...user, active: false } : user);
      renderApp();
      showToast(`Acceso eliminado, pero no se pudo actualizar la lista: ${errorText(error)}`);
    }
  } catch (error) {
    button.disabled = false;
    showToast(errorText(error));
  }
}

async function handleReactivateUser(button: HTMLButtonElement) {
  if (!isAdmin() || !currentUser) return showToast('Solo un administrador puede reactivar usuarios.');
  const uid = button.dataset.id;
  const name = button.dataset.name?.trim();
  if (!uid || !name) return showToast('No se pudo identificar al usuario seleccionado.');
  if (!window.confirm(`¿Reactivar el acceso de ${name}? La persona podrá volver a iniciar sesión.`)) return;

  button.disabled = true;
  try {
    const result = await postVercelApi(
      '/api/reactivate-user',
      { uid },
      await currentUser.getIdToken(),
    );
    if (result.reactivated !== true) {
      throw new Error('El servicio no confirmó la reactivación del usuario.');
    }
    await loadUsers();
    renderApp();
    showToast(result.alreadyActive === true
      ? 'El acceso de este usuario ya estaba activo.'
      : 'Acceso del usuario reactivado.');
  } catch (error) {
    button.disabled = false;
    showToast(errorText(error));
  }
}

function downloadUsersHistory() {
  if (!isAdmin() || !profile) return showToast('Solo un administrador puede descargar el histórico de usuarios.');
  if (usersHistoryLoadError) {
    return showToast(`No se puede descargar el histórico porque falta cargar la última conexión: ${usersHistoryLoadError}`);
  }
  const exportedUsers = filterUsers(users, userFilters);
  const blob = new Blob([buildUsersHistoryCsv(exportedUsers, roleName)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `historico-usuarios-${profile.companyId}-${today()}.csv`;
  link.click();
  URL.revokeObjectURL(url);
  showToast(`Histórico de ${exportedUsers.length} usuarios descargado.`);
}

function downloadCompanyPanelCsv(kind: 'inventory' | 'contracts') {
  if (!isPlatformAdmin()
    || activeView !== 'company-panel'
    || !companyPanel
    || companyPanel.companyId !== companyPanelCompanyId) {
    return showToast('No se pudo identificar la empresa para preparar la descarga.');
  }
  const csv = kind === 'inventory'
    ? buildCompanyInventoryCsv(companyPanel.companyName, companyPanel.companyId, companyPanel.assets)
    : buildCompanyContractsCsv(companyPanel.companyName, companyPanel.companyId, companyPanel.contracts);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${kind === 'inventory' ? 'inventario' : 'contratos'}-${companyPanel.companyId}-${today()}.csv`;
  link.click();
  URL.revokeObjectURL(url);
  const count = kind === 'inventory' ? companyPanel.assets.length : companyPanel.contracts.length;
  showToast(`Se descargaron ${count} registros de ${companyPanel.companyName}.`);
}

async function handleUserDepartmentSave(form: HTMLFormElement) {
  if (!isAdmin() || !currentUser) return showToast('Solo un administrador puede cambiar departamentos.');
  const uid = form.dataset.id;
  const department = String(new FormData(form).get('department') ?? '').trim();
  if (!uid) return showToast('No se pudo identificar al usuario seleccionado.');
  if (department.length > 120) return showToast('El departamento no puede superar los 120 caracteres.');

  setBusy(true);
  let saved = false;
  try {
    const idToken = await currentUser.getIdToken();
    const result = await postVercelApi('/api/update-user-department', { uid, department }, idToken);
    if (result.updated !== true || result.department !== department) {
      throw new Error('El servicio no confirmó el cambio de departamento.');
    }
    if (result.unchanged === true) {
      root!.querySelector<HTMLDialogElement>('#modal')?.close();
      showToast('El departamento no tuvo cambios.');
      return;
    }

    saved = true;
    users = users.map((user) => user.uid === uid ? { ...user, department } : user);
    root!.querySelector<HTMLDialogElement>('#modal')?.close();
    renderApp();
    try {
      await loadUsers();
      renderApp();
      showToast('Departamento actualizado.');
    } catch (error) {
      showToast(`Departamento actualizado, pero no se pudo refrescar la lista: ${errorText(error)}`);
    }
  } catch (error) {
    if (saved) {
      users = users.map((user) => user.uid === uid ? { ...user, department } : user);
      renderApp();
      showToast(`Departamento actualizado, pero no se pudo refrescar la vista: ${errorText(error)}`);
    } else {
      showToast(errorText(error));
    }
  } finally {
    setBusy(false);
  }
}

async function handleInvite(form: HTMLFormElement) {
  const data = new FormData(form);
  if (!currentUser) return;
  setBusy(true);
  try {
    const idToken = await currentUser.getIdToken();
    const result = await postVercelApi('/api/invite-user', {
      email: String(data.get('email') ?? '').trim(),
      name: String(data.get('name') ?? '').trim(),
      department: String(data.get('department') ?? '').trim(),
      role: String(data.get('role') ?? 'user') as Role,
    }, idToken);
    if (typeof result.email !== 'string' || result.sent !== true) {
      throw new Error('El servicio no confirmó el envío de la invitación.');
    }
    renderInviteConfirmation(result.email);
    await loadUsers();
  } catch (error) {
    showToast(errorText(error));
  } finally {
    setBusy(false);
  }
}

async function handleComment(form: HTMLFormElement) {
  if (!currentUser || !profile) return;
  const data = new FormData(form);
  const text = String(data.get('comment') ?? '').trim();
  const attachmentInput = form.querySelector<HTMLInputElement>('[name="attachments"]');
  const files = Array.from(attachmentInput?.files ?? []);
  const id = form.dataset.id;
  if (!id) return;
  if (tickets.find((ticket) => ticket.id === id)?.status === 'anulado') {
    return showToast('No se puede comentar en un tiquete anulado.');
  }
  if (!text && !files.length) return showToast('Escribe un mensaje o adjunta un archivo.');
  if (text.length > 4000) return showToast('El mensaje no puede superar los 4000 caracteres.');
  if (files.length && (!supabaseStorage || !supabaseStorageBucket)) {
    return showToast('Los adjuntos no están configurados. Define las variables de Supabase Storage.');
  }
  const attachmentError = validateTicketAttachments(files);
  if (attachmentError) return showToast(attachmentError);

  setBusy(true);
  if (attachmentInput) attachmentInput.disabled = true;
  const uploadedPaths: string[] = [];
  let commentId = '';
  let commentSaved = false;
  try {
    const commentRef = doc(collection(db, 'tickets', id, 'comments'));
    commentId = commentRef.id;
    const attachments = files.length
      ? await uploadTicketAttachments(
        id,
        commentId,
        files,
        profile.companyId,
        currentUser.uid,
        uploadedPaths,
      )
      : [];

    await setDoc(commentRef, {
      authorId: currentUser.uid,
      authorName: profile.name,
      text,
      createdAt: serverTimestamp(),
      ...(attachments.length ? { attachments } : {}),
    });
    commentSaved = true;
    let notificationFailed = false;
    try {
      await sendPlatformNotification('newComment', id, { commentId });
    } catch (error) {
      notificationFailed = true;
      console.error('Ticket comment was saved but its notification failed.', error);
    }
    await renderTicketDetail(id);
    if (notificationFailed) showToast('El comentario se guardó, pero no se pudo enviar el aviso.');
  } catch (error) {
    if (!commentSaved && uploadedPaths.length) {
      await cleanupTicketAttachmentUploads(id, commentId, uploadedPaths);
    }
    showToast(errorText(error));
  } finally {
    setBusy(false);
    if (attachmentInput?.isConnected) attachmentInput.disabled = !supabaseStorage || !supabaseStorageBucket;
  }
}

async function openTicketAttachment(button: HTMLButtonElement) {
  const path = button.dataset.path;
  const ticketId = button.dataset.ticketId;
  const commentId = button.dataset.commentId;
  if (!path || !ticketId || !commentId) {
    return showToast('No se pudo identificar el archivo adjunto.');
  }
  const viewer = window.open('about:blank', '_blank');
  if (!viewer) return showToast('Permite las ventanas emergentes para abrir el adjunto.');
  viewer.opener = null;
  button.disabled = true;
  try {
    const result = await postTicketAttachmentApi({
      action: 'create-download',
      ticketId,
      commentId,
      path,
    });
    if (typeof result.signedUrl !== 'string') throw new Error('Supabase no preparó la vista previa.');
    viewer.location.href = result.signedUrl;
  } catch (error) {
    viewer.close();
    showToast(errorText(error));
  } finally {
    button.disabled = false;
  }
}

async function openInventoryAttachment(button: HTMLButtonElement) {
  await accessInventoryAttachment(button, false);
}

async function downloadInventoryAttachment(button: HTMLButtonElement) {
  await accessInventoryAttachment(button, true);
}

async function accessInventoryAttachment(button: HTMLButtonElement, download: boolean) {
  const assetId = button.dataset.assetId;
  const kind = button.dataset.kind;
  const recordId = button.dataset.recordId;
  const path = button.dataset.path;
  if (!assetId || (kind !== 'reports' && kind !== 'history') || !recordId || !path) {
    return showToast('No se pudo identificar el archivo del inventario.');
  }
  const viewer = download ? null : window.open('about:blank', '_blank');
  if (!download && !viewer) return showToast('Permite las ventanas emergentes para abrir el archivo.');
  if (viewer) viewer.opener = null;
  button.disabled = true;
  try {
    const result = await postInventoryAttachmentApi({
      action: 'create-download',
      assetId,
      kind,
      recordId,
      path,
      download,
    });
    if (typeof result.signedUrl !== 'string') throw new Error('Supabase no preparó la vista previa.');
    if (download) {
      const link = document.createElement('a');
      link.href = result.signedUrl;
      link.download = button.dataset.name ?? '';
      link.rel = 'noopener';
      document.body.append(link);
      link.click();
      link.remove();
    } else if (viewer) {
      viewer.location.href = result.signedUrl;
    }
  } catch (error) {
    viewer?.close();
    showToast(errorText(error));
  } finally {
    button.disabled = false;
  }
}

async function accessErrorReportAttachment(button: HTMLButtonElement, download: boolean) {
  const reportId = button.dataset.reportId;
  const path = button.dataset.path;
  if (!reportId || !path) return showToast('No se pudo identificar el archivo adjunto.');
  const viewer = download ? null : window.open('about:blank', '_blank');
  if (!download && !viewer) return showToast('Permite las ventanas emergentes para abrir el archivo.');
  if (viewer) viewer.opener = null;
  button.disabled = true;
  try {
    const result = await postErrorReportAttachmentApi({
      action: 'create-download',
      reportId,
      path,
      download,
    });
    if (typeof result.signedUrl !== 'string') throw new Error('Supabase no preparó el archivo.');
    if (download) {
      const link = document.createElement('a');
      link.href = result.signedUrl;
      link.download = button.dataset.name ?? '';
      link.rel = 'noopener';
      document.body.append(link);
      link.click();
      link.remove();
    } else if (viewer) {
      viewer.location.href = result.signedUrl;
    }
  } catch (error) {
    viewer?.close();
    showToast(errorText(error));
  } finally {
    button.disabled = false;
  }
}

async function updateTicketField(select: HTMLSelectElement) {
  const ticket = tickets.find((item) => item.id === select.dataset.id);
  const field = select.dataset.ticketField;
  if (!ticket || ticket.status === 'anulado' || !field || !isStaff() || !currentUser) return;
  const value = select.value;
  if (field === 'status' && value === ticket.status) return;
  const update: {
    updatedAt: ReturnType<typeof serverTimestamp>;
    status?: TicketStatus;
    priority?: Priority;
    closedAt?: ReturnType<typeof serverTimestamp> | null;
    lastNotificationEventId?: string;
    lastNotificationEventType?: string;
    lastNotificationActorUid?: string;
  } = { updatedAt: serverTimestamp() };
  let eventId = '';
  if (field === 'status') {
    update.status = value as TicketStatus;
    update.closedAt = value === 'resuelto' ? serverTimestamp() : null;
    eventId = crypto.randomUUID();
    update.lastNotificationEventId = eventId;
    update.lastNotificationEventType = 'statusChange';
    update.lastNotificationActorUid = currentUser.uid;
  } else if (field === 'priority') {
    update.priority = value as Priority;
  } else return;

  try {
    await updateDoc(doc(db, 'tickets', ticket.id), update);
    let notificationFailed = false;
    if (eventId) {
      try {
        await sendPlatformNotification('statusChange', ticket.id, { eventId });
      } catch (error) {
        notificationFailed = true;
        console.error('Ticket status was updated but its notification failed.', error);
      }
    }
    await loadTickets();
    renderApp();
    await renderTicketDetail(ticket.id);
    showToast(notificationFailed
      ? 'Ticket actualizado, pero no se pudo enviar el aviso.'
      : 'Ticket actualizado.');
  } catch (error) {
    showToast(errorText(error));
    await renderTicketDetail(ticket.id);
  }
}

async function handleTicketCancellation(form: HTMLFormElement) {
  const id = form.dataset.id ?? '';
  const ticket = tickets.find((item) => item.id === id);
  const reason = String(new FormData(form).get('reason') ?? '').trim();
  if (!ticket || !currentUser || !profile || !isStaff()) {
    return showToast('No tienes permiso para anular este tiquete.');
  }
  if (ticket.status === 'anulado' || ticket.status === 'resuelto') {
    return showToast('Este tiquete no se puede anular.');
  }
  if (!reason || reason.length > 1000) return showToast('Escribe un motivo de hasta 1000 caracteres.');

  setBusy(true);
  try {
    const eventId = crypto.randomUUID();
    await updateDoc(doc(db, 'tickets', id), {
      status: 'anulado',
      cancelledAt: serverTimestamp(),
      cancelledByUid: currentUser.uid,
      cancelledByName: profile.name,
      cancellationReason: reason,
      closedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      lastNotificationEventId: eventId,
      lastNotificationEventType: 'statusChange',
      lastNotificationActorUid: currentUser.uid,
    });
    let notificationFailed = false;
    try {
      await sendPlatformNotification('statusChange', id, { eventId });
    } catch (error) {
      notificationFailed = true;
      console.error('Ticket was cancelled but its notification failed.', error);
    }
    ticketAssetDrafts.delete(id);
    await loadTickets();
    renderApp();
    await renderTicketDetail(id);
    showToast(notificationFailed
      ? 'Tiquete anulado, pero no se pudo enviar el aviso.'
      : 'Tiquete anulado y registrado.');
  } catch (error) {
    showToast(errorText(error));
  } finally {
    setBusy(false);
  }
}

async function updateTicketAssignment(button: HTMLButtonElement) {
  const id = button.dataset.id;
  const ticket = tickets.find((item) => item.id === id);
  const editor = button.closest('.ticket-assignment-section');
  if (!id || !ticket || ticket.status === 'anulado' || !editor || !isAdmin() || !currentUser) {
    return showToast('Solo un administrador puede cambiar los responsables.');
  }
  const assignedToIds = [...new Set(Array.from(
    editor.querySelectorAll<HTMLInputElement>('[data-ticket-assignee-ids]:checked'),
    (input) => input.value,
  ))];
  const assignedTeamIds = [...new Set(Array.from(
    editor.querySelectorAll<HTMLInputElement>('[data-ticket-team-ids]:checked'),
    (input) => input.value,
  ))];
  const currentAssignedToIds = ticket.assignedToIds ?? (ticket.assignedTo ? [ticket.assignedTo] : []);
  const sameIds = (first: string[], second: string[]) => JSON.stringify([...first].sort())
    === JSON.stringify([...second].sort());
  if (sameIds(currentAssignedToIds, assignedToIds)
    && sameIds(ticket.assignedTeamIds ?? [], assignedTeamIds)) return;

  button.disabled = true;
  try {
    const eventId = crypto.randomUUID();
    await updateDoc(doc(db, 'tickets', id), {
      assignedTo: assignedToIds[0] ?? null,
      assignedToIds,
      assignedTeamIds,
      updatedAt: serverTimestamp(),
      lastNotificationEventId: eventId,
      lastNotificationEventType: 'assignment',
      lastNotificationActorUid: currentUser.uid,
    });
    let notificationFailed = false;
    try {
      await sendPlatformNotification('assignment', id, { eventId });
    } catch (error) {
      notificationFailed = true;
      console.error('Ticket assignment was updated but its notification failed.', error);
    }
    await loadTickets();
    renderApp();
    await renderTicketDetail(id);
    showToast(notificationFailed
      ? 'Responsables actualizados, pero no se pudo enviar el aviso.'
      : 'Responsables del ticket actualizados.');
  } catch (error) {
    showToast(errorText(error));
    await renderTicketDetail(id);
  } finally {
    button.disabled = false;
  }
}

async function updateTicketResponsible(select: HTMLSelectElement) {
  const id = select.dataset.id;
  const ticket = tickets.find((item) => item.id === id);
  if (!id || !ticket || ticket.status === 'anulado' || !isAdmin() || !currentUser) {
    showToast('Solo un administrador puede cambiar el responsable.');
    renderApp();
    return;
  }
  const assignedToIds = select.value ? [select.value] : [];
  if (assignedToIds.length && !users.some((user) => user.uid === assignedToIds[0] && user.active
    && (user.role === 'admin' || user.role === 'agent'))) {
    showToast('Selecciona un responsable activo del equipo de soporte.');
    renderApp();
    return;
  }
  const currentAssignedToIds = ticket.assignedToIds ?? (ticket.assignedTo ? [ticket.assignedTo] : []);
  if (currentAssignedToIds.length === assignedToIds.length
    && currentAssignedToIds.every((uid) => assignedToIds.includes(uid))) return;

  select.disabled = true;
  try {
    const eventId = crypto.randomUUID();
    await updateDoc(doc(db, 'tickets', id), {
      assignedTo: assignedToIds[0] ?? null,
      assignedToIds,
      updatedAt: serverTimestamp(),
      lastNotificationEventId: eventId,
      lastNotificationEventType: 'assignment',
      lastNotificationActorUid: currentUser.uid,
    });
    let notificationFailed = false;
    try {
      await sendPlatformNotification('assignment', id, { eventId });
    } catch (error) {
      notificationFailed = true;
      console.error('Ticket assignment was updated but its notification failed.', error);
    }
    await loadTickets();
    renderApp();
    showToast(notificationFailed
      ? 'Responsable actualizado, pero no se pudo enviar el aviso.'
      : 'Responsable del ticket actualizado.');
  } catch (error) {
    showToast(errorText(error));
    renderApp();
  }
}

async function updateReportStatus(button: HTMLButtonElement) {
  const id = button.dataset.id;
  const status = button.dataset.status;
  if (!id || !isAdmin() || (status !== 'pending' && status !== 'reviewed')) return;
  try {
    if (isPlatformAdmin() && currentUser) {
      const idToken = await currentUser.getIdToken();
      await postVercelApi('/api/platform-error-reports', {
        action: 'review',
        reportId: id,
        reviewStatus: status,
      }, idToken);
    } else {
      await updateDoc(doc(db, 'errorReports', id), { reviewStatus: status });
    }
    reports = reports.map((report) => report.id === id ? { ...report, reviewStatus: status } : report);
    renderApp();
    showToast(status === 'reviewed' ? 'Reporte marcado como revisado.' : 'Reporte reabierto.');
  } catch (error) {
    showToast(errorText(error));
  }
}

async function updateReportSolution(form: HTMLFormElement) {
  const id = form.dataset.id;
  const solution = String(new FormData(form).get('solution') ?? '').trim();
  if (!id || !isAdmin()) return showToast('No tienes permiso para guardar esta solución.');
  if (solution.length > 2000) return showToast('La solución no puede superar los 2000 caracteres.');
  const button = form.querySelector<HTMLButtonElement>('button[type="submit"]');
  if (button) button.disabled = true;
  try {
    if (isPlatformAdmin() && currentUser) {
      const idToken = await currentUser.getIdToken();
      await postVercelApi('/api/platform-error-reports', {
        action: 'solution',
        reportId: id,
        solution,
      }, idToken);
    } else {
      await updateDoc(doc(db, 'errorReports', id), { solution });
    }
    reports = reports.map((report) => report.id === id ? { ...report, solution } : report);
    renderApp();
    showToast('Detalle de solución guardado.');
  } catch (error) {
    showToast(errorText(error));
    if (button) button.disabled = false;
  }
}

async function uploadErrorReportFiles(
  reportId: string,
  companyId: string,
  attachmentOwnerId: string,
  files: File[],
  uploadToken?: string,
  imagesOnly = false,
  batchId: string = window.crypto.randomUUID(),
): Promise<TicketAttachment[]> {
  if (!supabaseStorage || !supabaseStorageBucket) {
    throw new Error('Los adjuntos no están configurados. Define las variables de Supabase Storage.');
  }
  if (!files.length) throw new Error('Selecciona al menos un archivo para adjuntar.');
  const validationError = imagesOnly
    ? validateErrorReportImages(files)
    : validateErrorReportAttachments(files);
  if (validationError) throw new Error(validationError);

  const cleanupPaths = files.map((_, index) =>
    errorReportAttachmentPath(companyId, reportId, attachmentOwnerId, `${batchId}-${index}`));
  let attachmentsSaved = false;
  try {
    const contentTypes = files.map(ticketAttachmentContentType);
    if (contentTypes.some((contentType) => !contentType)) {
      throw new Error('Uno de los archivos tiene un tipo no permitido.');
    }
    const uploadResult = await postErrorReportAttachmentApi({
      action: 'create-upload',
      reportId,
      batchId,
      uploadToken,
      imagesOnly,
      files: files.map((file, index) => ({
        name: file.name,
        contentType: contentTypes[index],
        size: file.size,
      })),
    });
    const uploads = Array.isArray(uploadResult.uploads) ? uploadResult.uploads : [];
    if (uploads.length !== files.length) {
      throw new Error('Supabase no preparó todos los archivos para la carga.');
    }

    const attachments: TicketAttachment[] = [];
    for (const [index, file] of files.entries()) {
      const contentType = contentTypes[index];
      const path = cleanupPaths[index];
      const upload = uploads[index];
      if (!contentType || !isRecord(upload) || upload.path !== path || typeof upload.token !== 'string') {
        throw new Error(`No se pudo validar el archivo ${file.name}.`);
      }
      const { error } = await supabaseStorage
        .from(supabaseStorageBucket)
        .uploadToSignedUrl(path, upload.token, file, { contentType, upsert: false });
      if (error) throw error;
      attachments.push({ path, name: file.name, contentType, size: file.size });
    }

    await postErrorReportAttachmentApi({
      action: 'save-attachments',
      reportId,
      batchId,
      uploadToken,
      imagesOnly,
      attachments,
    });
    attachmentsSaved = true;
    return attachments;
  } catch (error) {
    if (!attachmentsSaved) {
      try {
        await postErrorReportAttachmentApi({
          action: 'delete-uploads',
          reportId,
          batchId,
          uploadToken,
          paths: cleanupPaths,
        });
      } catch {
        console.error('Could not remove uploaded files after error report attachment failure', { reportId });
      }
    }
    throw error;
  }
}

async function uploadErrorReportAttachments(form: HTMLFormElement) {
  const reportId = form.dataset.id;
  const report = reports.find((item) => item.id === reportId);
  const input = form.querySelector<HTMLInputElement>('[name="errorReportAttachments"]');
  const files = Array.from(input?.files ?? []);
  if (!report || !reportId || !currentUser || !profile) {
    return showToast('No se pudo identificar el reporte o tu sesión.');
  }
  if (!files.length) return showToast('Selecciona al menos un archivo para adjuntar.');
  const validationError = validateErrorReportAttachments(files, report.attachments?.length ?? 0);
  if (validationError) return showToast(validationError);

  setBusy(true);
  if (input) input.disabled = true;
  try {
    const attachments = await uploadErrorReportFiles(reportId, report.companyId, currentUser.uid, files);
    reports = reports.map((item) => item.id === reportId
      ? { ...item, attachments: [...(item.attachments ?? []), ...attachments] }
      : item);
    renderApp();
    showToast('Archivos adjuntados al reporte.');
  } catch (error) {
    showToast(errorText(error));
  } finally {
    setBusy(false);
    if (input?.isConnected) input.disabled = false;
  }
}

root.addEventListener('pointerdown', (event) => {
  const canvas = event.target instanceof HTMLCanvasElement
    ? event.target.closest<HTMLCanvasElement>('[data-equipment-signature]')
    : null;
  if (!canvas) return;
  const bounds = canvas.getBoundingClientRect();
  const context = canvas.getContext('2d');
  if (!context || !bounds.width || !bounds.height) return;
  event.preventDefault();
  canvas.setPointerCapture(event.pointerId);
  delete canvas.dataset.hasStroke;
  canvas.dataset.drawing = 'true';
  context.beginPath();
  context.moveTo(
    (event.clientX - bounds.left) * canvas.width / bounds.width,
    (event.clientY - bounds.top) * canvas.height / bounds.height,
  );
  context.strokeStyle = '#18243a';
  context.lineWidth = Math.max(3, canvas.width / bounds.width * 2.4);
  context.lineCap = 'round';
  context.lineJoin = 'round';
});

root.addEventListener('pointermove', (event) => {
  const canvas = event.target instanceof HTMLCanvasElement
    ? event.target.closest<HTMLCanvasElement>('[data-equipment-signature]')
    : null;
  if (!canvas?.dataset.drawing) return;
  const bounds = canvas.getBoundingClientRect();
  const context = canvas.getContext('2d');
  if (!context || !bounds.width || !bounds.height) return;
  event.preventDefault();
  context.lineTo(
    (event.clientX - bounds.left) * canvas.width / bounds.width,
    (event.clientY - bounds.top) * canvas.height / bounds.height,
  );
  context.stroke();
  canvas.dataset.hasStroke = 'true';
});

root.addEventListener('pointerup', (event) => {
  const canvas = event.target instanceof HTMLCanvasElement
    ? event.target.closest<HTMLCanvasElement>('[data-equipment-signature]')
    : null;
  if (!canvas?.dataset.drawing) return;
  delete canvas.dataset.drawing;
  if (canvas.dataset.hasStroke) canvas.dataset.signed = 'true';
  delete canvas.dataset.hasStroke;
  const canvases = root!.querySelectorAll<HTMLCanvasElement>('[data-equipment-signature]');
  const saveButton = root!.querySelector<HTMLButtonElement>('[data-action="save-equipment-contract"]');
  if (saveButton) saveButton.disabled = [...canvases].some((item) => !item.dataset.signed);
});

root.addEventListener('pointercancel', (event) => {
  const canvas = event.target instanceof HTMLCanvasElement
    ? event.target.closest<HTMLCanvasElement>('[data-equipment-signature]')
    : null;
  if (!canvas?.dataset.drawing) return;
  delete canvas.dataset.drawing;
  if (canvas.dataset.hasStroke) canvas.dataset.signed = 'true';
  delete canvas.dataset.hasStroke;
  const canvases = root!.querySelectorAll<HTMLCanvasElement>('[data-equipment-signature]');
  const saveButton = root!.querySelector<HTMLButtonElement>('[data-action="save-equipment-contract"]');
  if (saveButton) saveButton.disabled = [...canvases].some((item) => !item.dataset.signed);
});

root.addEventListener('submit', (event) => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return;
  event.preventDefault();
  if (form.id === 'login-form') void handleLogin(form);
  if (form.id === 'mfa-challenge-form') void handleMfaChallenge(form);
  if (form.id === 'admin-mfa-start-form') void handleAdminMfaSetupStart(form);
  if (form.id === 'admin-mfa-enroll-form') void handleAdminMfaEnroll(form);
  if (form.id === 'error-report-form') void handleErrorReport(form);
  if (form.id === 'sales-contact-form') void handleSalesContact(form);
  if (form.matches('[data-report-solution-form]')) void updateReportSolution(form);
  if (form.matches('[data-report-attachments-form]')) void uploadErrorReportAttachments(form);
  if (form.id === 'ticket-form') void handleTicketCreate(form);
  if (form.id === 'ticket-settings-form') void handleTicketSettingsSave(form);
  if (form.id === 'department-settings-form') void handleDepartmentSettingsSave(form);
  if (form.id === 'ticket-teams-form') void handleTicketTeamsSave(form);
  if (form.id === 'ticket-routing-form') void handleTicketRoutingSave(form);
  if (form.id === 'notification-settings-form') void handleNotificationSettingsSave(form);
  if (form.id === 'inventory-asset-form') void handleInventoryAssetSave(form);
  if (form.id === 'inventory-definition-form') void handleInventoryDefinitionSave(form);
  if (form.id === 'inventory-log-form') void handleInventoryLogSave(form);
  if (form.id === 'inventory-archive-form') void handleInventoryArchive(form);
  if (form.id === 'inventory-restore-form') void handleInventoryRestore(form);
  if (form.id === 'equipment-contract-form') handleEquipmentContractPreview(form);
  if (form.id === 'ticket-cancel-form') void handleTicketCancellation(form);
  if (form.id === 'invite-form') void handleInvite(form);
  if (form.id === 'user-department-form') void handleUserDepartmentSave(form);
  if (form.id === 'comment-form') void handleComment(form);
  if (form.id === 'company-create-form') void handleCompanyCreate(form);
  if (form.id === 'company-notification-test-form') void handleCompanyNotificationTest(form);
});

root.addEventListener('input', (event) => {
  const target = event.target;
  if (target instanceof HTMLInputElement && target.matches('[data-ticket-asset-search]')) {
    const results = target.closest('.ticket-equipment-link')
      ?.querySelector<HTMLElement>('[data-ticket-asset-results]');
    if (results) results.innerHTML = renderTicketAssetSearchResults(inventoryAssets, target.value);
    return;
  }
  if (target instanceof HTMLInputElement && target.id === 'users-search') {
    userFilters.search = target.value;
    const cursor = target.selectionStart ?? target.value.length;
    renderApp();
    const searchInput = root!.querySelector<HTMLInputElement>('#users-search');
    searchInput?.focus();
    searchInput?.setSelectionRange(cursor, cursor);
    return;
  }
  if (target instanceof HTMLInputElement && target.id === 'search') {
    search = target.value;
    const list = root!.querySelector('.ticket-list, .empty-state');
    if (list) list.outerHTML = renderTicketRows(visibleTickets(), isLate, users, ticketTeams, activeView === 'tickets' && isAdmin());
    const count = root!.querySelector('.result-count');
    if (count) count.textContent = `${visibleTickets().length} solicitudes`;
  }
  if (target instanceof HTMLInputElement && target.id === 'inventory-search') {
    inventorySearch = target.value;
    updateInventoryPage();
    const searchInput = root!.querySelector<HTMLInputElement>('#inventory-search');
    searchInput?.focus();
    searchInput?.setSelectionRange(inventorySearch.length, inventorySearch.length);
  }
  if (target instanceof HTMLInputElement && target.dataset.ticketCategoryName !== undefined) {
    const categoryIndex = Number(target.dataset.ticketCategoryName);
    const category = ticketCategories[categoryIndex];
    if (category) {
      category.name = target.value;
      const summaryName = target.closest('details')?.querySelector<HTMLElement>('[data-ticket-category-title]');
      if (summaryName) summaryName.textContent = target.value.trim() || 'Nueva categoría';
    }
  }
  if (target instanceof HTMLInputElement && target.dataset.ticketTypeName) {
    const [categoryIndex, typeIndex] = target.dataset.ticketTypeName.split(':').map(Number);
    const type = ticketCategories[categoryIndex]?.types[typeIndex];
    if (type) type.name = target.value;
  }
  if (target instanceof HTMLInputElement && target.dataset.ticketIssue) {
    const [categoryIndex, typeIndex, issueIndex] = target.dataset.ticketIssue.split(':').map(Number);
    const type = ticketCategories[categoryIndex]?.types[typeIndex];
    if (type && Number.isInteger(issueIndex) && issueIndex >= 0 && issueIndex < type.issues.length) {
      type.issues[issueIndex] = target.value;
    }
  }
});

root.addEventListener('change', (event) => {
  const target = event.target;
  if (target instanceof HTMLSelectElement && target.matches('[data-ticket-responsible]')) {
    void updateTicketResponsible(target);
    return;
  }
  if (target instanceof HTMLInputElement && target.id === 'company-notification-test-files') {
    const files = Array.from(target.files ?? []);
    const preview = target.form?.querySelector<HTMLElement>('[data-company-test-files]');
    if (preview) {
      preview.replaceChildren();
      const error = notificationTestAttachmentError(files);
      preview.classList.toggle('has-error', Boolean(error));
      if (error) {
        preview.textContent = error;
      } else {
        files.forEach((file) => {
          const item = document.createElement('span');
          item.textContent = `${file.name} (${(file.size / (1024 * 1024)).toFixed(2)} MiB)`;
          preview.append(item);
        });
      }
    }
    return;
  }
  if (target instanceof HTMLSelectElement && target.matches('[data-error-report-company-filter]')) {
    if (!isPlatformAdmin()) return showToast('No tienes permiso para filtrar reportes por empresa.');
    errorReportsCompanyFilter = target.value;
    renderApp();
    return;
  }
  if (target instanceof HTMLSelectElement && target.id === 'users-status-filter') {
    if (target.value === 'all' || target.value === 'active'
      || target.value === 'inactive' || target.value === 'deleted') {
      userFilters.status = target.value;
      renderApp();
    }
    return;
  }
  if (target instanceof HTMLSelectElement && target.id === 'users-role-filter') {
    if (target.value === '' || target.value === 'admin' || target.value === 'agent' || target.value === 'user') {
      userFilters.role = target.value;
      renderApp();
    }
    return;
  }
  if (target instanceof HTMLSelectElement && target.id === 'users-department-filter') {
    userFilters.department = target.value;
    renderApp();
    return;
  }
  if (target instanceof HTMLInputElement && target.name === 'errorReportAttachments') {
    const files = Array.from(target.files ?? []);
    const reportId = target.form?.dataset.id;
    const report = reports.find((item) => item.id === reportId);
    const preview = target.form?.querySelector<HTMLElement>('[data-error-report-image-preview], .selected-attachments');
    if (preview) {
      preview.replaceChildren();
      const error = target.form?.id === 'error-report-form'
        ? validateErrorReportImages(files)
        : validateErrorReportAttachments(files, report?.attachments?.length ?? 0);
      if (error) {
        preview.textContent = error;
        preview.classList.add('attachment-error');
      } else {
        preview.classList.remove('attachment-error');
        files.forEach((file) => {
          const item = document.createElement('span');
          item.textContent = `${file.name} (${(file.size / (1024 * 1024)).toFixed(1)} MB)`;
          preview.append(item);
        });
      }
    }
    return;
  }
  if (target instanceof HTMLInputElement
    && ['inventoryReports', 'inventoryImages', 'inventoryHistoryReports'].includes(target.name)) {
    const kind = target.name === 'inventoryReports' ? 'reports' : 'history';
    const files = Array.from(target.files ?? []);
    const assetId = target.form?.dataset.assetId ?? '';
    const existingCount = kind === 'reports'
      ? inventoryAssets.find((asset) => asset.id === assetId)?.attachments?.length ?? 0
      : 0;
    const historyFiles = target.form
      ? Array.from(target.form.querySelectorAll<HTMLInputElement>(
        '[name="inventoryImages"], [name="inventoryHistoryReports"]',
      )).flatMap((input) => Array.from(input.files ?? []))
      : files;
    const preview = target.closest<HTMLElement>('.inventory-upload-section')
      ?.querySelector<HTMLElement>('.selected-attachments');
    if (preview) {
      preview.replaceChildren();
      const error = validateInventoryAttachments(kind === 'history' ? historyFiles : files, kind, existingCount);
      if (error) {
        preview.textContent = error;
        preview.classList.add('attachment-error');
      } else {
        preview.classList.remove('attachment-error');
        files.forEach((file) => {
          const item = document.createElement('span');
          item.textContent = `${file.name} (${(file.size / (1024 * 1024)).toFixed(1)} MB)`;
          preview.append(item);
        });
      }
    }
    return;
  }
  if (target instanceof HTMLInputElement && target.name === 'attachments') {
    const files = Array.from(target.files ?? []);
    const preview = target.form?.querySelector<HTMLElement>('.selected-attachments');
    if (preview) {
      preview.replaceChildren();
      const error = validateTicketAttachments(files);
      if (error) {
        preview.textContent = error;
        preview.classList.add('attachment-error');
      } else {
        preview.classList.remove('attachment-error');
        files.forEach((file) => {
          const item = document.createElement('span');
          item.textContent = `${file.name} (${(file.size / (1024 * 1024)).toFixed(1)} MB)`;
          preview.append(item);
        });
      }
    }
    return;
  }
  if (target instanceof HTMLSelectElement && target.matches('[data-inventory-spec-type]')) {
    const row = target.closest<HTMLElement>('[data-inventory-spec-row]');
    const form = target.closest<HTMLFormElement>('#inventory-asset-form');
    if (row && form) {
      updateInventorySpecificationType(row);
      updateInventorySpecificationFields(form, inventoryCategories);
    }
  }
  if (!(target instanceof HTMLSelectElement)) return;
  if (target.dataset.ticketIssueAssignee) {
    const [categoryIndex, typeIndex, issueIndex] = target.dataset.ticketIssueAssignee.split(':').map(Number);
    const category = ticketCategories[categoryIndex];
    const type = category?.types[typeIndex];
    const issue = type?.issues[issueIndex];
    if (category && type && issue !== undefined) {
      ticketRouting = ticketRoutingWithAssignee(
        ticketRouting,
        category.name,
        type.name,
        issue,
        target.value,
      );
    }
    return;
  }
  if (target.id === 'status-filter') {
    statusFilter = target.value as TicketStatus | '';
    const list = root!.querySelector('.ticket-list, .empty-state');
    if (list) list.outerHTML = renderTicketRows(visibleTickets(), isLate, users, ticketTeams, activeView === 'tickets' && isAdmin());
    const count = root!.querySelector('.result-count');
    if (count) count.textContent = `${visibleTickets().length} solicitudes`;
  }
  if (target.id === 'inventory-status-filter') {
    inventoryStatusFilter = target.value as InventoryStatus | '';
    updateInventoryPage();
  }
  if (target.id === 'inventory-category-filter') {
    inventoryCategoryFilter = target.value;
    updateInventoryPage();
  }
  if (target.id === 'inventory-archive-filter') {
    inventoryArchiveFilter = target.value as InventoryArchiveFilter;
    updateInventoryPage();
  }
  if (target.matches('[data-inventory-category]')) {
    const form = target.closest<HTMLFormElement>('#inventory-asset-form');
    if (form) updateInventorySpecificationFields(form, inventoryCategories);
  }
  if (target.matches('[data-ticket-category]')) updateTicketTypeOptions(target);
  if (target.matches('[data-ticket-type]')) updateTicketIssueOptions(target);
  if (target.dataset.ticketField) void updateTicketField(target);
});

root.addEventListener('click', async (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const settingsSummary = target.closest<HTMLElement>('[data-settings-section] > summary');
  if (settingsSummary) {
    const section = settingsSummary.parentElement?.dataset.settingsSection;
    if (section === 'classification') settingsClassificationExpanded = !settingsClassificationExpanded;
    if (section === 'flow') settingsFlowExpanded = !settingsFlowExpanded;
    if (section === 'departments') settingsDepartmentsExpanded = !settingsDepartmentsExpanded;
  }
  const summary = target.closest<HTMLElement>('[data-ticket-category-summary]');
  if (summary) {
    const details = summary.closest<HTMLDetailsElement>('details[data-category-index]');
    const index = Number(details?.dataset.categoryIndex);
    if (Number.isInteger(index)) expandedTicketCategoryIndex = details?.open ? -1 : index;
  }
  const button = target.closest<HTMLButtonElement>('[data-action]');
  if (!button) return;
  const action = button.dataset.action;

  if (action === 'toggle-theme') {
    appTheme = appTheme === 'dark' ? 'light' : 'dark';
    root!.dataset.theme = appTheme;
    try {
      window.localStorage.setItem(appThemeStorageKey, appTheme);
    } catch (error) {
      console.error('Could not save the Cenit theme preference.', error);
      showToast('El tema cambió, pero no se pudo guardar la preferencia.');
    }
    button.innerHTML = `<span aria-hidden="true">${appTheme === 'dark' ? '☀' : '☾'}</span><span class="theme-toggle-label">Modo ${appTheme === 'dark' ? 'claro' : 'oscuro'}</span>`;
    button.setAttribute('aria-label', `Cambiar a modo ${appTheme === 'dark' ? 'claro' : 'oscuro'}`);
    button.setAttribute('aria-pressed', String(appTheme === 'light'));
  } else if (action === 'view-company-panel') {
    if (!isPlatformAdmin()) return showToast('Solo la administración de plataforma puede consultar paneles de empresas.');
    const companyId = button.dataset.id;
    if (!companyId) return showToast('No se pudo identificar la empresa.');
    window.location.hash = companyPanelHref(companyId);
  } else if (action === 'payment-token' && button.dataset.id) {
    await showPaymentToken(button.dataset.id);
  } else if (action === 'download-company-inventory') {
    downloadCompanyPanelCsv('inventory');
  } else if (action === 'download-company-contracts') {
    downloadCompanyPanelCsv('contracts');
  } else if (action === 'new-equipment-contract') {
    if (!isStaff()) return showToast('Solo el personal de soporte puede preparar contratos.');
    equipmentContractDraft = null;
    equipmentContractFormValues = null;
    showInventoryModal(renderEquipmentContractForm(inventoryAssets, users), 'equipment-contract');
  } else if (action === 'edit-equipment-contract') {
    if (!equipmentContractDraft) return showToast('No se pudo recuperar el borrador del contrato.');
    showInventoryModal(renderEquipmentContractForm(inventoryAssets, users, equipmentContractDraft), 'equipment-contract');
  } else if (action === 'add-contract-accessory') {
    const form = button.closest<HTMLFormElement>('#equipment-contract-form');
    const list = form?.querySelector<HTMLElement>('[data-equipment-accessories]');
    if (!form || !list) return showToast('No se pudo actualizar la lista de accesorios.');
    const count = list.querySelectorAll('[data-equipment-accessory-row]').length;
    if (count >= 12) return showToast('Puedes agregar hasta 12 artículos accesorios.');
    list.insertAdjacentHTML('beforeend', renderEquipmentContractAccessoryField(count));
    updateEquipmentContractAccessoryRows(form);
    list.querySelector<HTMLInputElement>('.equipment-accessory-row:last-child input')?.focus();
  } else if (action === 'remove-contract-accessory') {
    const form = button.closest<HTMLFormElement>('#equipment-contract-form');
    if (!form) return showToast('No se pudo actualizar la lista de accesorios.');
    button.closest('[data-equipment-accessory-row]')?.remove();
    updateEquipmentContractAccessoryRows(form);
  } else if (action === 'scan-equipment-contract') {
    if (!isStaff()) return showToast('Solo el personal de soporte puede escanear equipos para entrega.');
    const form = root!.querySelector<HTMLFormElement>('#equipment-contract-form');
    if (!form) return showToast('No se pudo recuperar el formulario de entrega.');
    equipmentContractFormValues = equipmentContractFormValuesFrom(form);
    await openInventoryScanner(
      (asset) => {
        if (asset.archivedAt || !['available', 'assigned'].includes(asset.status)) {
          showToast('El equipo escaneado no está disponible para entrega.');
          showInventoryModal(
            renderEquipmentContractForm(inventoryAssets, users, undefined, equipmentContractFormValues ?? undefined),
            'equipment-contract',
          );
          return;
        }
        equipmentContractFormValues = {
          ...(equipmentContractFormValues ?? equipmentContractFormValuesFrom(form)),
          assetId: asset.id,
        };
        showInventoryModal(
          renderEquipmentContractForm(inventoryAssets, users, undefined, equipmentContractFormValues),
          'equipment-contract',
        );
        root!.querySelector<HTMLSelectElement>('#equipment-contract-form [name="recipientUid"]')?.focus();
        showToast(`Equipo ${asset.assetTag} seleccionado para la entrega.`);
      },
      () => {
        if (equipmentContractFormValues) {
          showInventoryModal(
            renderEquipmentContractForm(inventoryAssets, users, undefined, equipmentContractFormValues),
            'equipment-contract',
          );
        }
      },
    );
  } else if (action === 'save-equipment-contract') {
    await handleEquipmentContractSave();
  } else if (action === 'open-equipment-contract' && button.dataset.id) {
    await openEquipmentContract(button.dataset.id);
  } else if (action === 'print-equipment-contract') {
    if (!isStaff() || !root!.querySelector('#equipment-contract-print-area')) {
      return showToast('No se pudo preparar la impresión del contrato.');
    }
    window.print();
  } else if (action === 'clear-equipment-signature') {
    const role = button.dataset.signature;
    const canvas = role === 'recipient' || role === 'deliverer'
      ? root!.querySelector<HTMLCanvasElement>(`[data-equipment-signature="${role}"]`)
      : null;
    if (!canvas) return showToast('No se encontró el área de firma.');
    canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
    delete canvas.dataset.signed;
    const saveButton = root!.querySelector<HTMLButtonElement>('[data-action="save-equipment-contract"]');
    if (saveButton) saveButton.disabled = true;
  } else if (action === 'mark-notification-read') {
    const notificationId = button.dataset.id;
    if (notificationId) void markNotificationRead(notificationId);
  } else if (action === 'mark-all-notifications-read') {
    void markAllNotificationsRead();
  } else if (action === 'forgot') {
    const email = root!.querySelector<HTMLInputElement>('[name="email"]')?.value.trim();
    if (!email) return showToast('Escribe tu correo y vuelve a seleccionar esta opción.');
    try {
      await sendPasswordResetEmail(auth, email);
      showToast('Si el correo está registrado, recibirás instrucciones para recuperar el acceso.');
    } catch (error) {
      showToast(errorText(error));
    }
  } else if (action === 'report-error') {
    renderErrorReport();
  } else if (action === 'view-notification') {
    const notification = userNotifications.find((item) => item.id === button.dataset.id);
    if (!notification) return showToast('No se pudo identificar la notificación.');
    if (notification.eventType === 'errorReport') {
      if (!isAdmin()) return showToast('No tienes permiso para consultar reportes de errores.');
      pendingErrorReportId = notification.relatedRecordId;
      errorReportsView = 'all';
      errorReportsCompanyFilter = '';
      await markNotificationRead(notification.id);
      if (routeFromHash(window.location.hash) === 'error-reports') await renderCurrentRoute();
      else window.location.hash = routeHref('error-reports');
    } else {
      await markNotificationRead(notification.id);
      try {
        await renderTicketDetail(notification.relatedRecordId);
      } catch (error) {
        showToast(errorText(error));
      }
    }
  } else if (action === 'send-admin-verification') {
    await handleAdminMfaEmailSend();
  } else if (action === 'check-admin-verification') {
    await handleAdminMfaEmailCheck();
  } else if (action === 'cancel-mfa') {
    void cancelMfaChallenge();
  } else if (action === 'delete-user') {
    await handleDeleteUser(button);
  } else if (action === 'reactivate-user') {
    await handleReactivateUser(button);
  } else if (action === 'export-users-history') {
    downloadUsersHistory();
  } else if (action === 'edit-user-department') {
    if (!isAdmin()) return showToast('Solo un administrador puede cambiar departamentos.');
    const user = users.find((item) => item.uid === button.dataset.id && item.active);
    if (user) renderUserDepartment(user);
    else showToast('No se encontró un usuario activo para editar.');
  } else if (action === 'contact-sales') {
    const plan = button.dataset.plan ?? '';
    if (isSalesPlanId(plan)) renderSalesContact(plan);
    else showToast('No se pudo identificar el plan seleccionado.');
  } else if (action === 'update-report-status') {
    await updateReportStatus(button);
  } else if (action === 'error-reports-view') {
    const view = button.dataset.view;
    if (!isPlatformAdmin() || (view !== 'companies' && view !== 'all')) {
      return showToast('No tienes permiso para cambiar esta vista.');
    }
    errorReportsView = view;
    renderApp();
  } else if (action === 'export-reports') {
    const csv = buildReportsCsv(tickets, users, ticketTeams);
    const blob = new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `reportes-cenit-${today()}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  } else if (action === 'reload-companies') {
    try {
      await loadCompanies();
      companiesLoadError = '';
      renderApp();
    } catch (error) {
      companiesLoadError = errorText(error);
      renderApp();
    }
  } else if (action === 'company-pause') {
    await updateManagedCompany(button, 'pause');
  } else if (action === 'company-resume') {
    await updateManagedCompany(button, 'resume');
  } else if (action === 'company-delete') {
    await updateManagedCompany(button, 'delete');
  } else if (action === 'open-ticket-attachment') {
    await openTicketAttachment(button);
  } else if (action === 'inventory-open-attachment') {
    await openInventoryAttachment(button);
  } else if (action === 'inventory-download-attachment') {
    await downloadInventoryAttachment(button);
  } else if (action === 'error-report-open-attachment') {
    await accessErrorReportAttachment(button, false);
  } else if (action === 'error-report-download-attachment') {
    await accessErrorReportAttachment(button, true);
  } else if (action === 'save-ticket-assignment') {
    await updateTicketAssignment(button);
  } else if (action === 'cancel-ticket') {
    const ticket = tickets.find((item) => item.id === button.dataset.id);
    if (!ticket || !isStaff()) return showToast('No tienes permiso para anular este tiquete.');
    if (ticket.status === 'anulado' || ticket.status === 'resuelto') {
      return showToast('Este tiquete no se puede anular.');
    }
    showInventoryModal(renderTicketCancellationDialog(ticket));
  } else if (action === 'select-ticket-asset') {
    selectTicketAsset(button);
  } else if (action === 'clear-ticket-asset-link') {
    clearTicketAssetSelection(button);
  } else if (action === 'save-ticket-asset-link') {
    await saveTicketAssetLink(button);
  } else if (action === 'scan-ticket-asset') {
    await scanTicketAsset(button);
  } else if (action === 'inventory-new') {
    if (!isStaff()) return showToast('No tienes permiso para registrar equipos.');
    showInventoryModal(
      renderInventoryAssetForm(inventoryCategories, inventoryLocations, users, undefined, Boolean(supabaseStorage && supabaseStorageBucket)),
      'form',
    );
  } else if (action === 'inventory-detail' && button.dataset.id) {
    await openInventoryAsset(button.dataset.id);
  } else if (action === 'inventory-qr' && button.dataset.id) {
    await openInventoryQr(button.dataset.id);
  } else if (action === 'inventory-archive' && button.dataset.id) {
    if (!isStaff()) return showToast('Solo un administrador o agente puede retirar equipos.');
    const asset = inventoryAssets.find((item) => item.id === button.dataset.id);
    if (!asset || asset.archivedAt) return showToast('El equipo ya fue retirado o no está disponible.');
    showInventoryModal(renderInventoryArchiveDialog(asset));
  } else if (action === 'inventory-restore' && button.dataset.id) {
    if (!isStaff()) return showToast('Solo un administrador o agente puede reintegrar equipos.');
    const asset = inventoryAssets.find((item) => item.id === button.dataset.id);
    if (!asset?.archivedAt) return showToast('El equipo no está retirado o ya fue reintegrado.');
    showInventoryModal(renderInventoryRestoreDialog(asset));
  } else if (action === 'inventory-scan') {
    await openInventoryScanner();
  } else if (action === 'inventory-stop-scan') {
    stopInventoryScanner();
    const status = root!.querySelector<HTMLElement>('.inventory-scanner-status');
    if (status) status.textContent = 'Escáner detenido.';
  } else if (action === 'inventory-add-spec') {
    const form = button.closest<HTMLFormElement>('#inventory-asset-form');
    const fields = form?.querySelector<HTMLElement>('[data-inventory-spec-fields]');
    if (form && fields) {
      fields.insertAdjacentHTML('beforeend', renderInventoryCustomSpecificationRow());
      fields.querySelector<HTMLInputElement>('.inventory-spec-row:last-child [data-inventory-spec-name]')?.focus();
    }
  } else if (action === 'inventory-add-category-spec') {
    const form = button.closest<HTMLFormElement>('#inventory-definition-form');
    const fields = form?.querySelector<HTMLElement>('[data-inventory-category-specifications]');
    if (form && fields) {
      fields.insertAdjacentHTML('beforeend', renderInventorySpecificationDefinitionRow());
      fields.querySelector<HTMLInputElement>('.inventory-category-spec-row:last-child [data-category-spec-name]')?.focus();
    }
  } else if (action === 'inventory-remove-category-spec') {
    button.closest('[data-inventory-category-spec-row]')?.remove();
  } else if (action === 'inventory-remove-spec') {
    const form = button.closest<HTMLFormElement>('#inventory-asset-form');
    button.closest('[data-inventory-spec-row]')?.remove();
    if (form) updateInventorySpecificationFields(form, inventoryCategories);
  } else if (action === 'inventory-edit' && button.dataset.id) {
    if (!isStaff()) return showToast('No tienes permiso para editar equipos.');
    const asset = inventoryAssets.find((item) => item.id === button.dataset.id);
    if (asset && !asset.archivedAt) {
      showInventoryModal(
        renderInventoryAssetForm(inventoryCategories, inventoryLocations, users, asset, Boolean(supabaseStorage && supabaseStorageBucket)),
        'form',
      );
    }
  } else if (action === 'inventory-add-category') {
    if (!isStaff()) return showToast('No tienes permiso para administrar categorías.');
    showInventoryModal(renderInventoryDefinitionForm('category'));
  } else if (action === 'inventory-add-location') {
    if (!isStaff()) return showToast('No tienes permiso para administrar ubicaciones.');
    showInventoryModal(renderInventoryDefinitionForm('location'));
  } else if (action === 'inventory-edit-category' && button.dataset.id) {
    if (!isStaff()) return showToast('No tienes permiso para administrar categorías.');
    const category = inventoryCategories.find((item) => item.id === button.dataset.id);
    if (category) showInventoryModal(renderInventoryDefinitionForm('category', category));
  } else if (action === 'inventory-edit-location' && button.dataset.id) {
    if (!isStaff()) return showToast('No tienes permiso para administrar ubicaciones.');
    const location = inventoryLocations.find((item) => item.id === button.dataset.id);
    if (location) showInventoryModal(renderInventoryDefinitionForm('location', location));
  } else if (action === 'inventory-category-history' && button.dataset.id) {
    if (!isStaff()) return showToast('No tienes permiso para consultar esta bitácora.');
    await openInventoryCategoryHistory(button.dataset.id);
  } else if (action === 'signout') {
    await signOut(auth);
  } else if (action === 'new-ticket') {
    await renderNewTicket();
  } else if (action === 'add-ticket-team') {
    const list = root!.querySelector<HTMLElement>('.ticket-team-list');
    if (list) {
      const team = { id: `team-${crypto.randomUUID()}`, name: '', memberIds: [] };
      list.insertAdjacentHTML('beforeend', renderTeamEditor(team, users));
      list.querySelector<HTMLInputElement>('[data-ticket-team-editor]:last-child [data-ticket-team-name]')?.focus();
    }
  } else if (action === 'remove-ticket-team') {
    button.closest('[data-ticket-team-editor]')?.remove();
  } else if (action === 'add-department') {
    const form = button.closest<HTMLFormElement>('#department-settings-form');
    const fields = form?.querySelector<HTMLElement>('[data-department-fields]');
    if (form && fields) {
      const currentCount = fields.querySelectorAll('[data-department-field]').length;
      if (currentCount >= 50) return showToast('Puedes configurar hasta 50 departamentos.');
      fields.insertAdjacentHTML('beforeend', renderDepartmentField(''));
      fields.querySelector<HTMLInputElement>('.department-field:last-child [data-department-field]')?.focus();
      button.disabled = fields.querySelectorAll('[data-department-field]').length >= 50;
    }
  } else if (action === 'remove-department') {
    const form = button.closest<HTMLFormElement>('#department-settings-form');
    button.closest('.department-field')?.remove();
    const fields = form?.querySelector<HTMLElement>('[data-department-fields]');
    const addButton = form?.querySelector<HTMLButtonElement>('[data-action="add-department"]');
    if (fields && addButton) addButton.disabled = fields.querySelectorAll('[data-department-field]').length >= 50;
  } else if (action === 'add-ticket-category') {
    ticketCategories.push({ name: '', types: [{ name: '', issues: [''] }] });
    expandedTicketCategoryIndex = ticketCategories.length - 1;
    renderApp();
  } else if (action === 'remove-ticket-category') {
    const index = Number(button.dataset.categoryIndex);
    if (Number.isInteger(index) && index >= 0 && index < ticketCategories.length) {
      ticketCategories.splice(index, 1);
      if (expandedTicketCategoryIndex === index) expandedTicketCategoryIndex = -1;
      else if (expandedTicketCategoryIndex > index) expandedTicketCategoryIndex -= 1;
      renderApp();
    }
  } else if (action === 'add-ticket-type') {
    const index = Number(button.dataset.categoryIndex);
    if (Number.isInteger(index) && ticketCategories[index]) {
      ticketCategories[index].types.push({ name: '', issues: [''] });
      expandedTicketCategoryIndex = index;
      renderApp();
    }
  } else if (action === 'add-ticket-issue') {
    const categoryIndex = Number(button.dataset.categoryIndex);
    const typeIndex = Number(button.dataset.typeIndex);
    const type = ticketCategories[categoryIndex]?.types[typeIndex];
    if (type) {
      if (type.issues.length >= 50) return showToast('Puedes agregar hasta 50 fallas por tipo.');
      type.issues.push('');
      expandedTicketCategoryIndex = categoryIndex;
      renderApp();
      const inputs = root!.querySelectorAll<HTMLInputElement>(`[data-ticket-issue^="${categoryIndex}:${typeIndex}:"]`);
      inputs.item(inputs.length - 1)?.focus();
    }
  } else if (action === 'remove-ticket-issue') {
    const categoryIndex = Number(button.dataset.categoryIndex);
    const typeIndex = Number(button.dataset.typeIndex);
    const issueIndex = Number(button.dataset.issueIndex);
    const type = ticketCategories[categoryIndex]?.types[typeIndex];
    if (type && Number.isInteger(issueIndex) && issueIndex >= 0 && issueIndex < type.issues.length) {
      if (type.issues.length <= 1) return showToast('Cada tipo debe tener al menos una falla.');
      type.issues.splice(issueIndex, 1);
      expandedTicketCategoryIndex = categoryIndex;
      renderApp();
    }
  } else if (action === 'remove-ticket-type') {
    const categoryIndex = Number(button.dataset.categoryIndex);
    const typeIndex = Number(button.dataset.typeIndex);
    if (Number.isInteger(categoryIndex) && Number.isInteger(typeIndex)
      && ticketCategories[categoryIndex]?.types[typeIndex]) {
      ticketCategories[categoryIndex].types.splice(typeIndex, 1);
      renderApp();
    }
  } else if (action === 'invite') {
    renderInvite();
  } else if (action === 'detail' && button.dataset.id) {
    try {
      await renderTicketDetail(button.dataset.id);
    } catch (error) {
      showToast(errorText(error));
    }
  } else if (action === 'close-modal') {
    root!.querySelector<HTMLDialogElement>('#modal')?.close();
  }
});

window.addEventListener('hashchange', () => {
  if (profile && currentUser) void renderCurrentRoute();
  else renderPublicRoute();
});

async function markNotificationRead(notificationId: string) {
  if (!currentUser) return;
  const notification = userNotifications.find((item) => item.id === notificationId);
  if (!notification || notification.read) return;
  try {
    await updateDoc(doc(db, 'users', currentUser.uid, 'notifications', notificationId), {
      read: true,
      readAt: serverTimestamp(),
    });
  } catch (error) {
    showToast(errorText(error));
  }
}

async function markAllNotificationsRead() {
  if (!currentUser) return;
  const userId = currentUser.uid;
  const unreadNotifications = userNotifications.filter((notification) => !notification.read);
  if (!unreadNotifications.length) return;
  try {
    for (let offset = 0; offset < unreadNotifications.length; offset += 450) {
      const batch = writeBatch(db);
      unreadNotifications.slice(offset, offset + 450).forEach((notification) => {
        batch.update(doc(db, 'users', userId, 'notifications', notification.id), {
          read: true,
          readAt: serverTimestamp(),
        });
      });
      await batch.commit();
    }
  } catch (error) {
    showToast(errorText(error));
  }
}

root.addEventListener('click', (event) => {
  if (event.target === root!.querySelector('#modal')) {
    (event.target as HTMLDialogElement).close();
  }
});

onIdTokenChanged(auth, async (user) => {
  if (notificationSubscriptionUid && notificationSubscriptionUid !== user?.uid) {
    stopNotificationListener();
    clearCompanyPanel();
  }
  if (mfaSetupInProgress && user?.uid === currentUser?.uid) return;
  const generation = ++authProcessingGeneration;
  currentUser = user;
  if (!user) {
    mfaSetupInProgress = false;
    pendingTotpSecret = null;
    lastProcessedIdToken = '';
    stopInventoryScanner();
    stopInventoryListeners();
    stopEquipmentContractsListener();
    stopNotificationListener();
    profile = null;
    platformAdminAccess = false;
    tickets = [];
    ticketAssetDrafts.clear();
    users = [];
    reports = [];
    reportsLoadError = '';
    companies = [];
    companiesLoadError = '';
    companyNotificationSettings = defaultCompanyNotificationSettings();
    companyName = '';
    ticketCategories = defaultTicketCategoryOptions();
    ticketTeams = [];
    ticketRouting = {};
    departments = [];
    ticketSettingsError = '';
    expandedTicketCategoryIndex = -1;
    settingsClassificationExpanded = false;
    settingsFlowExpanded = false;
    settingsDepartmentsExpanded = false;
    inventoryAssets = [];
    inventoryCategories = [];
    inventoryLocations = [];
    inventoryLoadError = '';
    inventoryLoading = false;
    equipmentContracts = [];
    equipmentContractsLoadError = '';
    equipmentContractsLoading = false;
    equipmentContractDraft = null;
    equipmentContractFormValues = null;
    inventorySearch = '';
    inventoryStatusFilter = '';
    inventoryCategoryFilter = '';
    pendingInventoryAssetId = '';
    if (pendingLoginMessage) {
      const message = pendingLoginMessage;
      pendingLoginMessage = '';
      renderLogin(message, '', pendingLoginEmail, pendingLoginCompanyId);
      pendingLoginEmail = '';
      pendingLoginCompanyId = '';
    } else {
      renderPublicRoute();
    }
    return;
  }

  try {
    const idToken = await user.getIdToken();
    if (generation !== authProcessingGeneration) return;
    if (idToken === lastProcessedIdToken) return;
    lastProcessedIdToken = idToken;

    root!.innerHTML = '<main class="loading"><span class="spinner"></span><p>Verificando acceso…</p></main>';
    const syncResult = await syncProfileOnLogin(user);
    if (generation !== authProcessingGeneration) return;
    if (syncResult.tokenRefreshRequired === true) {
      await user.getIdToken(true);
      return;
    }
    if (syncResult.mfaEnrollmentRequired === true) {
      profile = null;
      platformAdminAccess = false;
      clearCompanyPanel();
      stopInventoryScanner();
      stopInventoryListeners();
      stopEquipmentContractsListener();
      stopNotificationListener();
      tickets = [];
      ticketAssetDrafts.clear();
      users = [];
      reports = [];
      companies = [];
      companyName = '';
      companyNotificationSettings = defaultCompanyNotificationSettings();
      departments = [];
      inventoryAssets = [];
      inventoryCategories = [];
      inventoryLocations = [];
      inventoryLoadError = '';
      inventoryLoading = false;
      equipmentContracts = [];
      equipmentContractsLoadError = '';
      equipmentContractsLoading = false;
      equipmentContractDraft = null;
      equipmentContractFormValues = null;
      pendingInventoryAssetId = '';
      if (syncResult.emailVerified !== true) {
        root!.innerHTML = renderAdminEmailVerificationView(user.email ?? '');
      } else {
        renderAdminMfaSetup(user.email ?? '');
      }
      return;
    }
    if (syncResult.mfaChallengeRequired === true) {
      profile = null;
      platformAdminAccess = false;
      clearCompanyPanel();
      stopInventoryScanner();
      stopInventoryListeners();
      stopEquipmentContractsListener();
      stopNotificationListener();
      tickets = [];
      ticketAssetDrafts.clear();
      users = [];
      reports = [];
      companies = [];
      companyName = '';
      companyNotificationSettings = defaultCompanyNotificationSettings();
      inventoryAssets = [];
      inventoryCategories = [];
      inventoryLocations = [];
      inventoryLoadError = '';
      inventoryLoading = false;
      equipmentContracts = [];
      equipmentContractsLoadError = '';
      equipmentContractsLoading = false;
      equipmentContractDraft = null;
      equipmentContractFormValues = null;
      pendingInventoryAssetId = '';
      pendingLoginEmail = user.email ?? pendingLoginEmail;
      pendingLoginCompanyId = typeof syncResult.companyId === 'string'
        ? syncResult.companyId
        : pendingLoginCompanyId || loginCompanyId;
      root!.innerHTML = renderMfaChallengeView(pendingLoginEmail, pendingLoginCompanyId);
      return;
    }
    profile = await loadProfile(user);
    if (generation !== authProcessingGeneration) return;
    if (loginCompanyId && loginCompanyId !== profile.companyId) {
      loginCompanyId = '';
      pendingLoginMessage = 'El ID de empresa no coincide con la cuenta.';
      await signOut(auth);
      return;
    }
    loginCompanyId = '';
    await loadCompany();
    await loadTicketSettings();
    await loadTickets();
    if (isStaff()) await loadUsers();
    startNotificationListener();
    await renderCurrentRoute();
    pendingLoginEmail = '';
    pendingLoginCompanyId = '';
  } catch (error) {
    if (generation !== authProcessingGeneration) return;
    pendingLoginEmail = pendingLoginEmail || user.email || '';
    pendingLoginCompanyId = pendingLoginCompanyId || loginCompanyId;
    loginCompanyId = '';
    pendingLoginMessage = errorText(error);
    await signOut(auth);
  }
});
