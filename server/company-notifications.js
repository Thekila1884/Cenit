import { createHash } from 'node:crypto';
import { sendEmail } from './resend.js';
import { isValidEmail } from './request-guards.js';

function stableId(...parts) {
  return createHash('sha256').update(parts.join(':')).digest('hex');
}

export async function notifyCompanyRecipients(services, {
  companyId,
  eventType,
  eventId,
  title,
  message,
  relatedRecordId,
}) {
  const { db, FieldValue } = services;
  const settingsSnapshot = await db.doc(`companyNotificationSettings/${companyId}`).get();
  if (!settingsSnapshot.exists) return { emailCount: 0, inAppCount: 0 };

  const settings = settingsSnapshot.get('settings');
  if (!settings || typeof settings !== 'object'
    || !settings.events || typeof settings.events !== 'object'
    || !settings.channels || typeof settings.channels !== 'object'
    || !Array.isArray(settings.userIds)
    || !Array.isArray(settings.emails)) {
    throw new Error(`La configuración de notificaciones de la empresa ${companyId} no es válida.`);
  }
  if (settings.events[eventType] !== true) return { emailCount: 0, inAppCount: 0 };
  const sendInApp = settings.channels.inApp === true;
  const sendEmails = settings.channels.email === true;
  if (!sendInApp && !sendEmails) return { emailCount: 0, inAppCount: 0 };

  const userIds = [...new Set(settings.userIds.filter((uid) => typeof uid === 'string'))];
  const extraEmails = [...new Set(settings.emails
    .filter((email) => typeof email === 'string')
    .map((email) => email.trim().toLowerCase()))];
  if (userIds.length !== settings.userIds.length || userIds.length > 100
    || extraEmails.length !== settings.emails.length || extraEmails.length > 25
    || extraEmails.some((email) => !isValidEmail(email))) {
    throw new Error(`Los destinatarios de notificaciones de la empresa ${companyId} no son válidos.`);
  }

  const userSnapshots = await Promise.all(userIds.map((uid) => db.doc(`users/${uid}`).get()));
  const recipients = [];
  userSnapshots.forEach((snapshot) => {
    if (!snapshot.exists) return;
    const user = snapshot.data();
    if (!user || user.active !== true || user.companyId !== companyId) return;
    recipients.push({
      uid: snapshot.id,
      ...(typeof user.email === 'string' && isValidEmail(user.email)
        ? { email: user.email.trim() }
        : {}),
    });
  });
  if (recipients.length !== userIds.length) {
    console.warn('Some notification recipients are no longer active in their company', { companyId });
  }

  let inAppCount = 0;
  if (sendInApp) {
    const created = await Promise.all(recipients.map(async (recipient) => {
      const notificationId = stableId(eventId, eventType, recipient.uid);
      const notificationRef = db.doc(`users/${recipient.uid}/notifications/${notificationId}`);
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

  const emailRecipients = new Map();
  if (sendEmails) {
    recipients.forEach((recipient) => {
      if (recipient.email) emailRecipients.set(recipient.email.toLowerCase(), recipient.email);
    });
    extraEmails.forEach((email) => emailRecipients.set(email, email));
  }

  const emailResults = await Promise.allSettled([...emailRecipients.entries()].map(([email, destination]) => (
    sendEmail(
      destination,
      `Cenit · ${title.replace(/[\r\n]+/g, ' ').slice(0, 150)}`,
      `${message}\n\nEmpresa: ${companyId}\nReferencia: ${relatedRecordId}`,
      undefined,
      `cenit-${stableId(eventId, eventType, email)}`,
    )
  )));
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
