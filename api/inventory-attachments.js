import { getFirebaseAdmin } from '../server/firebase-admin.js';
import { HttpError } from '../server/http-error.js';
import { isSameOrigin } from '../server/request-guards.js';
import { getSupabaseStorage } from '../server/supabase-storage.js';
import { requireTenantUser } from '../server/tenant-auth.js';

const maxAttachments = 5;
const maxAttachmentSize = 20 * 1024 * 1024;
const imageTypes = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);
const reportTypes = new Set([
  ...imageTypes,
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

function isAttachmentKind(value) {
  return value === 'reports' || value === 'history';
}

function attachmentPath(companyId, assetId, kind, recordId, uid, fileId) {
  return `inventory-attachments/${companyId}/${assetId}/${kind}/${recordId}/${uid}/${fileId}`;
}

function requireAssetAccess(assetSnapshot, user, requireStaff) {
  if (!assetSnapshot.exists) throw new HttpError(404, 'No se encontró el equipo.');
  if (requireStaff && !['admin', 'agent'].includes(user.role)) {
    throw new HttpError(403, 'Solo el personal de soporte puede gestionar archivos del inventario.');
  }
  if (!requireStaff && !['admin', 'agent'].includes(user.role)
    && assetSnapshot.get('assignedToUid') !== user.uid) {
    throw new HttpError(403, 'No tienes acceso a los archivos de este equipo.');
  }
}

function validateFiles(files, kind) {
  if (!Array.isArray(files) || files.length < 1 || files.length > maxAttachments) {
    throw new HttpError(400, `Puedes adjuntar hasta ${maxAttachments} archivos por registro.`);
  }
  const allowedTypes = kind === 'history' ? imageTypes : reportTypes;
  for (const file of files) {
    if (!file || typeof file.name !== 'string' || !file.name.trim() || file.name.length > 255
      || !Number.isInteger(file.size) || file.size < 1 || file.size > maxAttachmentSize
      || !allowedTypes.has(file.contentType)) {
      throw new HttpError(400, 'El nombre, tamaño o tipo de uno de los archivos no está permitido.');
    }
  }
}

function getAttachmentRecord(assetSnapshot, kind, recordId) {
  if (kind === 'reports') {
    if (recordId !== assetSnapshot.id) throw new HttpError(400, 'El registro de reportes no es válido.');
    return { attachments: assetSnapshot.get('attachments') ?? [], ref: assetSnapshot.ref };
  }
  return null;
}

async function createUploads(data, user, assetSnapshot, storage) {
  const { assetId, kind, recordId, batchId, files } = data;
  if (!isAttachmentKind(kind) || !isSafeSegment(recordId) || !isSafeSegment(batchId)) {
    throw new HttpError(400, 'El registro de archivos no es válido.');
  }
  requireAssetAccess(assetSnapshot, user, true);

  if (kind === 'reports') {
    const record = getAttachmentRecord(assetSnapshot, kind, recordId);
    if (!Array.isArray(record.attachments) || record.attachments.length + (Array.isArray(files) ? files.length : 0) > maxAttachments) {
      throw new HttpError(400, `Puedes guardar hasta ${maxAttachments} reportes por equipo.`);
    }
  } else {
    const historyRef = assetSnapshot.ref.collection('history').doc(recordId);
    if ((await historyRef.get()).exists) throw new HttpError(409, 'La entrada de bitácora ya existe.');
  }

  validateFiles(files, kind);
  const uploads = [];
  for (const [index, file] of files.entries()) {
    const path = attachmentPath(user.companyId, assetSnapshot.id, kind, recordId, user.uid, `${batchId}-${index}`);
    const { data: signedUpload, error } = await storage.createSignedUploadUrl(path, { upsert: false });
    if (error || !signedUpload?.token) {
      throw new Error(`Supabase no pudo preparar la carga${error?.statusCode ? ` (${error.statusCode})` : ''}.`);
    }
    uploads.push({ path, token: signedUpload.token });
  }
  return { uploads };
}

async function deleteUploads(data, user, assetSnapshot, storage) {
  const { assetId, kind, recordId, batchId, paths } = data;
  if (!isAttachmentKind(kind) || !isSafeSegment(recordId) || !isSafeSegment(batchId)
    || !Array.isArray(paths) || paths.length < 1 || paths.length > maxAttachments) {
    throw new HttpError(400, 'La solicitud de limpieza no es válida.');
  }
  requireAssetAccess(assetSnapshot, user, true);
  if (kind === 'reports') {
    const record = getAttachmentRecord(assetSnapshot, kind, recordId);
    if (record.attachments.some((attachment) => paths.includes(attachment?.path))) {
      throw new HttpError(409, 'No se pueden eliminar reportes guardados en el equipo.');
    }
  } else if ((await assetSnapshot.ref.collection('history').doc(recordId).get()).exists) {
    throw new HttpError(409, 'No se pueden eliminar imágenes de una entrada guardada.');
  }

  if (paths.some((path, index) => path !== attachmentPath(
    user.companyId,
    assetId,
    kind,
    recordId,
    user.uid,
    `${batchId}-${index}`,
  ))) {
    throw new HttpError(400, 'La ruta de uno de los archivos no es válida.');
  }
  const { error } = await storage.remove(paths);
  if (error) throw new Error(`Supabase no pudo limpiar los archivos (${error.statusCode ?? 'unknown'}).`);
  return { deleted: true };
}

async function createDownload(data, user, assetSnapshot, storage) {
  const { kind, recordId, path } = data;
  if (!isAttachmentKind(kind) || !isSafeSegment(recordId) || typeof path !== 'string') {
    throw new HttpError(400, 'El archivo solicitado no es válido.');
  }
  requireAssetAccess(assetSnapshot, user, false);

  let attachments;
  if (kind === 'reports') {
    attachments = getAttachmentRecord(assetSnapshot, kind, recordId).attachments;
  } else {
    const historySnapshot = await assetSnapshot.ref.collection('history').doc(recordId).get();
    if (!historySnapshot.exists) throw new HttpError(404, 'No se encontró la entrada de bitácora.');
    attachments = historySnapshot.get('attachments') ?? [];
  }

  const attachment = Array.isArray(attachments)
    ? attachments.find((item) => item?.path === path)
    : undefined;
  const recordPrefix = `inventory-attachments/${user.companyId}/${assetSnapshot.id}/${kind}/${recordId}/`;
  const fileIdentity = typeof path === 'string' && path.startsWith(recordPrefix)
    ? path.slice(recordPrefix.length)
    : '';
  const validIdentity = /^[A-Za-z0-9_-]{1,128}\/[A-Za-z0-9_-]{1,128}$/.test(fileIdentity);
  const allowedTypes = kind === 'history' ? imageTypes : reportTypes;
  if (!attachment || !validIdentity || !allowedTypes.has(attachment.contentType)) {
    throw new HttpError(403, 'No tienes acceso a este archivo.');
  }

  const { data: signedDownload, error } = await storage.createSignedUrl(
    path,
    60,
    data.download === true ? { download: attachment.name } : undefined,
  );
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
    const assetId = typeof data.assetId === 'string' ? data.assetId : '';
    if (!isSafeSegment(assetId)) throw new HttpError(400, 'El equipo no es válido.');

    const assetSnapshot = await db.doc(
      `companies/${user.companyId}/inventoryAssets/${assetId}`,
    ).get();
    if (!assetSnapshot.exists) throw new HttpError(404, 'No se encontró el equipo.');
    const { storage } = getSupabaseStorage();

    if (data.action === 'create-upload') {
      return response.status(200).json(await createUploads(data, user, assetSnapshot, storage));
    }
    if (data.action === 'delete-uploads') {
      return response.status(200).json(await deleteUploads(data, user, assetSnapshot, storage));
    }
    if (data.action === 'create-download') {
      return response.status(200).json(await createDownload(data, user, assetSnapshot, storage));
    }
    throw new HttpError(400, 'La operación de archivos no es válida.');
  } catch (error) {
    if (error instanceof HttpError) return response.status(error.status).json({ error: error.message });
    console.error('Inventory attachment request failed', {
      errorCode: typeof error === 'object' && error !== null && 'code' in error
        && typeof error.code === 'string' ? error.code : 'unknown',
      statusCode: typeof error === 'object' && error !== null && 'statusCode' in error
        ? error.statusCode : undefined,
    });
    return response.status(503).json({ error: 'No se pudo completar la operación del archivo.' });
  }
}
