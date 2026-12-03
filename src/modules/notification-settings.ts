import type {
  CompanyNotificationSettings,
  NotificationChannel,
  NotificationEvent,
  UserProfile,
} from '../types';

export const notificationEvents: NotificationEvent[] = [
  'newTicket',
  'newComment',
  'assignment',
  'statusChange',
  'errorReport',
];

export const notificationChannels: NotificationChannel[] = ['email', 'inApp'];

export function defaultCompanyNotificationSettings(): CompanyNotificationSettings {
  return {
    events: {
      newTicket: true,
      newComment: true,
      assignment: true,
      statusChange: true,
      errorReport: true,
    },
    channels: { email: true, inApp: true },
    userIds: [],
    emails: [],
  };
}

export function parseCompanyNotificationSettings(value: unknown): CompanyNotificationSettings {
  if (!isRecord(value) || !isRecord(value.events) || !isRecord(value.channels)
    || !Array.isArray(value.userIds) || !Array.isArray(value.emails)) {
    throw new Error('La configuración de notificaciones no es válida.');
  }
  const eventSettings = value.events;
  const channelSettings = value.channels;
  const events = {
    newTicket: requiredBoolean(eventSettings.newTicket, 'eventos'),
    newComment: requiredBoolean(eventSettings.newComment, 'eventos'),
    assignment: requiredBoolean(eventSettings.assignment, 'eventos'),
    statusChange: requiredBoolean(eventSettings.statusChange, 'eventos'),
    errorReport: requiredBoolean(eventSettings.errorReport, 'eventos'),
  };
  const channels = {
    email: requiredBoolean(channelSettings.email, 'canales'),
    inApp: requiredBoolean(channelSettings.inApp, 'canales'),
  };
  const userIds = value.userIds.filter((userId): userId is string => typeof userId === 'string');
  const emails = value.emails.filter((email): email is string => typeof email === 'string');
  if (userIds.length !== value.userIds.length || userIds.length > 100
    || emails.length !== value.emails.length || emails.length > 25
    || emails.some((email) => !isValidEmail(email))) {
    throw new Error('La lista de destinatarios de notificaciones no es válida.');
  }

  return { events, channels, userIds: [...new Set(userIds)], emails: [...new Set(emails)] };
}

export function notificationSettingsFromForm(
  form: HTMLFormElement,
  users: UserProfile[],
): CompanyNotificationSettings {
  const data = new FormData(form);
  const userIds = [...new Set(Array.from(
    form.querySelector<HTMLSelectElement>('[name="notificationUserIds"]')?.selectedOptions ?? [],
    (option) => option.value,
  ))];
  const emails = [...new Set(String(data.get('notificationEmails') ?? '')
    .split(/[\n,;]+/)
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean))];
  if (userIds.length > 100 || userIds.some((uid) => !users.some((user) => user.uid === uid && user.active))) {
    throw new Error('Selecciona únicamente usuarios activos de esta empresa (máximo 100).');
  }
  if (emails.length > 25 || emails.some((email) => !isValidEmail(email))) {
    throw new Error('Verifica los correos adicionales. Puedes guardar hasta 25 direcciones válidas.');
  }
  const events = Object.fromEntries(notificationEvents.map((event) => [
    event,
    data.get(`event-${event}`) === 'on',
  ])) as CompanyNotificationSettings['events'];
  const channels = Object.fromEntries(notificationChannels.map((channel) => [
    channel,
    data.get(`channel-${channel}`) === 'on',
  ])) as CompanyNotificationSettings['channels'];

  return { events, channels, userIds, emails };
}

function requiredBoolean(value: unknown, section: string): boolean {
  if (typeof value !== 'boolean') throw new Error(`La configuración de ${section} de notificación no es válida.`);
  return value;
}

function isValidEmail(email: string): boolean {
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
