import { buildNotificationEmail } from './notification-email.js';

const maxFiles = 5;
const maxTotalBytes = 2 * 1024 * 1024;
const allowedContentTypes = new Set([
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'application/pdf',
  'text/plain',
  'text/csv',
  'application/rtf',
  'application/msword',
  'application/vnd.ms-excel',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.oasis.opendocument.text',
  'application/vnd.oasis.opendocument.spreadsheet',
  'application/vnd.oasis.opendocument.presentation',
]);

const testEvents = {
  newTicket: {
    label: 'Nueva solicitud',
    detail: 'Se creó una solicitud de prueba de prioridad alta.',
    action: 'Solicitud creada',
  },
  newComment: {
    label: 'Nuevo comentario',
    detail: 'Se agregó un comentario de prueba con archivos adjuntos.',
    action: 'Comentario agregado',
  },
  assignment: {
    label: 'Cambio de asignación',
    detail: 'Se actualizaron los responsables de una solicitud de prueba.',
    action: 'Responsables actualizados',
  },
  statusChange: {
    label: 'Cambio de estado',
    detail: 'El estado de una solicitud de prueba cambió a En revisión.',
    action: 'Estado actualizado',
  },
  errorReport: {
    label: 'Reporte de error',
    detail: 'Se recibió un reporte de error de prueba desde Cenit.',
    action: 'Reporte recibido',
  },
};

export function isNotificationTestEvent(eventType) {
  return typeof eventType === 'string' && Object.hasOwn(testEvents, eventType);
}

function safeFilename(filename) {
  return filename.replace(/[\\/\u0000-\u001f\u007f"]/g, '_').slice(0, 180);
}

export function parseNotificationTestAttachments(value) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > maxFiles) {
    throw new Error('Adjunta hasta 5 archivos para la prueba.');
  }

  let totalBytes = 0;
  const attachments = value.map((file) => {
    if (!file || typeof file.name !== 'string' || !file.name.trim() || file.name.length > 255
      || typeof file.contentType !== 'string' || !allowedContentTypes.has(file.contentType)
      || !Number.isInteger(file.size) || file.size < 1
      || typeof file.content !== 'string'
      || file.content.length > Math.ceil(maxTotalBytes / 3) * 4
      || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(file.content)) {
      throw new Error('Verifica el nombre, tipo y contenido de los archivos adjuntos.');
    }

    const content = Buffer.from(file.content, 'base64');
    if (content.length !== file.size || content.toString('base64') !== file.content) {
      throw new Error('El contenido de uno de los archivos adjuntos no es válido.');
    }
    totalBytes += content.length;
    if (totalBytes > maxTotalBytes) {
      throw new Error('Los archivos de prueba no pueden superar 2 MiB en total.');
    }
    return {
      filename: safeFilename(file.name),
      contentType: file.contentType,
      content: file.content,
      size: content.length,
    };
  });
  return attachments;
}

export function buildPlatformNotificationTestEmail({
  eventType,
  companyName,
  companyId,
  recipient,
  applicationOrigin,
  attachments,
}) {
  const event = testEvents[eventType];
  if (!event) throw new Error('El tipo de notificación de prueba no es válido.');
  const reference = `PRUEBA-${new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)}`;
  const email = buildNotificationEmail({
    title: `[PRUEBA] ${event.label}`,
    message: `Esta es una prueba manual. ${event.detail} No se creó ni modificó ninguna solicitud real.`,
    companyName,
    details: [
      { label: 'Empresa simulada', value: `${companyName} (${companyId})` },
      { label: 'Tipo de evento', value: event.label },
      { label: 'Acción de ejemplo', value: event.action },
      { label: 'Referencia de prueba', value: reference },
      { label: 'Enviado únicamente a', value: recipient },
    ],
    actionUrl: new URL('/#/platform/companies', applicationOrigin).toString(),
    actionLabel: 'Volver al panel de Vendors, S.A.',
    attachments,
  });
  return {
    subject: `Prueba de notificación Cenit · ${event.label}`,
    ...email,
  };
}
