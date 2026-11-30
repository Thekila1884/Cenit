import { getFirebaseAdmin } from '../server/firebase-admin.js';
import { HttpError } from '../server/http-error.js';
import { isSameOrigin } from '../server/request-guards.js';
import { getSupabaseStorage } from '../server/supabase-storage.js';
import { requireTenantUser } from '../server/tenant-auth.js';

const maxAttachments = 5;
const maxAttachmentSize = 20 * 1024 * 1024;
const contentTypes = new Set([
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

function isSafeSegment(value) {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
}

function attachmentPath(companyId, ticketId, uid, fileId) {
  return `ticket-attachments/${companyId}/${ticketId}/${uid}/${fileId}`;
}

function requireTicketAccess(ticketSnapshot, user) {
  if (!ticketSnapshot.exists || ticketSnapshot.get('companyId') !== user.companyId) {
    throw new HttpError(404, 'No se encontró el ticket.');
  }
  if (!['admin', 'agent'].includes(user.role) && ticketSnapshot.get('createdBy') !== user.uid) {
    throw new HttpError(403, 'No tienes acceso a los archivos de este ticket.');
  }
}

function validateFiles(files) {
  if (!Array.isArray(files) || files.length < 1 || files.length > maxAttachments) {
    throw new HttpError(400, 'Puedes adjuntar hasta 5 archivos por mensaje.');
  }
  for (const file of files) {
    if (!file || typeof file.name !== 'string' || !file.name.trim() || file.name.length > 255
      || !Number.isInteger(file.size) || file.size < 1 || file.size > maxAttachmentSize
      || !contentTypes.has(file.contentType)) {
      throw new HttpError(400, 'El nombre, tamaño o tipo de uno de los archivos no está permitido.');
    }
  }
}

async function createUploads(data, user, ticketSnapshot, storage) {
  const { ticketId, commentId, files } = data;
  if (!isSafeSegment(commentId)) throw new HttpError(400, 'El mensaje no es válido.');
  requireTicketAccess(ticketSnapshot, user);
  const commentRef = ticketSnapshot.ref.collection('comments').doc(commentId);
  if ((await commentRef.get()).exists) throw new HttpError(409, 'El mensaje ya existe.');
  validateFiles(files);

  const uploads = [];
  for (const [index, file] of files.entries()) {
    const path = attachmentPath(user.companyId, ticketSnapshot.id, user.uid, `${commentId}-${index}`);
    const { data: signedUpload, error } = await storage.createSignedUploadUrl(path, { upsert: false });
    if (error || !signedUpload?.token) {
      throw new Error(`Supabase no pudo preparar la carga${error?.statusCode ? ` (${error.statusCode})` : ''}.`);
    }
    uploads.push({ path, token: signedUpload.token });
  }
  return { uploads };
}

async function deleteUploads(data, user, ticketSnapshot, storage) {
  const { ticketId, commentId, paths } = data;
  if (!isSafeSegment(commentId) || !Array.isArray(paths) || paths.length < 1 || paths.length > maxAttachments) {
    throw new HttpError(400, 'La solicitud de limpieza no es válida.');
  }
  requireTicketAccess(ticketSnapshot, user);
  const commentRef = ticketSnapshot.ref.collection('comments').doc(commentId);
  if ((await commentRef.get()).exists) throw new HttpError(409, 'No se pueden eliminar archivos de un mensaje guardado.');

  if (paths.some((path) => typeof path !== 'string'
    || !Array.from({ length: maxAttachments }, (_, index) => attachmentPath(
      user.companyId,
      ticketId,
      user.uid,
      `${commentId}-${index}`,
    )).includes(path))) {
    throw new HttpError(400, 'La ruta de uno de los archivos no es válida.');
  }

  const { error } = await storage.remove(paths);
  if (error) throw new Error(`Supabase no pudo limpiar los archivos (${error.statusCode ?? 'unknown'}).`);
  return { deleted: true };
}

async function createDownload(data, user, ticketSnapshot, storage) {
  const { ticketId, commentId, path } = data;
  if (!isSafeSegment(commentId) || typeof path !== 'string') {
    throw new HttpError(400, 'El archivo solicitado no es válido.');
  }
  requireTicketAccess(ticketSnapshot, user);
  const commentSnapshot = await ticketSnapshot.ref.collection('comments').doc(commentId).get();
  if (!commentSnapshot.exists) throw new HttpError(404, 'No se encontró el mensaje.');

  const comment = commentSnapshot.data();
  const attachment = Array.isArray(comment.attachments)
    ? comment.attachments.find((item) => item?.path === path)
    : undefined;
  const expectedPath = attachment
    ? attachmentPath(user.companyId, ticketId, comment.authorId, `${commentId}-${comment.attachments.indexOf(attachment)}`)
    : '';
  if (!attachment || path !== expectedPath || !contentTypes.has(attachment.contentType)) {
    throw new HttpError(403, 'No tienes acceso a este archivo.');
  }

  const filename = attachment.name.replace(/[\r\n"]/g, '_').slice(0, 255);
  const { data: signedDownload, error } = await storage.createSignedUrl(path, 60, { download: filename });
  if (error || !signedDownload?.signedUrl) {
    throw new Error(`Supabase no pudo preparar la descarga${error?.statusCode ? ` (${error.statusCode})` : ''}.`);
  }
  return { signedUrl: signedDownload.signedUrl };
}

export default async function handler(request, response) {
  response.setHeader('Cache-Control', 'no-store');
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST');
    return response.status(405).json({ error: 'Método no permitido.' });
  }
  if (!isSameOrigin(request)) return response.status(403).json({ error: 'Origen no permitido.' });

  try {
    const { auth, db } = await getFirebaseAdmin();
    const user = await requireTenantUser(request, auth, db);
    const authUser = await auth.getUser(user.uid);
    if (authUser.disabled) throw new HttpError(403, 'La cuenta está desactivada.');

    const data = request.body && typeof request.body === 'object' ? request.body : {};
    const ticketId = typeof data.ticketId === 'string' ? data.ticketId : '';
    if (!isSafeSegment(ticketId)) throw new HttpError(400, 'El ticket no es válido.');

    const ticketSnapshot = await db.doc(`tickets/${ticketId}`).get();
    requireTicketAccess(ticketSnapshot, user);
    const { storage } = getSupabaseStorage();

    if (data.action === 'create-upload') {
      const result = await createUploads(data, user, ticketSnapshot, storage);
      return response.status(200).json(result);
    }
    if (data.action === 'delete-uploads') {
      const result = await deleteUploads(data, user, ticketSnapshot, storage);
      return response.status(200).json(result);
    }
    if (data.action === 'create-download') {
      const result = await createDownload(data, user, ticketSnapshot, storage);
      return response.status(200).json(result);
    }
    throw new HttpError(400, 'La operación de archivos no es válida.');
  } catch (error) {
    if (error instanceof HttpError) return response.status(error.status).json({ error: error.message });
    console.error('Ticket attachment request failed', {
      errorCode: typeof error === 'object' && error !== null && 'code' in error
        && typeof error.code === 'string' ? error.code : 'unknown',
      statusCode: typeof error === 'object' && error !== null && 'statusCode' in error
        ? error.statusCode : undefined,
    });
    return response.status(503).json({ error: 'No se pudo completar la operación del archivo.' });
  }
}
