import { notifyCompanyRecipients } from '../company-notifications.js';
import { getFirebaseAdmin } from '../firebase-admin.js';
import { HttpError } from '../http-error.js';
import { isSameOrigin } from '../request-guards.js';
import { requireTenantUser } from '../tenant-auth.js';

const ticketIdPattern = /^[A-Za-z0-9_-]{1,128}$/;
const eventIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function ticketTitle(ticket) {
  return typeof ticket.title === 'string' && ticket.title.trim()
    ? ticket.title.trim().slice(0, 120)
    : 'Solicitud sin título';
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

    if (eventType === 'newTicket') {
      if (ticket.createdBy !== actor.uid) throw new HttpError(403, 'No puedes notificar esta solicitud.');
      title = `Nueva solicitud: ${ticketTitle(ticket)}`;
      message = `${typeof ticket.createdByName === 'string' ? ticket.createdByName : 'Un usuario'} creó una nueva solicitud.`;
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
      message = `${typeof comment.authorName === 'string' ? comment.authorName : 'Un usuario'} agregó un comentario o archivo a la solicitud.`;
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
        }[String(ticket.status)] ?? 'Actualizado')}.`;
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
