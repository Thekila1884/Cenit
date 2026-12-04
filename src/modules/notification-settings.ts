import type {
  AdditionalNotificationRecipients,
  CompanyNotificationSettings,
  NotificationChannel,
  NotificationEvent,
  NotificationPreference,
  NotificationRole,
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
export const notificationRoles: NotificationRole[] = ['admin', 'agent', 'user'];

export function defaultCompanyNotificationSettings(): CompanyNotificationSettings {
  return {
    roles: {
      admin: defaultRolePreference('admin'),
      agent: defaultRolePreference('agent'),
      user: defaultRolePreference('user'),
    },
    additionalRecipients: {
      events: defaultEvents(),
      channels: defaultChannels(),
      userIds: [],
      emails: [],
    },
  };
}

export function parseCompanyNotificationSettings(value: unknown): CompanyNotificationSettings {
  if (!isRecord(value)) {
    throw new Error('La configuración de notificaciones no es válida.');
  }

  if (isRecord(value.roles) && isRecord(value.additionalRecipients)) {
    const roleSettings = value.roles;
    const roles = Object.fromEntries(notificationRoles.map((role) => [
      role,
      parsePreference(roleSettings[role], `rol ${role}`),
    ])) as CompanyNotificationSettings['roles'];
    const additionalRecipients = parseAdditionalRecipients(value.additionalRecipients);
    return { roles, additionalRecipients };
  }

  if (isRecord(value.events) && isRecord(value.channels)) {
    const legacyEvents = parseEvents(value.events);
    return {
      roles: rolesFromLegacyEvents(legacyEvents),
      additionalRecipients: parseAdditionalRecipients({
        events: legacyEvents,
        channels: value.channels,
        userIds: value.userIds,
        emails: value.emails,
      }),
    };
  }
  throw new Error('La configuración de notificaciones no es válida.');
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
  const roles = Object.fromEntries(notificationRoles.map((role) => [
    role,
    {
      events: Object.fromEntries(notificationEvents.map((event) => [
        event,
        data.get(`role-${role}-event-${event}`) === 'on',
      ])) as NotificationPreference['events'],
      channels: Object.fromEntries(notificationChannels.map((channel) => [
        channel,
        data.get(`role-${role}-channel-${channel}`) === 'on',
      ])) as NotificationPreference['channels'],
    },
  ])) as CompanyNotificationSettings['roles'];
  const additionalRecipients: AdditionalNotificationRecipients = {
    events: Object.fromEntries(notificationEvents.map((event) => [
      event,
      data.get(`extra-event-${event}`) === 'on',
    ])) as AdditionalNotificationRecipients['events'],
    channels: Object.fromEntries(notificationChannels.map((channel) => [
      channel,
      data.get(`extra-channel-${channel}`) === 'on',
    ])) as AdditionalNotificationRecipients['channels'],
    userIds,
    emails,
  };

  return { roles, additionalRecipients };
}

function defaultRolePreference(role: NotificationRole): NotificationPreference {
  return {
    events: {
      newTicket: true,
      newComment: true,
      assignment: true,
      statusChange: true,
      errorReport: role !== 'user',
    },
    channels: defaultChannels(),
  };
}

function rolesFromLegacyEvents(events: NotificationPreference['events']) {
  const defaultRoles = defaultCompanyNotificationSettings().roles;
  return {
    admin: { ...defaultRoles.admin, events },
    agent: { ...defaultRoles.agent, events },
    user: { ...defaultRoles.user, events: { ...events, errorReport: false } },
  };
}

function defaultEvents(): NotificationPreference['events'] {
  return {
    newTicket: true,
    newComment: true,
    assignment: true,
    statusChange: true,
    errorReport: true,
  };
}

function defaultChannels(): NotificationPreference['channels'] {
  return { email: true, inApp: true };
}

function parsePreference(value: unknown, section: string): NotificationPreference {
  if (!isRecord(value) || !isRecord(value.events) || !isRecord(value.channels)) {
    throw new Error(`La configuración de notificaciones del ${section} no es válida.`);
  }
  return {
    events: parseEvents(value.events),
    channels: parseChannels(value.channels),
  };
}

function parseAdditionalRecipients(value: unknown): AdditionalNotificationRecipients {
  if (!isRecord(value) || !isRecord(value.events) || !isRecord(value.channels)
    || !Array.isArray(value.userIds) || !Array.isArray(value.emails)) {
    throw new Error('La lista de destinatarios de notificaciones no es válida.');
  }
  const userIds = value.userIds.filter((userId): userId is string => typeof userId === 'string');
  const emails = value.emails.filter((email): email is string => typeof email === 'string');
  if (userIds.length !== value.userIds.length || userIds.length > 100
    || emails.length !== value.emails.length || emails.length > 25
    || emails.some((email) => !isValidEmail(email))) {
    throw new Error('La lista de destinatarios de notificaciones no es válida.');
  }
  return {
    events: parseEvents(value.events),
    channels: parseChannels(value.channels),
    userIds: [...new Set(userIds)],
    emails: [...new Set(emails)],
  };
}

function parseEvents(value: Record<string, unknown>): NotificationPreference['events'] {
  return {
    newTicket: requiredBoolean(value.newTicket, 'eventos'),
    newComment: requiredBoolean(value.newComment, 'eventos'),
    assignment: requiredBoolean(value.assignment, 'eventos'),
    statusChange: requiredBoolean(value.statusChange, 'eventos'),
    errorReport: requiredBoolean(value.errorReport, 'eventos'),
  };
}

function parseChannels(value: Record<string, unknown>): NotificationPreference['channels'] {
  return {
    email: requiredBoolean(value.email, 'canales'),
    inApp: requiredBoolean(value.inApp, 'canales'),
  };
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
