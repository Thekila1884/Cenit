import { createHash } from 'node:crypto';
import { sendEmail } from './resend.js';
import { isValidEmail } from './request-guards.js';
import { buildNotificationEmail, notificationActionUrl } from './notification-email.js';

const eventTypes = ['newTicket', 'newComment', 'assignment', 'statusChange', 'errorReport'];
const channelTypes = ['email', 'inApp'];
const roleTypes = ['admin', 'agent', 'user'];
const ticketEventTypes = ['newTicket', 'newComment', 'assignment', 'statusChange'];

function stableId(...parts) {
  return createHash('sha256').update(parts.join(':')).digest('hex');
}

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasExactKeys(value, keys) {
  return isRecord(value)
    && keys.every((key) => Object.hasOwn(value, key))
    && Object.keys(value).every((key) => keys.includes(key));
}

function parseEvents(value) {
  if (!hasExactKeys(value, eventTypes)
    || eventTypes.some((eventType) => typeof value[eventType] !== 'boolean')) {
    throw new Error('La configuración de eventos de notificación no es válida.');
  }
  return value;
}

function parseChannels(value) {
  if (!hasExactKeys(value, channelTypes)
    || channelTypes.some((channel) => typeof value[channel] !== 'boolean')) {
    throw new Error('La configuración de canales de notificación no es válida.');
  }
  return value;
}

function parsePreference(value) {
  if (!hasExactKeys(value, ['events', 'channels'])) {
    throw new Error('La configuración de notificaciones por rol no es válida.');
  }
  return {
    events: parseEvents(value.events),
    channels: parseChannels(value.channels),
  };
}

function defaultRoleSettings() {
  const preference = (role) => ({
    events: {
      newTicket: true,
      newComment: true,
      assignment: true,
      statusChange: true,
      errorReport: role !== 'user',
    },
    channels: { email: true, inApp: true },
  });
  return Object.fromEntries(roleTypes.map((role) => [role, preference(role)]));
}

function rolesFromLegacyEvents(events) {
  const defaults = defaultRoleSettings();
  return {
    admin: { ...defaults.admin, events },
    agent: { ...defaults.agent, events },
    user: { ...defaults.user, events: { ...events, errorReport: false } },
  };
}

function parseSettings(value) {
  if (!isRecord(value)) throw new Error('La configuración de notificaciones no es válida.');

  if (hasExactKeys(value, ['roles', 'additionalRecipients'])) {
    if (!hasExactKeys(value.roles, roleTypes)) {
      throw new Error('Los roles de notificación no son válidos.');
    }
    const roles = Object.fromEntries(roleTypes.map((role) => [role, parsePreference(value.roles[role])]));
    return {
      roles,
      additionalRecipients: parseAdditionalRecipients(value.additionalRecipients),
    };
  }

  if (hasExactKeys(value, ['events', 'channels', 'userIds', 'emails'])) {
    const events = parseEvents(value.events);
    return {
      roles: rolesFromLegacyEvents(events),
      additionalRecipients: parseAdditionalRecipients({ ...value, events }),
    };
  }
  throw new Error('La configuración de notificaciones no es válida.');
}

function parseAdditionalRecipients(value) {
  if (!hasExactKeys(value, ['events', 'channels', 'userIds', 'emails'])
    || !Array.isArray(value.userIds)
    || !Array.isArray(value.emails)) {
    throw new Error('La lista de destinatarios de notificaciones no es válida.');
  }
  const userIds = [...new Set(value.userIds.filter((uid) => typeof uid === 'string'))];
  const emails = [...new Set(value.emails
    .filter((email) => typeof email === 'string')
    .map((email) => email.trim().toLowerCase()))];
  if (userIds.length !== value.userIds.length || userIds.length > 100
    || emails.length !== value.emails.length || emails.length > 25
    || emails.some((email) => !isValidEmail(email))) {
    throw new Error('La lista de destinatarios de notificaciones no es válida.');
  }
  return {
    events: parseEvents(value.events),
    channels: parseChannels(value.channels),
    userIds,
    emails,
  };
}

export async function notifyCompanyRecipients(services, {
  companyId,
  eventType,
  eventId,
  title,
  message,
  relatedRecordId,
  ticketOwnerUid,
  applicationOrigin,
  companyName,
  emailDetails = [],
  emailAttachments = [],
  skippedAttachments = [],
}) {
  const { db, FieldValue } = services;
  const settingsSnapshot = await db.doc(`companyNotificationSettings/${companyId}`).get();
  if (!settingsSnapshot.exists) return { emailCount: 0, inAppCount: 0 };

  const { roles, additionalRecipients } = parseSettings(settingsSnapshot.get('settings'));
  if (!eventTypes.includes(eventType)) throw new Error('El tipo de evento de notificación no es válido.');

  const additional = additionalRecipients;
  const hasRoleRecipients = roleTypes.some((role) => (
    roles[role].events[eventType] && (roles[role].channels.inApp || roles[role].channels.email)
  ));
  const hasAdditionalRecipients = additional.events[eventType]
    && (additional.channels.inApp || additional.channels.email)
    && (additional.userIds.length > 0 || additional.emails.length > 0);
  if (!hasRoleRecipients && !hasAdditionalRecipients) return { emailCount: 0, inAppCount: 0 };

  const membersSnapshot = await db.collection('users').where('companyId', '==', companyId).get();
  const members = new Map();
  membersSnapshot.docs.forEach((snapshot) => {
    const user = snapshot.data();
    if (!user || user.uid !== snapshot.id || user.companyId !== companyId
      || user.active !== true || !roleTypes.includes(user.role)) return;
    members.set(snapshot.id, {
      uid: snapshot.id,
      role: user.role,
      ...(typeof user.email === 'string' && isValidEmail(user.email.trim())
        ? { email: user.email.trim() }
        : {}),
    });
  });
  if (additional.userIds.some((uid) => !members.has(uid))) {
    console.warn('Some extra notification recipients are no longer active in their company', { companyId });
  }

  const inAppRecipientIds = new Set();
  const emailRecipients = new Map();
  const addEmailRecipient = (email, role) => {
    const key = email.toLowerCase();
    const existing = emailRecipients.get(key);
    if (!existing || (!existing.role && role)) {
      emailRecipients.set(key, { destination: email, role });
    }
  };
  members.forEach((member) => {
    const preference = roles[member.role];
    if (preference.events[eventType] !== true
      || (member.role === 'user'
        && ticketEventTypes.includes(eventType)
        && member.uid !== ticketOwnerUid)) return;
    if (preference.channels.inApp) inAppRecipientIds.add(member.uid);
    if (preference.channels.email && member.email) {
      addEmailRecipient(member.email, member.role);
    }
  });

  if (additional.events[eventType]) {
    additional.userIds.forEach((uid) => {
      const member = members.get(uid);
      if (!member) return;
      if (additional.channels.inApp) inAppRecipientIds.add(member.uid);
      if (additional.channels.email && member.email) {
        addEmailRecipient(member.email, member.role);
      }
    });
    if (additional.channels.email) {
      additional.emails.forEach((email) => addEmailRecipient(email, null));
    }
  }

  let inAppCount = 0;
  if (inAppRecipientIds.size) {
    const created = await Promise.all([...inAppRecipientIds].map(async (uid) => {
      const notificationId = stableId(eventId, eventType, uid);
      const notificationRef = db.doc(`users/${uid}/notifications/${notificationId}`);
      return db.runTransaction(async (transaction) => {
        const existing = await transaction.get(notificationRef);
        if (existing.exists) return false;
        transaction.create(notificationRef, {
          companyId,
          eventType,
          title,
          message,
          relatedRecordId,
          read: false,
          createdAt: FieldValue.serverTimestamp(),
        });
        return true;
      });
    }));
    inAppCount = created.filter(Boolean).length;
  }

  const emailResults = await Promise.allSettled([...emailRecipients.entries()].map(([email, recipient]) => {
    const emailContent = buildNotificationEmail({
      title,
      message,
      companyName: companyName || companyId,
      details: [
        ...emailDetails,
        { label: 'Referencia', value: relatedRecordId },
      ],
      actionUrl: notificationActionUrl(applicationOrigin, eventType, recipient.role),
      actionLabel: eventType === 'errorReport' ? 'Ver reporte en Cenit' : 'Ver en Cenit',
      attachments: emailAttachments,
      skippedAttachments,
    });
    return sendEmail(
      recipient.destination,
      `Cenit · ${title.replace(/[\r\n]+/g, ' ').slice(0, 150)}`,
      emailContent.text,
      undefined,
      `cenit-${stableId(eventId, eventType, email)}`,
      { html: emailContent.html, attachments: emailAttachments },
    );
  }));
  const failedEmails = emailResults.filter((result) => result.status === 'rejected').length;
  if (failedEmails) {
    console.error('Cenit notification email delivery failed', {
      companyId,
      eventType,
      failedCount: failedEmails,
    });
    throw new Error(`No se pudieron enviar ${failedEmails} notificaciones por correo.`);
  }

  return { emailCount: emailRecipients.size, inAppCount };
}
