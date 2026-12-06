import { notifyCompanyRecipients } from '../company-notifications.js';
import { getFirebaseAdmin } from '../firebase-admin.js';
import { HttpError } from '../http-error.js';
import { isSameOrigin } from '../request-guards.js';
import { getSupabaseStorage } from '../supabase-storage.js';
import { requireTenantUser } from '../tenant-auth.js';
import { prepareNotificationAttachments } from '../notification-email.js';
import { ticketDisplayNumber } from '../ticket-number.js';

const ticketIdPattern = /^[A-Za-z0-9_-]{1,128}$/;
const eventIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function ticketTitle(ticket) {
  return typeof ticket.title === 'string' && ticket.title.trim()
    ? ticket.title.trim().slice(0, 120)
    : 'Solicitud sin título';
}

function dateLabel(value) {
  const date = value?.toDate?.();
  return date instanceof Date && !Number.isNaN(date.getTime())
    ? new Intl.DateTimeFormat('es-CO', { dateStyle: 'medium', timeStyle: 'short' }).format(date)
    : '';
}

function ticketDetails(ticket, ticketId, companyName, companyId) {
  const statusLabels = {
    abierto: 'Abierto',
    progreso: 'En progreso',
    revision: 'En revisión',
    resuelto: 'Resuelto',
    anulado: 'Anulado',
  };
  const priorityLabels = {
    baja: 'Baja',
    media: 'Media',
    alta: 'Alta',
    critica: 'Crítica',
  };
  const category = [ticket.category, ticket.categoryType, ticket.issue]
    .filter((value) => typeof value === 'string' && value.trim())
    .join(' · ');
  return [
    { label: 'Empresa', value: `${companyName} (${companyId})` },
    { label: 'Solicitud', value: ticketDisplayNumber(ticket, ticketId) },
    { label: 'Solicitante', value: typeof ticket.createdByName === 'string' ? ticket.createdByName : 'No disponible' },
    ...(category ? [{ label: 'Categoría', value: category }] : []),
    ...(priorityLabels[ticket.priority] ? [{ label: 'Prioridad', value: priorityLabels[ticket.priority] }] : []),
    ...(statusLabels[ticket.status] ? [{ label: 'Estado', value: statusLabels[ticket.status] }] : []),
    ...(ticket.status === 'anulado' && typeof ticket.cancellationReason === 'string'
      ? [{ label: 'Motivo de anulación', value: ticket.cancellationReason }]
      : []),
    ...(typeof ticket.dueDate === 'string' && ticket.dueDate
      ? [{ label: 'Fecha límite', value: ticket.dueDate }]
      : []),
    ...(dateLabel(ticket.createdAt) ? [{ label: 'Creada', value: dateLabel(ticket.createdAt) }] : []),
  ];
}

export default async function handler(request, response) {
  response.setHeader('Cache-Control', 'no-store');
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST');
    return response.status(405).json({ error: 'Método no permitido.' });
  }
  if (!isSameOrigin(request)) return response.status(403).json({ error: 'Origen no permitido.' });

  const data = request.body && typeof request.body === 'object' ? request.body : {};
  const eventType = data.eventType;
  const ticketId = data.ticketId;
  if (typeof ticketId !== 'string' || !ticketIdPattern.test(ticketId)
    || !['newTicket', 'newComment', 'assignment', 'statusChange'].includes(eventType)) {
    return response.status(400).json({ error: 'El evento de notificación no es válido.' });
  }
  if (['assignment', 'statusChange'].includes(eventType)
    && (typeof data.eventId !== 'string' || !eventIdPattern.test(data.eventId))) {
    return response.status(400).json({ error: 'El identificador del evento no es válido.' });
  }

  try {
    const { auth, db, FieldValue } = await getFirebaseAdmin();
    const actor = await requireTenantUser(request, auth, db);
    const ticketRef = db.doc(`tickets/${ticketId}`);
    const ticketSnapshot = await ticketRef.get();
    if (!ticketSnapshot.exists || ticketSnapshot.get('companyId') !== actor.companyId) {
      throw new HttpError(404, 'La solicitud no existe.');
    }

    const ticket = ticketSnapshot.data();
    let eventId = ticketId;
    let title;
    let message;
    let relatedRecordId = ticketId;
    let emailDetails = ticketDetails(ticket, ticketId, actor.companyName, actor.companyId);
    let emailAttachments = [];
    let skippedAttachments = [];

    if (eventType === 'newTicket') {
      if (ticket.createdBy !== actor.uid) throw new HttpError(403, 'No puedes notificar esta solicitud.');
      title = `Nueva solicitud: ${ticketTitle(ticket)}`;
      message = `${typeof ticket.createdByName === 'string' ? ticket.createdByName : 'Un usuario'} creó una nueva solicitud.`;
      if (typeof ticket.description === 'string' && ticket.description.trim()) {
        emailDetails.push({ label: 'Descripción', value: ticket.description.trim() });
      }
    } else if (eventType === 'newComment') {
      const commentId = data.commentId;
      if (typeof commentId !== 'string' || !ticketIdPattern.test(commentId)) {
        return response.status(400).json({ error: 'El comentario no es válido.' });
      }
      const commentSnapshot = await db.doc(`tickets/${ticketId}/comments/${commentId}`).get();
      if (!commentSnapshot.exists || commentSnapshot.get('authorId') !== actor.uid) {
        throw new HttpError(403, 'No puedes notificar este comentario.');
      }
      const comment = commentSnapshot.data();
      eventId = commentId;
      title = `Nuevo comentario en: ${ticketTitle(ticket)}`;
      const attachments = Array.isArray(comment.attachments) ? comment.attachments : [];
      const expectedPaths = attachments.map((_, index) => (
        `ticket-attachments/${actor.companyId}/${ticketId}/${actor.uid}/${commentId}-${index}`
      ));
      if (attachments.length) {
        const prepared = await prepareNotificationAttachments(
          getSupabaseStorage().storage,
          attachments,
          expectedPaths,
        );
        emailAttachments = prepared.attachments;
        skippedAttachments = prepared.skippedAttachments;
      }
      const commentText = typeof comment.text === 'string' ? comment.text.trim() : '';
      message = commentText || (attachments.length
        ? 'Se agregaron archivos a esta solicitud.'
        : 'Se agregó una actualización a esta solicitud.');
      emailDetails.push({
        label: 'Autor del comentario',
        value: typeof comment.authorName === 'string' ? comment.authorName : 'Un usuario',
      });
      if (attachments.length) {
        emailDetails.push({ label: 'Archivos', value: `${attachments.length} archivo(s)` });
      }
    } else {
      if (actor.role === 'user') throw new HttpError(403, 'No tienes permiso para notificar este cambio.');
      const expectedType = eventType === 'assignment' ? 'assignment' : 'statusChange';
      if (ticket.lastNotificationEventId !== data.eventId
        || ticket.lastNotificationEventType !== expectedType
        || ticket.lastNotificationActorUid !== actor.uid) {
        throw new HttpError(409, 'El cambio de la solicitud no coincide con el evento.');
      }
      eventId = data.eventId;
      title = eventType === 'assignment'
        ? `Responsables actualizados: ${ticketTitle(ticket)}`
        : `Cambio de estado: ${ticketTitle(ticket)}`;
      message = eventType === 'assignment'
        ? 'Se actualizaron las personas o equipos responsables de la solicitud.'
        : `El estado de la solicitud cambió a ${({
          abierto: 'Abierto',
          progreso: 'En progreso',
          revision: 'En revisión',
          resuelto: 'Resuelto',
          anulado: 'Anulado',
        }[String(ticket.status)] ?? 'Actualizado')}.`;
      if (ticket.status === 'anulado' && typeof ticket.cancellationReason === 'string') {
        emailDetails.push({ label: 'Motivo de anulación', value: ticket.cancellationReason });
      }
      if (eventType === 'assignment') {
        const peopleCount = Array.isArray(ticket.assignedToIds) ? ticket.assignedToIds.length : 0;
        const teamsCount = Array.isArray(ticket.assignedTeamIds) ? ticket.assignedTeamIds.length : 0;
        emailDetails.push({
          label: 'Asignación',
          value: `${peopleCount} persona(s) y ${teamsCount} equipo(s)`,
        });
      }
    }

    const delivery = await notifyCompanyRecipients(
      { db, FieldValue },
      {
        companyId: actor.companyId,
        eventType,
        eventId,
        title,
        message,
        relatedRecordId,
        ticketOwnerUid: ticket.createdBy,
        applicationOrigin: request.headers.origin,
        companyName: actor.companyName,
        emailDetails,
        emailAttachments,
        skippedAttachments,
      },
    );
    return response.status(200).json({ sent: true, ...delivery });
  } catch (error) {
    if (error instanceof HttpError) return response.status(error.status).json({ error: error.message });
    console.error('Vercel platform notification request failed', {
      error: error instanceof Error ? error.message : 'Unknown error',
    });
    return response.status(503).json({ error: 'No se pudo enviar la notificación ahora.' });
  }
}
